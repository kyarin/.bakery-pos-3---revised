const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID, randomBytes } = require("node:crypto");
const { spawn, execFileSync } = require("node:child_process");
const { once } = require("node:events");

const name = "bakery_auth_test_" + randomBytes(12).toString("hex");
process.env.DB_NAME = name;
process.env.PORT = "0";
process.env.USE_MYSQL = "1";
const db = require("../backend/db");

test("staff access integration using an isolated MySQL schema", { timeout: 45000 }, async t => {
	await db.init();
	const pool = db.getPool();
	const rows = async (sql, args = []) => (await pool.query(sql, args))[0];
	assert.equal((await rows("SELECT DATABASE() AS db"))[0].db, name);
	t.after(async () => {
		try {
			if (/^bakery_auth_test_[a-f0-9]{24}$/.test(name)) await pool.query("DROP DATABASE ??", [name]);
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
	const manager = await login("manager", "manager123");
	const get = (client, path) => client(path, undefined, "GET");
	const confirm = (client, scope, password) => client("auth/confirm", { scope, password });
	await t.test("account and report permissions follow the signed-in role", async () => {
		assert.equal((await fetch(base + "users")).status, 401);
		for (const client of [worker, manager]) {
			assert.equal((await get(client, "users")).status, 403);
			assert.equal((await get(client, "audit-log")).status, 403);
			assert.equal((await client("auth/register", {})).status, 403);
		}
		assert.equal((await get(worker, "cashiers")).status, 403);
		assert.equal((await get(worker, "sales/summary")).status, 403);
		const cashier = (await get(worker, "auth/me")).data.user;
		assert.ok((await get(worker, "sales")).data.every(sale => sale.user_id === cashier.id));
		const users = (await get(admin, "users")).data;
		assert.ok(users.length > 0 && users.every(u => !("password" in u) && !("session_version" in u)));
		const cashiers = (await get(manager, "cashiers")).data;
		assert.deepEqual(Object.keys(cashiers[0]).sort(), ["fullName", "id", "username"]);
		assert.equal((await get(manager, "sales/summary")).status, 200);
	});
	await t.test("stock receipt is permitted for workers but direct stock edits are not", async () => {
		const batch = await rows("INSERT INTO inventory (quantity) VALUES (1)");
		const path = "inventory/" + batch.insertId;
		assert.equal((await worker(path, { quantity: 42 }, "PUT")).status, 403);
		assert.equal((await worker(path, { stock_in: 2 }, "PUT")).data.quantity, 3);
		assert.equal((await worker("categories", { name: "Bread" })).status, 403);
	});
	await t.test("management changes require the signed-in manager's password", async () => {
		const category = { name: "Morning buns" };
		assert.equal((await manager("categories", category)).status, 403);
		assert.equal((await confirm(manager, "products", "wrong")).status, 403);
		assert.equal((await confirm(manager, "products", "manager123")).status, 200);
		assert.equal((await manager("categories", category)).status, 201);
		assert.equal((await manager("suppliers", {})).status, 403);
	});
	await t.test("admin changes revoke sessions and never return plaintext or hashes", async () => {
		const account = { username: "newstaff", password: "Temporary-01", role: "worker", fullName: "Test Worker" };
		assert.equal((await admin("users", account)).status, 403);
		assert.equal((await confirm(admin, "users", "admin123")).status, 200);
		const self = (await get(admin, "auth/me")).data.user.id;
		assert.equal((await admin("users/" + self, { locked: 1 }, "PUT")).status, 400);
		const created = await admin("users", account);
		assert.equal(created.status, 201);
		const path = "users/" + created.data.id;
		const session = await login(account.username, account.password);
		const updated = await admin(path, { password: "Updated-02" }, "PUT");
		assert.equal(updated.status, 200);
		assert.ok(!("password" in updated.data));
		assert.match((await rows("SELECT password FROM users WHERE id=?", [created.data.id]))[0].password, /^pbkdf2\$/);
		assert.equal((await get(session, "auth/me")).status, 401);
		const next = await login(account.username, "Updated-02");
		await admin(path, { locked: 1 }, "PUT");
		await admin(path, { locked: 0 }, "PUT");
		assert.equal((await get(next, "auth/me")).status, 401);
		const last = await login(account.username, "Updated-02");
		await admin(path, { role: "manager" }, "PUT");
		assert.equal((await get(last, "auth/me")).status, 401);
		const removed = await admin(path, undefined, "DELETE");
		assert.equal(removed.status, 200);
		assert.ok(!("password" in removed.data.removed));
	});
	await t.test("profile changes require the current password and a password change ends other sessions", async () => {
		const profile = { fullName: "Baker", password: "Fresh-2026", currentPassword: "wrong" };
		assert.equal((await worker("auth/profile", profile, "PUT")).status, 403);
		const other = await login("worker1", "worker123");
		profile.currentPassword = "worker123";
		assert.equal((await worker("auth/profile", profile, "PUT")).status, 200);
		assert.equal((await get(other, "auth/me")).status, 401);
		const fresh = await login("worker1", profile.password);
		assert.equal((await get(fresh, "auth/me")).data.user.fullName, "Baker");
	});
	await t.test("five failed attempts pause verification and the pause expires", async () => {
		for (let i = 1; i <= 5; i++) {
			assert.equal((await confirm(manager, "products", "wrong")).status, i === 5 ? 429 : 403);
		}
		assert.equal((await confirm(manager, "products", "manager123")).status, 429);
		await rows("UPDATE users SET blocked_until = UTC_TIMESTAMP() - INTERVAL 1 SECOND WHERE username='manager'");
		assert.equal((await confirm(manager, "products", "manager123")).status, 200);
	});
});
