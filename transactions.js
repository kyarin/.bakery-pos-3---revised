const stock = require("./stock");
const db = require("./db");
const auth = require("./auth");
const changes = require("./changes");

async function init() {
	const pool = db.getPool();
	await pool.query(`CREATE TABLE IF NOT EXISTS pos_receipts (
		sale_id INT PRIMARY KEY, cashier VARCHAR(255), receipt_lines JSON NOT NULL,
		FOREIGN KEY (sale_id) REFERENCES sales(id)
	) ENGINE=InnoDB`);
	await pool.query(`CREATE TABLE IF NOT EXISTS sale_corrections (
		sale_id INT PRIMARY KEY, kind VARCHAR(10) NOT NULL, reason VARCHAR(255) NOT NULL,
		requested_by INT NOT NULL, approved_by INT NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
		FOREIGN KEY (sale_id) REFERENCES sales(id)
	) ENGINE=InnoDB`);
	await pool.query(`CREATE TABLE IF NOT EXISTS product_photos (
		product_id INT PRIMARY KEY, photo MEDIUMTEXT NOT NULL,
		FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
	) ENGINE=InnoDB`);
}

// Keep original receipts in history, exclude reversed orders from dashboard and report totals.
async function netSales(resource, actor) {
	const items = resource === "sales_items";
	const [rows] = await db.getPool().query(`SELECT ${items ? "i" : "s"}.* FROM sales s
		${items ? "JOIN sales_items i ON i.sale_id=s.id" : ""}
		LEFT JOIN sale_corrections c ON c.sale_id=s.id WHERE c.sale_id IS NULL
		${actor.role === "worker" ? "AND s.user_id=?" : ""}`, [actor.id]);
	return rows;
}

const receiptSQL = `SELECT s.*, p.payment_method, p.amount_paid, p.change_due, p.discount_type,
	p.discount_amount, c.kind, c.reason, c.created_at AS corrected_at,
	COALESCE(r.cashier,u.fullName,u.username,'Former staff') AS cashier, r.sale_id IS NOT NULL AS tracked
	FROM sales s LEFT JOIN checkout_payments p ON s.id=p.sale_id
	LEFT JOIN pos_receipts r ON s.id=r.sale_id LEFT JOIN users u ON u.id=s.user_id
	LEFT JOIN sale_corrections c ON c.sale_id=s.id`;

function lines(value) {
	return typeof value === "string" ? JSON.parse(value) : value;
}

async function history(req, res) {
	const query = String(req.query.q || "").trim().slice(0, 64);
	const offset = Math.max(0, Math.min(1000000, parseInt(req.query.offset, 10) || 0));
	const worker = req.actor.role === "worker";
	const [rows] = await db.getPool().query(receiptSQL + `
		WHERE LOCATE(?,s.receipt_no)>0 ${worker ? "AND s.user_id=?" : ""}
		ORDER BY s.id DESC LIMIT 21 OFFSET ?`, worker ? [query, req.actor.id, offset] : [query, offset]);
	res.json({ sales: rows.slice(0, 20), more: rows.length > 20 });
}

async function receipt(req, res) {
	const pool = db.getPool();
	const [[sale]] = await pool.query(receiptSQL + " WHERE s.id=?", [req.params.id]);
	if (!sale || (req.actor.role === "worker" && sale.user_id !== req.actor.id)) {
		return res.status(404).json({ error: "Receipt unavailable." });
	}
	const [[snapshot]] = await pool.query("SELECT receipt_lines FROM pos_receipts WHERE sale_id=?", [sale.id]);
	const items = snapshot ? lines(snapshot.receipt_lines).map(({ batches, ...item }) => item)
		: (await pool.query(`SELECT i.*, p.name, p.sku FROM sales_items i
			LEFT JOIN products p ON i.product_id=p.id WHERE i.sale_id=? ORDER BY i.id`, [sale.id]))[0];
	res.json({ sale, items });
}

async function correct(req, res) {
	const { kind, reason, username, password } = req.body || {};
	if (!["refund", "void"].includes(kind) || typeof reason !== "string" || !reason.trim() ||
		reason.length > 255 || typeof username !== "string" || !username.trim() || !password) {
		return res.status(400).json({ error: "Enter the reason and approval details." });
	}
	const approver = await auth.verify(res, username.trim(), password);
	if (!approver) return;
	if (!["admin", "manager"].includes(approver.role)) return res.status(403).json({ error: "Manager approval required." });
	const conn = await db.getPool().getConnection();
	try {
		await conn.beginTransaction();
		const [[sale]] = await conn.query("SELECT * FROM sales WHERE id=? FOR UPDATE", [req.params.id]);
		if (!sale || (req.actor.role === "worker" && sale.user_id !== req.actor.id)) {
			await conn.rollback();
			return res.status(404).json({ error: "Sale unavailable." });
		}
		await conn.query(`INSERT INTO sale_corrections (sale_id,kind,reason,requested_by,approved_by)
			VALUES (?,?,?,?,?)`, [sale.id, kind, reason.trim(), req.actor.id, approver.id]);
		if (kind === "void") {
			const [[snapshot]] = await conn.query("SELECT receipt_lines FROM pos_receipts WHERE sale_id=?", [sale.id]);
			if (!snapshot) throw new Error("Missing batch");
			for (const item of lines(snapshot.receipt_lines)) {
				for (const batch of item.batches) {
					const [result] = await conn.query(`UPDATE inventory SET quantity=quantity+?
						WHERE id=? AND product_id=? AND expiry_date <=> ? AND location_id <=> ?`,
						[batch.qty, batch.id, item.product_id, batch.expiry, batch.location]);
					if (!result.affectedRows) throw new Error("Missing batch");
					await stock.record(conn, req.actor, batch.id, "Void", batch.qty, sale.receipt_no);
				}
			}
		}
		await conn.commit();
		res.json({ ok: true });
	} catch (err) {
		await conn.rollback();
		if (err.code === "ER_DUP_ENTRY") return res.status(409).json({ error: "Already refunded or voided." });
		if (err.message === "Missing batch") return res.status(409).json({ error: "Original batch unavailable. No changes saved." });
		throw err;
	} finally {
		conn.release();
	}
}

async function photo(req, res) {
	const image = req.body?.photo;
	if (image === "") await db.getPool().query("DELETE FROM product_photos WHERE product_id=?", [req.params.id]);
	else {
		if (typeof image !== "string" || image.length > 95000 || !/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(image)) {
			return res.status(400).json({ error: "Choose a smaller image." });
		}
		await db.getPool().query(`INSERT INTO product_photos (product_id,photo) VALUES (?,?)
			ON DUPLICATE KEY UPDATE photo=VALUES(photo)`, [req.params.id, image]);
	}
	res.json({ ok: true });
}

function routes(app, wrap) {
	app.get("/api/transactions", wrap(history));
	app.get("/api/transactions/:id", wrap(receipt));
	app.post("/api/transactions/:id/correct", changes.watch("sales"), wrap(correct));
	app.put("/api/product-photo/:id", auth.staff, changes.watch("products"), wrap(photo));
}

module.exports = { init, routes, netSales };

