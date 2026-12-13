const db = require("./db");
const changes = require("./changes");

async function init() {
	await db.getPool().query(`CREATE TABLE IF NOT EXISTS stock_movements (
		id BIGINT PRIMARY KEY AUTO_INCREMENT, happened DATETIME NOT NULL,
		batch_id INT NOT NULL, product_id INT, product VARCHAR(255), location VARCHAR(255),
		actor_id INT NOT NULL, actor VARCHAR(255), kind VARCHAR(32) NOT NULL,
		delta INT NOT NULL, balance INT NOT NULL, reason VARCHAR(255),
		unit_price DECIMAL(10,2), INDEX(product_id, id), INDEX(happened)
	) ENGINE=InnoDB`);
}

// Record the resulting batch balance on the caller's transaction connection.
async function record(conn, actor, id, kind, delta, reason = "") {
	await conn.query(`INSERT INTO stock_movements
		(happened,batch_id,product_id,product,location,actor_id,actor,kind,delta,balance,reason,unit_price)
		SELECT UTC_TIMESTAMP()+INTERVAL 8 HOUR,i.id,i.product_id,p.name,l.name,?,?,?,?,i.quantity,?,p.price
		FROM inventory i LEFT JOIN products p ON p.id=i.product_id
		LEFT JOIN product_locations l ON l.id=i.location_id WHERE i.id=?`,
		[actor.id, actor.username, kind, delta, reason, id]);
}

async function history(req, res) {
	const date = String(req.query.month || "");
	if (!/^\d{4}-(0[1-9]|1[012])$/.test(date)) return res.status(400).json({ error: "Select a month." });
	const start = date + "-01";
	const params = [start, start];
	let filter = " WHERE happened >= ? AND happened < DATE_ADD(?, INTERVAL 1 MONTH)";
	if (req.query.product) {
		filter += " AND product_id = ?";
		params.push(Number(req.query.product));
	}
	const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
	const [events] = await db.getPool().query(`SELECT *, DATE_FORMAT(happened,'%b %e, %H:%i') AS stamp
		FROM stock_movements ${filter} ORDER BY id DESC LIMIT 31 OFFSET ?`, [...params,offset]);
	const [waste] = await db.getPool().query(`SELECT product_id,product, SUM(-delta) AS units,
		SUM(-delta*unit_price) AS retail,
		SUM(IF(DATE(happened)=DATE(UTC_TIMESTAMP()+INTERVAL 8 HOUR),-delta,0)) AS today
		FROM stock_movements ${filter} AND kind IN ('Expired','Damaged','Spoiled','Unsold')
		GROUP BY product_id,product ORDER BY units DESC`, params);
	res.json({ events: events.slice(0,30), more: events.length > 30, waste });
}

