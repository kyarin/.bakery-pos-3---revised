const { isDeepStrictEqual } = require("node:util");
const db = require("./db");

const resources = {
	products: "Product",
	suppliers: "Supplier",
	users: "User",
	categories: "Category",
	inventory: "Inventory",
	locations: "Location",
	purchases: "Purchase",
};

async function init() {
	await db.getPool().query(`CREATE TABLE IF NOT EXISTS admin_audit_log (
		id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
		created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
		actor_id INT NOT NULL,
		actor VARCHAR(255) NOT NULL,
		action VARCHAR(100) NOT NULL,
		details TEXT NOT NULL,
		ip_address VARCHAR(64) NOT NULL
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}

async function record(req, action, details, connection = db.getPool()) {
	const { role, user } = req.session;
	if (role !== "admin" || !user) return;
	await connection.execute(
		`INSERT INTO admin_audit_log (actor_id, actor, action, details, ip_address)
		 VALUES (?, ?, ?, ?, ?)`,
		[user.id, user.username, action, details, req.ip.replace(/^::ffff:/, "")],
	);
}

function displayValue(value) {
	if (value instanceof Date) return value.toLocaleDateString("en-GB");
	return String(value ?? "none");
}

// Only describe known fields. Never serialize request bodies or credentials.
function describe(resource, row, before, input) {
	const label = row.username || row.name || (row.product_id && "Product #" + row.product_id);
	const parts = [resources[resource] + " #" + row.id];
	if (label) parts.push(label);
	const fields = [
		"quantity", "reorder_level", "price", "role", "locked", "active",
		"status", "location_id", "supplier_id", "category_id", "expiry_date",
	];
	for (const key of fields) {
		if (!(key in row) || (before && String(before[key]) === String(row[key]))) continue;
		const change = before ? displayValue(before[key]) + " → " : "";
		parts.push(key.replaceAll("_", " ") + " " + change + displayValue(row[key]));
	}
	if (before) {
		for (const key of ["name", "username", "sku"]) {
			if (before[key] && before[key] !== row[key]) {
				parts.push(key + " " + before[key] + " → " + row[key]);
			}
		}
		for (const key of ["contact", "phone", "email", "address", "fullName", "description"]) {
			if (before[key] !== row[key]) parts.push(key + " changed");
		}
	}
	if (before && resource === "users" && input.password) parts.push("password changed");
	return parts.join(" · ");
}

async function change(req, resource, operation, input) {
	const id = req.params.id;
	const audited = req.session.role === "admin" && Object.hasOwn(resources, resource);
	const connection = audited ? await db.getPool().getConnection() : db.getPool();
	try {
		if (audited) await connection.beginTransaction();
		let before;
		if (audited && operation !== "created") {
			before = await db.readOne(resource, id, connection, true);
		}
		let row;
		if (operation === "created") row = await db.insert(resource, input, connection);
		if (operation === "updated") row = await db.update(resource, id, input, connection);
		if (operation === "deleted") row = await db.remove(resource, id, connection);
		if (audited) {
			if (row && (operation !== "updated" || !isDeepStrictEqual(before, row))) {
				const details = describe(resource, row, operation === "updated" ? before : null, input);
				await record(req, resources[resource] + " " + operation, details, connection);
			}
			await connection.commit();
		}
		return row;
	} catch (error) {
		if (audited) await connection.rollback();
		throw error;
	} finally {
		if (audited) connection.release();
	}
}

async function list(req, res) {
	if (req.session.role !== "admin" || !req.session.user) return res.sendStatus(403);
	const actor = await db.readOne("users", req.session.user.id);
	if (!actor || actor.locked || actor.role !== "admin") return res.sendStatus(403);
	const query = String(req.query.q || "").trim().slice(0, 150);
	const [rows] = await db.getPool().execute(
		`SELECT created_at, actor_id, actor, action, details, ip_address
		 FROM admin_audit_log
		 WHERE action NOT IN ('Page viewed', 'Purchase history viewed', 'Signed in', 'Signed out')
		 AND LOCATE(?, CONCAT_WS(' ', actor, actor_id, action, details, ip_address, created_at)) > 0
		 ORDER BY id DESC LIMIT 50`,
		[query],
	);
	res.set("Cache-Control", "no-store").json(rows);
}

module.exports = { init, record, change, list, resources };
