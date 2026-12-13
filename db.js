const mysql = require("mysql2/promise");
require("dotenv").config();

const enabled =
	process.env.USE_MYSQL === "1" || process.env.USE_MYSQL === "true";
let pool = null;

function formatDateTime(value) {
	if (!value) return null;
	const d = value instanceof Date ? value : new Date(value);
	if (isNaN(d.getTime())) return null;
	const pad = (n) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

async function init() {
	if (!enabled) return;
	const DB_HOST = process.env.DB_HOST || "localhost";
	const DB_PORT = process.env.DB_PORT
		? parseInt(process.env.DB_PORT, 10)
		: 3306;
	const DB_USER = process.env.DB_USER || "root";
	const DB_PASSWORD = process.env.DB_PASSWORD || "";
	const DB_NAME = process.env.DB_NAME || "bakery_pos";

	const tmp = await mysql.createConnection({
		host: DB_HOST,
		port: DB_PORT,
		user: DB_USER,
		password: DB_PASSWORD,
	});
	await tmp.query(`CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\``);
	await tmp.end();

	pool = mysql.createPool({
		host: DB_HOST,
		port: DB_PORT,
		user: DB_USER,
		password: DB_PASSWORD,
		database: DB_NAME,
		waitForConnections: true,
		connectionLimit: 10,
	});
}

function isEnabled() {
	return enabled && !!pool;
}

function getPool() {
	return pool;
}

function normalizeNameForSave(name) {
	if (!name) return "";
	name = String(name).trim().replace(/\s+/g, " ");
	return name
		.split(" ")
		.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
		.join(" ");
}

function tableFor(resource) {
	switch (resource) {
		case "products":
			return "products";
		case "suppliers":
			return "suppliers";
		case "users":
			return "users";
		case "categories":
			return "categories";
		case "inventory":
			return "inventory";
		case "locations":
			return "product_locations";
		case "purchases":
			return "purchases";
		case "sales":
			return "sales";
		case "sales_items":
			return "sales_items";
		default:
			return null;
	}
}

async function readAll(resource) {
	if (!pool) throw new Error("DB not initialized");
	const table = tableFor(resource);
	if (!table) throw new Error("Unknown resource");
	if (resource === "inventory") {
		const [rows] = await pool.query(
			`SELECT inventory.*, product_locations.name AS location FROM \`inventory\` LEFT JOIN product_locations ON inventory.location_id = product_locations.id`,
		);
		return rows.map((r) => Object.assign({}, r));
	}
	const [rows] = await pool.query(`SELECT * FROM \`${table}\``);
	return rows.map((r) => Object.assign({}, r));
}

async function readOne(resource, id, pool = getPool(), lock = false) {
	const suffix = lock ? " FOR UPDATE" : "";
	if (!pool) throw new Error("DB not initialized");
	const table = tableFor(resource);
	if (!table) throw new Error("Unknown resource");
	if (resource === "inventory") {
		const [rows] = await pool.query(
			`SELECT inventory.*, product_locations.name AS location FROM \`inventory\` LEFT JOIN product_locations ON inventory.location_id = product_locations.id WHERE inventory.id = ?${suffix}`,
			[id],
		);
		if (!rows || rows.length === 0) return null;
		return Object.assign({}, rows[0]);
	}
	const [rows] = await pool.query(`SELECT * FROM \`${table}\` WHERE id = ?${suffix}`, [
		id,
	]);
	if (!rows || rows.length === 0) return null;
	return Object.assign({}, rows[0]);
}

async function insert(resource, obj, pool = getPool()) {
	if (!pool) throw new Error("DB not initialized");
	const table = tableFor(resource);
	if (!table) throw new Error("Unknown resource");

	switch (resource) {
		case "products": {
			let { name, sku, description, price, supplier_id, category_id, status } =
				obj;

			name = normalizeNameForSave(name);

			if (sku) {
				const [rowsSku] = await pool.query(
					`SELECT id FROM products WHERE sku = ? LIMIT 1`,
					[sku],
				);
				if (rowsSku && rowsSku.length > 0)
					throw new Error("SKU already exists");
			}
			if (name) {
				const [rowsName] = await pool.query(
					`SELECT id FROM products WHERE name = ? LIMIT 1`,
					[name],
				);
				if (rowsName && rowsName.length > 0)
					throw new Error("Product name already exists");
			}
			const [res] = await pool.query(
				`INSERT INTO products (name, sku, description, price, supplier_id, category_id, status) VALUES (?, ?, ?, ?, ?, ?, ?)`,
				[
					name || "",
					sku || null,
					description || "",
					price || 0,
					supplier_id || null,
					category_id || null,
					status || "Available",
				],
			);
			return Object.assign({
				id: res.insertId,
				name,
				sku,
				description,
				price,
				supplier_id,
				category_id,
				status,
			});
		}
		case "suppliers": {
			let { name, contact, phone, email, address, active } = obj;

			name = normalizeNameForSave(name);

			if (name) {
				const [rowsName] = await pool.query(
					`SELECT id FROM suppliers WHERE name = ? LIMIT 1`,
					[name],
				);
				if (rowsName && rowsName.length > 0)
					throw new Error("Supplier name already exists");
			}
			const [res] = await pool.query(
				`INSERT INTO suppliers (name, contact, phone, email, address, active) VALUES (?, ?, ?, ?, ?, ?)`,
				[
					name || "",
					contact || "",
					phone || "",
					email || "",
					address || "",
					typeof active !== "undefined" ? active : 1,
				],
			);
			return Object.assign({
				id: res.insertId,
				name,
				contact,
				phone,
				email,
				address,
				active: typeof active !== "undefined" ? active : 1,
			});
		}
		case "users": {
			const { username, password, role, fullName, email } = obj;
			
			let incomingLocked = 0;
			if ("locked" in obj) incomingLocked = obj.locked ? 1 : 0;
			else if ("active" in obj)
				incomingLocked = obj.active === 0 || obj.active === "0" ? 1 : 0;
			else if ("status" in obj)
				incomingLocked =
					String(obj.status || "").toLowerCase() === "active" ? 0 : 1;
			try {
				
				const [res] = await pool.query(
					`INSERT INTO users (username, password, role, fullName, email, locked) VALUES (?, ?, ?, ?, ?, ?)`,
					[
						username,
						password,
						role || "worker",
						fullName || "",
						email || "",
						incomingLocked,
					],
				);
				return Object.assign({
					id: res.insertId,
					username,
					role: role || "worker",
					fullName,
					email,
					locked: incomingLocked,
				});
			} catch (e) {
				
				const [res] = await pool.query(
					`INSERT INTO users (username, password, role, fullName, email) VALUES (?, ?, ?, ?, ?)`,
					[username, password, role || "worker", fullName || "", email || ""],
				);
				return Object.assign({
					id: res.insertId,
					username,
					role: role || "worker",
					fullName,
					email,
				});
			}
		}
		case "categories": {
			const { name } = obj;
			const [res] = await pool.query(
				`INSERT INTO categories (name) VALUES (?)`,
				[name || ""],
			);
			return Object.assign({ id: res.insertId, name });
		}
		case "inventory": {
			const {
				product_id,
				location_id,
				quantity,
				reorder_level,
				expiry_date,
				expiry,
			} = obj;

			const rawDate = expiry_date || expiry || null;

			let dateVal = null;
			if (rawDate) {
				const d = rawDate instanceof Date ? rawDate : new Date(rawDate);
				if (!isNaN(d.getTime())) {
					const pad = (n) => String(n).padStart(2, "0");
					dateVal = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
				}
			}
			const [res] = await pool.query(
				`INSERT INTO inventory (product_id, location_id, quantity, reorder_level, expiry_date) VALUES (?, ?, ?, ?, ?)`,
				[
					product_id || null,
					location_id || null,
					quantity || 0,
					reorder_level || 0,
					dateVal,
				],
			);
			return Object.assign({
				id: res.insertId,
				product_id,
				location_id,
				quantity,
				reorder_level,
				expiry_date: dateVal,
			});
		}
		case "purchases": {
			const { product_id, supplier_id, quantity, price, date } = obj;
			const dateVal = formatDateTime(date) || formatDateTime(new Date());
			const [res] = await pool.query(
				`INSERT INTO purchases (product_id, supplier_id, quantity, price, date) VALUES (?, ?, ?, ?, ?)`,
				[product_id, supplier_id, quantity, price, dateVal],
			);
			return Object.assign({
				id: res.insertId,
				product_id,
				supplier_id,
				quantity,
				price,
				date: dateVal,
			});
		}
		case "sales": {
			const { receipt_no, total, date, user_id } = obj;
			const dateVal = formatDateTime(date) || formatDateTime(new Date());
			const [res] = await pool.query(
				`INSERT INTO sales (receipt_no, total, date, user_id) VALUES (?, ?, ?, ?)`,
				[receipt_no || "", total || 0, dateVal, user_id || null],
			);
			return Object.assign({
				id: res.insertId,
				receipt_no,
				total,
				date: dateVal,
				user_id,
			});
		}
		case "sales_items": {
			const { sale_id, product_id, quantity, price, total } = obj;
			const [res] = await pool.query(
				`INSERT INTO sales_items (sale_id, product_id, quantity, price, total) VALUES (?, ?, ?, ?, ?)`,
				[sale_id, product_id, quantity || 1, price || 0, total || 0],
			);
			return Object.assign({
				id: res.insertId,
				sale_id,
				product_id,
				quantity,
				price,
				total,
			});
		}
		case "locations": {
			const { name } = obj;
			const [res] = await pool.query(
				`INSERT INTO product_locations (name) VALUES (?)`,
				[name || ""],
			);
			return Object.assign({ id: res.insertId, name });
		}
		default:
			throw new Error("Unsupported resource for insert");
	}
}

async function update(resource, id, obj, pool = getPool()) {
	if (!pool) throw new Error("DB not initialized");
	const table = tableFor(resource);
	if (!table) throw new Error("Unknown resource");

	switch (resource) {
		case "products": {
			if ("sku" in obj && obj.sku) {
				const [rowsSku] = await pool.query(
					`SELECT id FROM products WHERE sku = ? AND id <> ? LIMIT 1`,
					[obj.sku, id],
				);
				if (rowsSku && rowsSku.length > 0)
					throw new Error("SKU already exists");
			}
			if ("name" in obj && obj.name) {
				obj.name = normalizeNameForSave(obj.name);
				const [rowsName] = await pool.query(
					`SELECT id FROM products WHERE name = ? AND id <> ? LIMIT 1`,
					[obj.name, id],
				);
				if (rowsName && rowsName.length > 0)
					throw new Error("Product name already exists");
			}
			const fields = [];
			const vals = [];
			[
				"name",
				"sku",
				"description",
				"price",
				"supplier_id",
				"category_id",
				"status",
			].forEach((k) => {
				if (k in obj) {
					fields.push(`${k} = ?`);
					vals.push(obj[k]);
				}
			});
			if (fields.length === 0) return readOne(resource, id, pool);
			vals.push(id);
			await pool.query(
				`UPDATE products SET ${fields.join(", ")} WHERE id = ?`,
				vals,
			);
			return readOne(resource, id, pool);
		}
		case "suppliers": {
			if ("name" in obj && obj.name) {
				obj.name = normalizeNameForSave(obj.name);
				const [rows] = await pool.query(
					`SELECT id FROM suppliers WHERE name = ? AND id <> ? LIMIT 1`,
					[obj.name, id],
				);
				if (rows && rows.length > 0)
					throw new Error("Supplier name already exists");
			}
			const fields = [];
			const vals = [];
			["name", "contact", "phone", "email", "address", "active"].forEach(
				(k) => {
					if (k in obj) {
						fields.push(`${k} = ?`);
						vals.push(obj[k]);
					}
				},
			);
			if (fields.length === 0) return readOne(resource, id, pool);
			vals.push(id);
			await pool.query(
				`UPDATE suppliers SET ${fields.join(", ")} WHERE id = ?`,
				vals,
			);
			return readOne(resource, id, pool);
		}
		case "users": {
			
			if ("status" in obj && !("locked" in obj)) {
				obj.locked =
					String(obj.status || "").toLowerCase() === "active" ? 0 : 1;
			}
			if ("active" in obj && !("locked" in obj)) {
				obj.locked = obj.active === 0 || obj.active === "0" ? 1 : 0;
			}
			const fields = [];
			const vals = [];
			["username", "password", "role", "fullName", "email", "locked"].forEach(
				(k) => {
					if (k in obj) {
						fields.push(`${k} = ?`);
						vals.push(obj[k]);
					}
				},
			);
			if (fields.length === 0) return readOne(resource, id, pool);
			vals.push(id);
			try {
				await pool.query(
					`UPDATE users SET ${fields.join(", ")} WHERE id = ?`,
					vals,
				);
			} catch (e) {
				
				const allowed = ["username", "password", "role", "fullName", "email"];
				const f2 = [];
				const v2 = [];
				allowed.forEach((k) => {
					if (k in obj) {
						f2.push(`${k} = ?`);
						v2.push(obj[k]);
					}
				});
				if (f2.length === 0) return readOne(resource, id, pool);
				v2.push(id);
				await pool.query(`UPDATE users SET ${f2.join(", ")} WHERE id = ?`, v2);
			}
			return readOne(resource, id, pool);
		}
		case "inventory": {
			if ("last_updated" in obj && !("expiry_date" in obj)) {
				obj.expiry_date = obj.last_updated;
				delete obj.last_updated;
			}
			const fields = [];
			const vals = [];
			[
				"product_id",
				"location_id",
				"quantity",
				"reorder_level",
				"expiry_date",
			].forEach((k) => {
				if (k in obj) {
					fields.push(`${k} = ?`);
					vals.push(obj[k]);
				}
			});
			if (fields.length === 0) return readOne(resource, id, pool);
			vals.push(id);
			await pool.query(
				`UPDATE inventory SET ${fields.join(", ")} WHERE id = ?`,
				vals,
			);
			return readOne(resource, id, pool);
		}
		case "sales": {
			const fields = [];
			const vals = [];
			["receipt_no", "total", "date", "user_id"].forEach((k) => {
				if (k in obj) {
					fields.push(`${k} = ?`);
					vals.push(obj[k]);
				}
			});
			if (fields.length === 0) return readOne(resource, id, pool);
			vals.push(id);
			await pool.query(
				`UPDATE sales SET ${fields.join(", ")} WHERE id = ?`,
				vals,
			);
			return readOne(resource, id, pool);
		}
		case "sales_items": {
			const fields = [];
			const vals = [];
			["sale_id", "product_id", "quantity", "price", "total"].forEach((k) => {
				if (k in obj) {
					fields.push(`${k} = ?`);
					vals.push(obj[k]);
				}
			});
			if (fields.length === 0) return readOne(resource, id, pool);
			vals.push(id);
			await pool.query(
				`UPDATE sales_items SET ${fields.join(", ")} WHERE id = ?`,
				vals,
			);
			return readOne(resource, id, pool);
		}
		default: {
			const keys = Object.keys(obj);
			if (keys.length === 0) return readOne(resource, id, pool);
			const fields = keys.map((k) => `${k} = ?`).join(", ");
			const vals = keys.map((k) => obj[k]);
			vals.push(id);
			await pool.query(`UPDATE \`${table}\` SET ${fields} WHERE id = ?`, vals);
			return readOne(resource, id, pool);
		}
	}
}

async function remove(resource, id, pool = getPool()) {
	if (!pool) throw new Error("DB not initialized");
	const table = tableFor(resource);
	if (!table) throw new Error("Unknown resource");
	const row = await readOne(resource, id, pool);
	if (!row) return null;

	if (resource === "products") {
		const [rows] = await pool.query(
			`SELECT COUNT(*) AS cnt FROM sales_items WHERE product_id = ?`,
			[id],
		);
		if (rows && rows[0] && rows[0].cnt > 0) {
			throw new Error("Cannot delete product with existing sales records");
		}
	}

	if (resource === "suppliers") {
		const [rows] = await pool.query(
			`SELECT COUNT(*) AS cnt FROM purchases WHERE supplier_id = ?`,
			[id],
		);
		if (rows && rows[0] && rows[0].cnt > 0) {
			throw new Error("Cannot delete supplier with existing purchase history");
		}
	}
	await pool.query(`DELETE FROM \`${table}\` WHERE id = ?`, [id]);
	return row;
}

module.exports = {
	init,
	isEnabled,
	getPool,
	readAll,
	readOne,
	insert,
	update,
	remove,
};
