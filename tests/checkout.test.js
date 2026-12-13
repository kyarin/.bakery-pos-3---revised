const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID, randomBytes } = require("node:crypto");
const { spawn, execFileSync } = require("node:child_process");
const { once } = require("node:events");

const name = "bakery_checkout_test_" + randomBytes(12).toString("hex");
process.env.DB_NAME = name;
process.env.PORT = "0";
process.env.USE_MYSQL = "1";
const db = require("../backend/db");

test("checkout integration using an isolated MySQL schema", { timeout: 45000 }, async t => {
	await db.init();
	const pool = db.getPool();
	const rows = async (sql, args = []) => (await pool.query(sql, args))[0];
	assert.equal((await rows("SELECT DATABASE() AS db"))[0].db, name);
	t.after(async () => {
		try {
			if (/^bakery_checkout_test_[a-f0-9]{24}$/.test(name)) await pool.query("DROP DATABASE ??", [name]);
		} finally {
			await pool.end();
		}
	});
	execFileSync(process.execPath, ["backend/seed.js"]);
	const server = spawn(process.execPath, ["backend/server.js"], { stdio: ["ignore", "pipe", "inherit"] });
	t.after(() => { server.kill(); });
	const base = await new Promise((resolve, reject) => {
		server.stdout.on("data", data => {
			const match = data.toString().match(/Server running on (http:\/\/localhost:\d+)/);
			if (match) resolve(match[1] + "/api/");
		});
		once(server, "exit").then(() => reject(new Error("Server failed to start")));
	});

	async function login(username, password) {
		const response = await fetch(base + "auth/login", {
			method: "POST", headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ username, password }),
		});
		assert.equal(response.status, 200);
		const cookie = response.headers.get("set-cookie").split(";")[0];
		return async (path, body, method = "POST") => {
			const r = await fetch(base + path, {
				method, headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify(body),
			});
			return { status: r.status, data: await r.json() };
		};
	}
	const admin = await login("admin", "admin123");
	const worker = await login("worker1", "worker123");
	const product = (await rows("INSERT INTO products (name, price, status) VALUES ('Test loaf', 12.50, 'Active')")).insertId;
	const batch = async (qty, days) => (await rows(`INSERT INTO inventory (product_id, quantity, expiry_date)
		VALUES (?, ?, DATE_ADD(DATE(UTC_TIMESTAMP() + INTERVAL 8 HOUR), INTERVAL ? DAY))`, [product, qty, days])).insertId;
	const expired = await batch(80, -1);
	const later = await batch(3, 5);
	const first = await batch(2, 0);
	const stock = async id => (await rows("SELECT quantity FROM inventory WHERE id=?", [id]))[0].quantity;
	const order = quantity => ({
		checkout_id: randomUUID(), payment_method: "cash", cash_received: 500,
		items: [{ product_id: product, quantity, price: 12.5 }], total: 12.5 * quantity,
	});
	const counts = async () => (await rows(`SELECT (SELECT COUNT(*) FROM sales) sales,
		(SELECT COUNT(*) FROM sales_items) items, (SELECT COUNT(*) FROM checkout_payments) payments,
		(SELECT COUNT(*) FROM admin_audit_log) logs`))[0];
	const before = await counts();

	await t.test("reject invalid quantities, stale prices, insufficient cash and expired stock", async () => {
		const list = await worker("pos-catalog", undefined, "GET");
		assert.equal(Number(list.data.find(p => p.id === product).available), 5);
		for (const qty of [0, -1, 1.5]) assert.equal((await worker("sales", order(qty))).status, 400);
		const stale = order(1);
		stale.items[0].price = 2;
		assert.equal((await admin("sales", stale)).status, 409);
		assert.equal((await admin("sales", { ...order(1), total: 0 })).status, 409);
		assert.equal((await admin("sales", { ...order(1), cash_received: 1 })).status, 400);
		assert.equal((await worker("sales", { ...order(1), discount_type: "pwd" })).status, 400);
		const split = order(3);
		split.items.push({ ...split.items[0] });
		split.total *= 2;
		assert.equal((await admin("sales", split)).status, 409);
		assert.equal((await admin("sales_items", {})).status, 405);
		assert.deepEqual(await counts(), before);
		assert.equal(await stock(first), 2);
		assert.equal(await stock(later), 3);
	});

	await t.test("failure writing line items rolls back the whole order", async () => {
		await rows("CREATE TRIGGER fail_item BEFORE INSERT ON sales_items FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'test rollback'");
		assert.equal((await worker("sales", order(3))).status, 500);
		await rows("DROP TRIGGER fail_item");
		assert.deepEqual(await counts(), before);
		assert.equal(await stock(first), 2);
		assert.equal(await stock(later), 3);
	});

	await t.test("concurrent retry returns one receipt, records cash and consumes earliest stock first", async () => {
		const body = order(3);
		const results = await Promise.all([worker("sales", body), worker("sales", body)]);
		assert.deepEqual(results.map(r => r.status).sort(), [200, 201]);
		assert.deepEqual(results[0].data, results[1].data);
		assert.equal(Number(results[0].data.sale.change_due), 462.5);
		assert.equal(await stock(first), 0);
		assert.equal(await stock(later), 2);
		assert.equal((await worker("sales", { ...body, cash_received: 100 })).status, 409);
	});

	await t.test("two cashiers cannot sell the same remaining units", async () => {
		const results = await Promise.all([worker("sales", order(2)), admin("sales", order(2))]);
		assert.deepEqual(results.map(r => r.status).sort(), [201, 409]);
		assert.equal(await stock(later), 0);
		assert.equal(await stock(expired), 80);
		assert.deepEqual(await counts(), { ...before, sales: before.sales + 2, items: before.items + 2, payments: 2 });
	});

	await t.test("fresh deliveries preserve expired units and support discounted card sales", async () => {
		const path = "inventory/" + expired;
		assert.equal((await admin(path, { stock_in: 1 }, "PUT")).status, 400);
		const fresh = await admin(path, { stock_in: 2, expiry_date: "2099-01-01" }, "PUT");
		assert.equal(fresh.status, 200);
		assert.notEqual(fresh.data.id, expired);
		const result = await admin("sales", { ...order(1), payment_method: "card", discount_type: "senior", total: 10 });
		assert.equal(result.status, 201);
		assert.equal(Number(result.data.sale.discount_amount), 2.5);
		assert.equal(Number(result.data.sale.amount_paid), 10);
		assert.equal(await stock(expired), 80);
		assert.equal(await stock(fresh.data.id), 1);
	});
	await t.test("corrected receipts preserve payment history and cannot be reversed twice", async () => {
		const id = await batch(5, 7);
		const result = await worker("sales", { ...order(2), payment_method: "maya" });
		assert.equal(result.status, 201);
		const path = "transactions/" + result.data.sale.id;
		const approval = { username: "manager", password: "manager123", reason: "Order cancelled", kind: "void" };
		assert.equal((await worker(path + "/correct", { ...approval, username: "worker1", password: "worker123" })).status, 403);
		const previous = await stock(id);
		const attempts = await Promise.all([worker(path + "/correct", approval), worker(path + "/correct", approval)]);
		assert.deepEqual(attempts.map(r => r.status).sort(), [200,409]);
		assert.equal(await stock(id), previous + 2);
		const copy = (await worker(path, undefined, "GET")).data;
		assert.equal(copy.sale.kind, "void");
		assert.equal(copy.sale.payment_method, "maya");
		assert.equal(copy.items[0].name, "Test loaf");
		assert.ok(!(await admin("sales", undefined, "GET")).data.some(s => s.id === copy.sale.id));
		const second = await admin("sales", { ...order(1), discount_type: "promo10", total: 11.25 });
		assert.equal(Number(second.data.sale.discount_amount), 1.25);
		const other = "transactions/" + second.data.sale.id;
		assert.equal((await worker(other, undefined, "GET")).status, 404);
		const balance = await stock(id);
		assert.equal((await admin(other + "/correct", { ...approval, kind:"refund" })).status, 200);
		assert.equal(await stock(id), balance);
	});
	await t.test("batch movements preserve quantities and isolate waste", async () => {
		const id = await batch(10, -1);
		const waste = { batch:id, kind:"Expired", quantity:3, reason:"Shelf check" };
		assert.equal((await worker("stock-movements",waste)).status,200);
		assert.equal(await stock(id),7);
		assert.equal((await worker("stock-movements",{...waste,quantity:8})).status,400);
		assert.equal((await worker("stock-movements",{...waste,kind:"Increase"})).status,403);
		const loc = await rows("INSERT INTO product_locations (name) VALUES ('Test shelf')");
		assert.equal((await admin("stock-movements",{...waste,kind:"Transfer",destination:loc.insertId})).status,200);
		assert.equal(await stock(id),4);
		const month = (await rows("SELECT DATE_FORMAT(UTC_TIMESTAMP()+INTERVAL 8 HOUR,'%Y-%m') AS period"))[0].period;
		const report = (await admin("stock-movements?month="+month+"&product="+product,undefined,"GET")).data;
		assert.equal(Number(report.waste[0].units),3);
		for (const kind of ["Sale","Void","Received","Expired","Transfer in","Transfer out"]) {
			assert.ok(report.events.some(e=>e.kind===kind),kind);
		}
	});
	await t.test("expired disposal rejects stale, duplicate and sellable batches atomically", async () => {
		const ids = [await batch(7,-2),await batch(5,-1),await batch(9,0)];
		const [a,b,fresh] = await rows("SELECT id,product_id,location_id,quantity,CAST(expiry_date AS CHAR) expiry_day FROM inventory WHERE id IN (?) ORDER BY id",[ids]);
		const dispose = batches => admin("stock-movements/dispose-expired",{batches,reason:"Expired during shelf check"});
		assert.equal((await dispose([a,a])).status,400);
		assert.equal((await dispose([a,fresh])).status,409);
		assert.equal((await dispose([a,{...b,quantity:4}])).status,409);
		assert.deepEqual(await Promise.all(ids.map(stock)),[7,5,9]);
		const results=await Promise.all([dispose([a,b]),dispose([b,a])]);
		assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
		assert.equal(results.find(r=>r.status===200).data.units,12);
		assert.deepEqual(await Promise.all(ids.map(stock)),[0,0,9]);
		const events=await rows("SELECT delta,balance FROM stock_movements WHERE batch_id IN (?) AND kind='Expired' ORDER BY batch_id",[ids]);
		assert.deepEqual(events.map(e=>[e.delta,e.balance]),[[-7,0],[-5,0]]);
		assert.equal((await rows("SELECT id FROM admin_audit_log WHERE action='Expired stock disposed'")).length,2);
	});
});
