const stock = require("./stock");
const { isDeepStrictEqual } = require("node:util");
const db = require("./db");
const changes = require("./changes");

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

// Resolve a delivery under the same row lock used by checkout and the audit entry.
async function receiveStock(connection, before, input) {
	const qty = input.stock_in;
	const location = input.location_id ?? before.location_id;
	const [[row]] = await connection.query(`SELECT CAST(expiry_date AS CHAR) AS expiry,
		CAST(DATE(UTC_TIMESTAMP() + INTERVAL 8 HOUR) AS CHAR) AS today
		FROM inventory WHERE id = ?`, [before.id]);
	const expiry = input.expiry_date ?? row.expiry;
	if (!Number.isInteger(qty) || qty <= 0 || qty > 2147483647 ||
		(expiry !== null && (typeof expiry !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(expiry) ||
			expiry < row.today || !Number.isFinite(Date.parse(expiry)) ||
			new Date(expiry).toISOString().slice(0, 10) !== expiry))) {
		throw new RangeError("Enter a positive whole quantity and a valid, unexpired date for this delivery.");
	}
	if (expiry !== row.expiry || location !== before.location_id) {
		return db.insert("inventory", {
			product_id: before.product_id, location_id: location, quantity: qty,
			expiry_date: expiry, reorder_level: before.reorder_level,
		}, connection);
	}
	return db.update("inventory", before.id, { quantity: Number(before.quantity) + qty }, connection);
}

async function change(req, resource, operation, input) {
	const id = req.params.id;
	const audited = req.session.role === "admin" && Object.hasOwn(resources, resource);
	const transaction = audited || resource === "users" || resource === "inventory";
	const connection = transaction ? await db.getPool().getConnection() : db.getPool();
	try {
		if (transaction) await connection.beginTransaction();
		let before;
		if (transaction && operation !== "created") {
			before = await db.readOne(resource, id, connection, true);
		}
		let row;
		if (operation === "created") row = await db.insert(resource, input, connection);
		if (operation === "updated" && resource === "inventory" && Object.hasOwn(input, "stock_in")) {
			if (before) {
				row = await receiveStock(connection, before, input);
				if (row.id !== before.id) {
					operation = "created";
					before = undefined;
				}
			}
		} else if (operation === "updated") row = await db.update(resource, id, input, connection);
		if (operation === "deleted") {
			if (resource === "inventory" && before?.quantity) {
				throw new Error("Transfer or account for all units before deleting a batch.");
			}
			row = await db.remove(resource, id, connection);
		}
		if (resource === "inventory" && row && operation !== "deleted") {
			if (input.reorder_level !== undefined && before && row.product_id) {
				await connection.query("UPDATE inventory SET reorder_level=? WHERE product_id=?", [row.reorder_level, row.product_id]);
			}
			const delta = Number(row.quantity) - Number(before?.quantity || 0);
			if (delta) await stock.record(connection, req.actor, row.id,
				input.stock_in || operation === "created" ? "Received" : "Adjustment", delta);
		}
		const revoke = resource === "users" && before && row && (operation === "deleted" ||
			before.role !== row.role || before.locked !== row.locked || before.password !== row.password);
		if (revoke && operation !== "deleted") {
			await connection.query(`UPDATE users SET session_version = session_version + 1,
				failed_attempts = 0, blocked_until = NULL WHERE id = ?`, [row.id]);
		}
		if (audited) {
			if (row && (operation !== "updated" || !isDeepStrictEqual(before, row))) {
				const details = describe(resource, row, operation === "updated" ? before : null, input);
				await record(req, resources[resource] + " " + operation, details, connection);
			}
		}
		if (transaction) await connection.commit();
		if (revoke) changes.endUser(row.id);
		return row;
	} catch (error) {
		if (transaction) await connection.rollback();
		throw error;
	} finally {
		if (transaction) connection.release();
	}
}

async function list(req, res) {
	if (req.actor.role !== "admin") return res.status(403).json({ error: "Administrator access required." });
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