async function move(req, res) {
	const { batch, kind, quantity, destination, reason } = req.body || {};
	const elevated = req.actor.role !== "worker";
	const waste = ["Expired","Damaged","Spoiled","Unsold"].includes(kind);
	if (!waste && !elevated) return res.status(403).json({ error: "Manager access required." });
	if ((!waste && !["Transfer","Increase","Decrease"].includes(kind)) ||
		!Number.isInteger(batch) || !Number.isInteger(quantity) || quantity < 1 || quantity > 2147483647 ||
		typeof reason !== "string" || !reason.trim() || reason.length > 255) {
		return res.status(400).json({ error: "Enter a valid movement, whole quantity and reason." });
	}
	const conn = await db.getPool().getConnection();
	try {
		await conn.beginTransaction();
		const [[item]] = await conn.query(`SELECT *, CAST(expiry_date AS CHAR) AS expiry,
			expiry_date < DATE(UTC_TIMESTAMP()+INTERVAL 8 HOUR) AS expired FROM inventory WHERE id=? FOR UPDATE`, [batch]);
		const delta = kind === "Increase" ? quantity : -quantity;
		if (!item || item.quantity + delta < 0 || item.quantity + delta > 2147483647) throw new RangeError("Check the available batch quantity.");
		if (kind === "Expired" && !item.expired) throw new RangeError("This batch has not expired.");
		if (kind === "Transfer") {
			if (!Number.isInteger(destination) || destination === item.location_id ||
				!(await conn.query("SELECT id FROM product_locations WHERE id=?", [destination]))[0].length) {
				throw new RangeError("Choose a different destination.");
			}
			const [result] = await conn.query(`INSERT INTO inventory(product_id,location_id,expiry_date,quantity,reorder_level)
				VALUES (?,?,?,?,?)`, [item.product_id,destination,item.expiry,quantity,item.reorder_level]);
			await record(conn, req.actor, result.insertId, "Transfer in", quantity, reason);
		}
		await conn.query("UPDATE inventory SET quantity=quantity+? WHERE id=?", [delta,batch]);
		await record(conn, req.actor, batch, kind === "Transfer" ? "Transfer out" : kind, delta, reason);
		if (req.actor.role === "admin") {
			await require("./audit").record(req, "Inventory updated", kind + " · Batch #" + batch + " · " + delta + " units · " + reason, conn);
		}
		await conn.commit();
		res.json({ ok: true });
	} catch (err) {
		await conn.rollback();
		if (err instanceof RangeError) return res.status(400).json({ error: err.message });
		throw err;
	} finally { conn.release(); }
}

async function disposeExpired(req, res) {
	const { batches, reason } = req.body || {};
	if (!Array.isArray(batches) || !batches.length ||
		batches.some(b => !Number.isSafeInteger(b?.id) || b.id < 1 ||
			!Number.isSafeInteger(b.quantity) || b.quantity < 1) ||
		typeof reason !== "string" || !reason.trim() || reason.length > 255) {
		return res.status(400).json({ error: "Select expired batches and enter a disposal reason." });
	}
	const expected = new Map(batches.map(b => [b.id, b]));
	if (expected.size !== batches.length) return res.status(400).json({ error: "Duplicate batch selected." });
	const conn = await db.getPool().getConnection();
	try {
		await conn.beginTransaction();
		const [locked] = await conn.query(`SELECT id, product_id, location_id, quantity,
			CAST(expiry_date AS CHAR) AS expiry_day FROM inventory
			WHERE id IN (?) AND expiry_date < DATE(UTC_TIMESTAMP()+INTERVAL 8 HOUR)
			ORDER BY id FOR UPDATE`, [[...expected.keys()]]);
		if (locked.length !== expected.size || locked.some(row => {
			const b = expected.get(row.id);
			return b.quantity !== row.quantity || b.expiry_day !== row.expiry_day ||
				b.product_id !== row.product_id || b.location_id !== row.location_id;
		})) {
			await conn.rollback();
			return res.status(409).json({ error: "Stock changed or a batch is not expired. Nothing was disposed. Review the updated batches." });
		}
		await conn.query("UPDATE inventory SET quantity=0 WHERE id IN (?)", [[...expected.keys()]]);
		for (const row of locked) {
			await record(conn, req.actor, row.id, "Expired", -row.quantity, reason.trim());
			await require("./audit").record(req, "Expired stock disposed",
				"Batch #" + row.id + " · " + row.quantity + " units · " + reason.trim(), conn);
		}
		await conn.commit();
		res.json({ units: locked.reduce((sum, row) => sum + row.quantity, 0) });
	} catch (err) {
		await conn.rollback();
		throw err;
	} finally { conn.release(); }
}

function routes(app, wrap) {
	app.post("/api/stock-movements/dispose-expired", changes.watch("inventory"), wrap(disposeExpired));
	app.get("/api/stock-movements", wrap(history));
	app.post("/api/stock-movements", changes.watch("inventory"), wrap(move));
}
module.exports = { init, routes, record };

