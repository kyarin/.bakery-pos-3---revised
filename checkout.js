const stock = require("./stock");
const { createHash, randomUUID } = require("node:crypto");
const db = require("./db");

// DATE columns are calendar days. A batch remains available through its expiry day in Manila.
const today = "DATE(UTC_TIMESTAMP() + INTERVAL 8 HOUR)";
const usable = `quantity > 0 AND (expiry_date IS NULL OR expiry_date >= ${today})`;
const active = "LOWER(status) IN ('active', 'available')";

async function init() {
	const pool = db.getPool();
	await pool.query(`CREATE TABLE IF NOT EXISTS checkout_payments (
		checkout_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
		request_hash CHAR(64) NOT NULL,
		sale_id INT UNIQUE,
		payment_method VARCHAR(12) NOT NULL,
		amount_paid DECIMAL(12,2),
		change_due DECIMAL(12,2),
		discount_type VARCHAR(12) NOT NULL,
		discount_amount DECIMAL(12,2),
		FOREIGN KEY (sale_id) REFERENCES sales(id)
	) ENGINE=InnoDB`);
	const [tables] = await pool.query(`SELECT ENGINE FROM information_schema.TABLES
		WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN
		('products', 'inventory', 'sales', 'sales_items', 'checkout_payments')`);
	if (tables.length !== 5 || tables.some(t => t.ENGINE !== "InnoDB")) {
		throw new Error("Checkout requires InnoDB tables");
	}
}

async function catalog(req, res) {
	if (!req.session.user) return res.sendStatus(401);
	const [rows] = await db.getPool().query(`SELECT p.*, pics.photo, COALESCE(freq.orders,0) AS frequency, COALESCE(stock.available, 0) AS available
		FROM products p LEFT JOIN product_photos pics ON pics.product_id=p.id
		LEFT JOIN (SELECT i.product_id, COUNT(DISTINCT i.sale_id) AS orders FROM sales_items i
			LEFT JOIN sale_corrections c ON c.sale_id=i.sale_id WHERE c.sale_id IS NULL GROUP BY i.product_id
		) freq ON freq.product_id=p.id LEFT JOIN (
			SELECT product_id, SUM(quantity) AS available FROM inventory
			WHERE ${usable} GROUP BY product_id
		) stock ON stock.product_id = p.id WHERE ${active}`);
	res.set("Cache-Control", "no-store").json(rows);
}

class CheckoutError extends Error {
	constructor(message, status = 400) {
		super(message);
		this.status = status;
	}
}

function cents(value) {
	if (!["string", "number"].includes(typeof value) || !/^\d{1,10}(\.\d{1,2})?$/.test(String(value))) {
		throw new CheckoutError("Enter a valid amount with up to two decimal places.");
	}
	return Math.round(Number(value) * 100);
}

const rates = new Map([["none", 0], ["senior", 20], ["pwd", 20], ["promo5", 5], ["promo10", 10], ["promo15", 15]]);

function parse(body, userId, role) {
	const { checkout_id: key, payment_method: method, discount_type: discount = "none" } = body;
	if (typeof key !== "string" || !/^[a-zA-Z0-9_-]{16,64}$/.test(key)) {
		throw new CheckoutError("Reload the POS to start a new checkout.");
	}
	if (!["cash", "card", "gcash", "maya", "other"].includes(method)) throw new CheckoutError("Choose a payment method.");
	if (discount !== "none" && (!["admin", "manager"].includes(role) || !rates.has(discount))) {
		throw new CheckoutError("Invalid discount.");
	}
	if (!Array.isArray(body.items) || !body.items.length || body.items.length > 500) {
		throw new CheckoutError("A sale requires 1 to 500 items.");
	}
	const lines = new Map();
	for (const item of body.items) {
		const id = item?.product_id;
		const qty = item?.quantity;
		if (!Number.isInteger(id) || id < 1 || id > 2147483647 ||
			!Number.isInteger(qty) || qty < 1 || qty > 2147483647) {
			throw new CheckoutError("Invalid product or quantity.");
		}
		const price = cents(item.price);
		const previous = lines.get(id);
		if (previous && previous.price !== price) throw new CheckoutError("Conflicting prices.");
		const quantity = (previous?.quantity || 0) + qty;
		if (quantity > 2147483647) throw new CheckoutError("Quantity too large.");
		lines.set(id, { id, quantity, price });
	}
	const items = [...lines.values()].sort((a, b) => a.id - b.id);
	const paid = method === "cash" ? cents(body.cash_received) : null;
	const quoted = cents(body.total);
	const hash = createHash("sha256").update(JSON.stringify({ userId, method, discount, items, paid, quoted })).digest("hex");
	return { key, hash, method, discount, items, paid, quoted, userId };
}

async function deduct(conn, product, quantity) {
	const [batches] = await conn.query(`SELECT id, quantity, location_id, CAST(expiry_date AS CHAR) AS expiry FROM inventory
		WHERE product_id = ? AND ${usable}
		ORDER BY expiry_date IS NULL, expiry_date, id FOR UPDATE`, [product.id]);
	const used = [];
	let remaining = quantity;
	for (const batch of batches) {
		const take = Math.min(remaining, batch.quantity);
		await conn.query("UPDATE inventory SET quantity = quantity - ? WHERE id = ?", [take, batch.id]);
		remaining -= take;
		used.push({ id: batch.id, qty: take, expiry: batch.expiry, location: batch.location_id });
		if (!remaining) return used;
	}
	throw new CheckoutError(`Only ${quantity - remaining} sellable units of ${product.name} remain. Adjust the cart.`, 409);
}

async function save(conn, order) {
	// A concurrent retry waits for the first transaction to commit or roll back.
	try {
		await conn.query(`INSERT INTO checkout_payments (checkout_id, request_hash, payment_method, discount_type)
			VALUES (?, ?, ?, ?)`, [order.key, order.hash, order.method, order.discount]);
	} catch (err) {
		if (err.code !== "ER_DUP_ENTRY") throw err;
		const [[prior]] = await conn.query("SELECT request_hash FROM checkout_payments WHERE checkout_id = ?", [order.key]);
		if (prior?.request_hash !== order.hash) throw new CheckoutError("This checkout already used different details.", 409);
		return false;
	}

	let gross = 0;
	// Always lock products in ascending ID order, regardless of cart order.
	for (const line of order.items) {
		const [[product]] = await conn.query(`SELECT id, name, sku, price FROM products
			WHERE id = ? AND ${active} FOR UPDATE`, [line.id]);
		if (!product) throw new CheckoutError("A product is unavailable. Remove it from the cart.", 409);
		const price = cents(product.price);
		if (price !== line.price) throw new CheckoutError(`${product.name} changed price. Remove and re-add it.`, 409);
		line.amount = price * line.quantity;
		gross += line.amount;
		if (gross > 999999999999) throw new CheckoutError("Order total exceeds the supported amount.");
		line.name = product.name;
		line.sku = product.sku;
		line.batches = await deduct(conn, product, line.quantity);
	}
	const discount = Math.round(gross * rates.get(order.discount) / 100);
	const total = gross - discount;
	if (total !== order.quoted) throw new CheckoutError("Total changed. Review the cart.", 409);
	const paid = order.paid ?? total;
	if (paid < total) throw new CheckoutError("Insufficient cash.");

	const sale = await db.insert("sales", {
		receipt_no: "R-" + randomUUID(), total: total / 100, user_id: order.userId,
	}, conn);
	for (const line of order.items) {
		for (const batch of line.batches) {
			await stock.record(conn, order.actor, batch.id, "Sale", -batch.qty, sale.receipt_no);
		}
		await db.insert("sales_items", {
			sale_id: sale.id, product_id: line.id, quantity: line.quantity,
			price: line.price / 100, total: line.amount / 100,
		}, conn);
	}
	const snapshot = order.items.map(line => ({
		name: line.name, sku: line.sku, product_id: line.id, quantity: line.quantity,
		price: line.price / 100, total: line.amount / 100, batches: line.batches,
	}));
	await conn.query("INSERT INTO pos_receipts (sale_id, cashier, receipt_lines) VALUES (?,?,?)",
		[sale.id, order.cashier, JSON.stringify(snapshot)]);
	await conn.query(`UPDATE checkout_payments SET sale_id = ?, amount_paid = ?, change_due = ?,
		discount_amount = ? WHERE checkout_id = ?`, [sale.id, paid / 100, (paid - total) / 100, discount / 100, order.key]);
	return true;
}

async function complete(req, res) {
	if (!req.session.user) return res.sendStatus(401);
	let order;
	try {
		order = parse(req.body || {}, req.session.user.id, req.session.role);
		order.actor = req.actor;
		order.cashier = req.actor.fullName || req.actor.username;
	} catch (err) {
		if (err instanceof CheckoutError) return res.status(err.status).json({ error: err.message });
		throw err;
	}
	const conn = await db.getPool().getConnection();
	try {
		await conn.beginTransaction();
		const created = await save(conn, order);
		const [[sale]] = await conn.query(`SELECT s.*, p.payment_method, p.amount_paid, p.change_due,
			p.discount_type, p.discount_amount FROM sales s JOIN checkout_payments p ON s.id = p.sale_id
			WHERE p.checkout_id = ?`, [order.key]);
		const [items] = await conn.query("SELECT * FROM sales_items WHERE sale_id = ? ORDER BY id", [sale.id]);
		await conn.commit();
		res.status(created ? 201 : 200).json({ sale, items });
	} catch (err) {
		await conn.rollback();
		if (err instanceof CheckoutError) return res.status(err.status).json({ error: err.message });
		throw err;
	} finally {
		conn.release();
	}
}

module.exports = { init, catalog, complete };

