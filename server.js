const express = require("express");
const path = require("path");
const fs = require("fs");
const { Parser: Json2csvParser } = require("json2csv");
const csvParser = require("csv-parser");
const xml2js = require("xml2js");
const multer = require("multer");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const db = require("./db");
const audit = require("./audit");

function handleAsync(handler) {
	return (req, res, next) => handler(req, res, next).catch(next);
}
require("dotenv").config();

const app = express();
const changes = require("./changes");
const crypto = require("crypto");
function hashPasswordPBKDF2(plain) {
	const salt = crypto.randomBytes(12).toString("hex");
	const iter = 100000;
	const key = crypto
		.pbkdf2Sync(String(plain), salt, iter, 32, "sha256")
		.toString("hex");
	return `pbkdf2$${iter}$${salt}$${key}`;
}
const upload = multer({ storage: multer.memoryStorage() });
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(
	session({
		secret: process.env.SESSION_SECRET || "dev-secret",
		resave: false,
		saveUninitialized: false,
		cookie: { maxAge: 1000 * 60 * 60 },
	}),
);

async function findUserByUsername(username) {
	if (db && db.isEnabled()) {
		const users = await db.readAll("users");
		return users.find((u) => String(u.username) === String(username));
	}
	const usersFile = path.join(DATA_DIR, "users.json");
	if (!fs.existsSync(usersFile)) return null;
	try {
		const raw = fs.readFileSync(usersFile, "utf8");
		const arr = JSON.parse(raw || "[]");
		return arr.find((u) => String(u.username) === String(username));
	} catch (err) {
		return null;
	}
}
function requireAdmin(req, res, next) {
	if (req.session && req.session.role === "admin") return next();

	if (req.path && req.path.startsWith("/api"))
		return res.status(401).json({ error: "Unauthorized" });

	return res.redirect("/");
}
function requireWorker(req, res, next) {
	if (req.session && req.session.role === "worker") return next();

	if (req.path && req.path.startsWith("/api"))
		return res.status(401).json({ error: "Unauthorized" });

	return res.redirect("/");
}

function requireManager(req, res, next) {
	if (
		req.session &&
		(req.session.role === "manager" || req.session.role === "admin")
	)
		return next();

	if (req.path && req.path.startsWith("/api"))
		return res.status(401).json({ error: "Unauthorized" });

	return res.redirect("/");
}

app.get("/", (req, res) => {
	return res.sendFile(path.join(__dirname, "welcome", "welcomepage.html"));
});
app.use("/", express.static(path.join(__dirname, "welcome")));
app.use("/admin", requireAdmin, express.static(path.join(__dirname, "admin")));
app.get("/api/audit-log", handleAsync(audit.list));
app.use(
	"/worker",
	requireWorker,
	express.static(path.join(__dirname, "worker")),
);
app.use(
	"/manager",
	requireManager,
	express.static(path.join(__dirname, "manager")),
);

const DATA_DIR = path.join(__dirname, "data");

async function decrementInventoryAcrossLocations(product_id, qty) {
	if (!qty || qty <= 0) return;
	if (db && db.isEnabled()) {
		const inv = await db.readAll("inventory");
		const rows = inv
			.filter((r) => String(r.product_id) === String(product_id))
			.sort((a, b) => Number(b.quantity || 0) - Number(a.quantity || 0));
		let remaining = Number(qty || 0);
		for (const row of rows) {
			if (remaining <= 0) break;
			const take = Math.min(remaining, Number(row.quantity || 0));
			const newQty = Math.max(0, Number(row.quantity || 0) - take);

			await db.update(
				"inventory",
				row.id,
				Object.assign({}, row, { quantity: newQty }),
			);
			remaining -= take;
		}
		return;
	}

	const file = path.join(DATA_DIR, "inventory.json");
	if (!fs.existsSync(file)) return;
	try {
		const raw = fs.readFileSync(file, "utf8") || "[]";
		const arr = JSON.parse(raw);
		const rows = arr
			.filter((r) => String(r.product_id) === String(product_id))
			.sort((a, b) => b.quantity - a.quantity);
		let remaining = Number(qty || 0);
		for (const row of rows) {
			if (remaining <= 0) break;
			const take = Math.min(remaining, Number(row.quantity || 0));
			row.quantity = Math.max(0, Number(row.quantity || 0) - take);
			remaining -= take;
		}
		fs.writeFileSync(file, JSON.stringify(arr, null, 2), "utf8");
	} catch (e) {
		console.warn("decrementInventoryAcrossLocations failed", e);
	}
}

function ensureResourceFile(filePath) {
	if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR);
	if (!fs.existsSync(filePath)) fs.writeFileSync(filePath, "[]", "utf8");
}

function setupResource(resourceName) {
	const filePath = path.join(DATA_DIR, `${resourceName}.json`);
	ensureResourceFile(filePath);

	function readAll() {
		const raw = fs.readFileSync(filePath, "utf8") || "[]";
		try {
			return JSON.parse(raw);
		} catch (e) {
			return [];
		}
	}

	function writeAll(items) {
		fs.writeFileSync(filePath, JSON.stringify(items, null, 2), "utf8");
	}

	const base = `/api/${resourceName}`;
	app.use(base, changes.watch(resourceName));

	app.get(base, handleAsync(async (req, res) => {
		if (db && db.isEnabled()) {
			return res.json(await db.readAll(resourceName));
		}
		return res.json(readAll());
	}));

	app.get(`${base}/:id`, async (req, res) => {
		if (db && db.isEnabled()) {
			const item = await db.readOne(resourceName, req.params.id);
			if (!item) return res.status(404).json({ error: "Not found" });
			return res.json(item);
		}
		const items = readAll();
		const item = items.find((i) => String(i.id) === String(req.params.id));
		if (!item) return res.status(404).json({ error: "Not found" });
		res.json(item);
	});

	app.post(base, handleAsync(async (req, res) => {
		if (resourceName === "sales") {
			if (!req.session || !req.session.user)
				return res.status(401).json({ error: "Unauthorized" });
		} else if (resourceName === "users") {
			if (
				!req.session ||
				!(req.session.role === "admin" || req.session.role === "manager")
			)
				return res.status(401).json({ error: "Unauthorized" });
		} else {
			if (!req.session || req.session.role !== "admin")
				return res.status(401).json({ error: "Unauthorized" });
		}
		if (db && db.isEnabled()) {
			if (resourceName === "sales") {
				const payload = req.body || {};
				const items = Array.isArray(payload.items)
					? payload.items
					: payload.item
						? [payload.item]
						: null;

				const dateVal = payload.date || new Date().toISOString();
				const userId = req.session.user.id;
				const receipt =
					payload.receipt_no ||
					`R-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

				const totalAmount =
					typeof payload.total !== "undefined"
						? payload.total
						: items && items.length
							? items.reduce(
									(s, it) =>
										s + Number(it.price || 0) * Number(it.quantity || 1),
									0,
								)
							: Number(payload.total || 0);
				const saleObj = {
					receipt_no: receipt,
					total: totalAmount,
					date: dateVal,
					user_id: userId,
				};

				if (items && items.length) {
					const invAll = await db.readAll("inventory");
					const availMap = {};
					invAll.forEach((r) => {
						const pid = String(r.product_id || "");
						availMap[pid] = (availMap[pid] || 0) + Number(r.quantity || 0);
					});
					for (const it of items) {
						const pid = String(it.product_id);
						const requested = Number(it.quantity || it.qty || 1);
						const available = Number(availMap[pid] || 0);
						if (requested > available) {
							return res.status(409).json({
								error: "Insufficient stock",
								product_id: pid,
								requested,
								available,
							});
						}
					}
				}

				const createdSale = await db.insert("sales", saleObj);

				if (items && items.length) {
					const createdItems = [];
					for (const it of items) {
						try {
							const si = {
								sale_id: createdSale.id,
								product_id: it.product_id,
								quantity: it.quantity || it.qty || 1,
								price: it.price || 0,
								total:
									it.total ||
									Number(it.price || 0) * Number(it.quantity || it.qty || 1),
							};
							const createdSi = await db.insert("sales_items", si);
							createdItems.push(createdSi);

							try {
								await decrementInventoryAcrossLocations(
									it.product_id,
									Number(it.quantity || it.qty || 1),
								);
							} catch (e) {
								console.warn("decrement inventory failed", e);
							}
						} catch (e) {
							console.warn("create sales_item failed", e);
						}
					}
					return res
						.status(201)
						.json({ sale: createdSale, items: createdItems });
				}

				if (payload.product_id && payload.quantity) {
					try {
						const si = {
							sale_id: createdSale.id,
							product_id: payload.product_id,
							quantity: payload.quantity,
							price: payload.price || 0,
							total:
								payload.total ||
								Number(payload.price || 0) * Number(payload.quantity || 0),
						};
						const createdSi = await db.insert("sales_items", si);
						try {
							await decrementInventoryAcrossLocations(
								payload.product_id,
								Number(payload.quantity || 0),
							);
						} catch (e) {
							console.warn("decrement inventory failed", e);
						}
						return res
							.status(201)
							.json({ sale: createdSale, items: [createdSi] });
					} catch (e) {
						console.warn("create single sales_item failed", e);
					}
				}
				return res.status(201).json(createdSale);
			}
			const created = await audit.change(req, resourceName, "created", req.body);
			return res.status(201).json(created);
		}
		const items = readAll();
		const nextId = items.reduce((m, x) => Math.max(m, x.id || 0), 0) + 1;
		const obj = Object.assign({ id: nextId }, req.body);
		items.push(obj);
		writeAll(items);
		res.status(201).json(obj);
	}));

	app.put(`${base}/:id`, handleAsync(async (req, res) => {
		if (!req.session || req.session.role !== "admin")
			return res.status(401).json({ error: "Unauthorized" });
		if (db && db.isEnabled()) {
			const updated = await audit.change(req, resourceName, "updated", req.body);
			if (!updated) return res.status(404).json({ error: "Not found" });
			return res.json(updated);
		}
		const items = readAll();
		const idx = items.findIndex((i) => String(i.id) === String(req.params.id));
		if (idx === -1) return res.status(404).json({ error: "Not found" });
		items[idx] = Object.assign({}, items[idx], req.body, { id: items[idx].id });
		writeAll(items);
		res.json(items[idx]);
	}));

	app.delete(`${base}/:id`, async (req, res) => {
		if (!req.session || req.session.role !== "admin")
			return res.status(401).json({ error: "Unauthorized" });
		if (db && db.isEnabled()) {
			try {
				const removed = await audit.change(req, resourceName, "deleted");
				if (!removed) return res.status(404).json({ error: "Not found" });
				return res.json({ removed });
			} catch (err) {
				const msg = err && err.message ? err.message : "Delete failed";
				if (msg && msg.toLowerCase().includes("cannot delete")) {
					return res.status(409).json({ error: msg });
				}

				return res.status(400).json({ error: msg });
			}
		}
		try {
			const items = readAll();
			const idx = items.findIndex(
				(i) => String(i.id) === String(req.params.id),
			);
			if (idx === -1) return res.status(404).json({ error: "Not found" });
			const removed = items.splice(idx, 1)[0];
			writeAll(items);
			return res.json({ removed });
		} catch (err) {
			return res
				.status(500)
				.json({ error: "Delete failed", details: String(err) });
		}
	});

	app.get(`${base}/export`, (req, res) => {
		const format = (req.query.format || "json").toLowerCase();
		const items = readAll();
		if (format === "json") {
			res.setHeader(
				"Content-disposition",
				`attachment; filename=${resourceName}.json`,
			);
			res.setHeader("Content-Type", "application/json");
			return res.send(JSON.stringify(items, null, 2));
		}
		if (format === "csv") {
			try {
				const fields = Object.keys(
					items.reduce((acc, cur) => Object.assign(acc, cur), {}),
				);
				const json2csv = new Json2csvParser({ fields });
				const csv = json2csv.parse(items);
				res.setHeader(
					"Content-disposition",
					`attachment; filename=${resourceName}.csv`,
				);
				res.setHeader("Content-Type", "text/csv");
				return res.send(csv);
			} catch (err) {
				return res
					.status(500)
					.json({ error: "CSV export failed", details: String(err) });
			}
		}
		if (format === "xml") {
			const builder = new xml2js.Builder({
				rootName: resourceName,
				xmldec: { version: "1.0", encoding: "UTF-8" },
			});
			const xml = builder.buildObject({ item: items });
			res.setHeader(
				"Content-disposition",
				`attachment; filename=${resourceName}.xml`,
			);
			res.setHeader("Content-Type", "application/xml");
			return res.send(xml);
		}
		res.status(400).json({ error: "Unsupported format" });
	});

	app.post(`${base}/import`, upload.single("file"), async (req, res) => {
		function imported(count) {
			const label = audit.resources[resourceName];
			if (!label || !count) return res.json({ imported: count });
			return audit.record(req, label + " import", count + " rows imported to " + resourceName + ".json")
				.then(() => res.json({ imported: count }))
				.catch(() => res.status(500).json({ error: "Import saved but audit failed" }));
		}
		if (!req.session || req.session.role !== "admin")
			return res.status(401).json({ error: "Unauthorized" });
		const format = (
			req.query.format ||
			req.body.format ||
			"json"
		).toLowerCase();
		let content = null;

		if (req.file && req.file.buffer) content = req.file.buffer.toString("utf8");
		else if (req.body && req.body.data) content = req.body.data;
		else if (req.body && Object.keys(req.body).length && format === "json") {
			try {
				const parsed = req.body;
				const items = Array.isArray(parsed) ? parsed : [parsed];
				const existing = readAll();
				const startingId =
					existing.reduce((m, x) => Math.max(m, x.id || 0), 0) + 1;
				const newItems = items.map((it, i) =>
					Object.assign({ id: startingId + i }, it),
				);
				writeAll(existing.concat(newItems));
				return imported(newItems.length);
			} catch (err) {
				return res.status(400).json({ error: "Invalid JSON body" });
			}
		}

		if (!content) return res.status(400).json({ error: "No content provided" });

		try {
			if (format === "json") {
				const parsed = JSON.parse(content);
				const items = Array.isArray(parsed) ? parsed : [parsed];
				const existing = readAll();
				const startingId =
					existing.reduce((m, x) => Math.max(m, x.id || 0), 0) + 1;
				const newItems = items.map((it, i) =>
					Object.assign({ id: startingId + i }, it),
				);
				writeAll(existing.concat(newItems));
				return imported(newItems.length);
			}
			if (format === "csv") {
				const results = [];
				const stream = require("stream");
				const s = new stream.Readable();
				s.push(content);
				s.push(null);
				s.pipe(csvParser())
					.on("data", (data) => results.push(data))
					.on("end", () => {
						const existing = readAll();
						const startingId =
							existing.reduce((m, x) => Math.max(m, x.id || 0), 0) + 1;
						const newItems = results.map((it, i) =>
							Object.assign({ id: startingId + i }, it),
						);
						writeAll(existing.concat(newItems));
						return imported(newItems.length);
					})
					.on("error", (err) =>
						res
							.status(500)
							.json({ error: "CSV parse failed", details: String(err) }),
					);
				return;
			}
			if (format === "xml") {
				const parser = new xml2js.Parser({
					explicitArray: false,
					explicitRoot: false,
				});
				parser.parseString(content, (err, result) => {
					if (err)
						return res
							.status(500)
							.json({ error: "XML parse failed", details: String(err) });
					let items = [];
					if (result && result[resourceName] && result[resourceName].item)
						items = result[resourceName].item;
					else if (result && result.item) items = result.item;
					else items = result;
					if (!Array.isArray(items)) items = [items];
					const existing = readAll();
					const startingId =
						existing.reduce((m, x) => Math.max(m, x.id || 0), 0) + 1;
					const newItems = items.map((it, i) =>
						Object.assign({ id: startingId + i }, it),
					);
					writeAll(existing.concat(newItems));
					return imported(newItems.length);
				});
				return;
			}
			return res.status(400).json({ error: "Unsupported format" });
		} catch (err) {
			return res
				.status(500)
				.json({ error: "Import failed", details: String(err) });
		}
	});
}

async function start() {
	try {
		await db.init();
	} catch (err) {
		console.error("DB init failed:", err);
	}

	if (!db.isEnabled()) {
		console.error(
			"MySQL adapter is not enabled. Please enable MySQL (set USE_MYSQL=1 and provide DB credentials) to use database-backed storage.",
		);
		process.exit(1);
	}

	try {
		const resources = [
			"suppliers",
			"categories",
			"users",
			"products",
			"purchases",
			"inventory",
			"sales",
			"sales_items",
		];
		for (const r of resources) {
			const existing = await db.readAll(r);
			if (Array.isArray(existing) && existing.length === 0) {
				const filePath = path.join(DATA_DIR, `${r}.json`);
				if (fs.existsSync(filePath)) {
					const raw = fs.readFileSync(filePath, "utf8") || "[]";
					let items = [];
					try {
						items = JSON.parse(raw);
					} catch (e) {
						items = [];
					}
					if (!Array.isArray(items)) items = [items];
					for (const it of items) {
						const obj = Object.assign({}, it);

						if (r === "users" && obj.password) {
							const pw = String(obj.password || "");
							if (!pw.startsWith("pbkdf2$") && !pw.startsWith("$2")) {
								obj.password = hashPasswordPBKDF2(pw);
							}
						}
						await db.insert(r, obj);
					}
					console.log(
						`Migrated ${items.length} items into '${r}' table from ${filePath}`,
					);
				}
			} else {
				if (r === "users" && Array.isArray(existing) && existing.length > 0) {
					for (const u of existing) {
						const pw = String(u.password || "");
						if (pw && !pw.startsWith("pbkdf2$") && !pw.startsWith("$2")) {
							const hashed = hashPasswordPBKDF2(pw);
							await db.update(
								"users",
								u.id,
								Object.assign({}, u, { password: hashed }),
							);
							console.log(`Re-hashed password for user id=${u.id}`);
						}
					}
				}
			}
		}
	} catch (err) {
		console.warn("Migration to DB failed:", err);
	}

	if (db && db.isEnabled()) {
		try {
			const pool = db.getPool();

			try {
				await pool.query(
					`ALTER TABLE users ADD COLUMN locked TINYINT(1) DEFAULT 0`,
				);
				console.log("Added users.locked column");
			} catch (e) {}
		} catch (e) {
			console.warn("Failed to ensure users lock/status columns", e);
		}
	}

	await audit.init();
	app.get("/api/changes", changes.subscribe);
	app.use("/api/auth/register", changes.watch("users"));
	setupResource("products");
	setupResource("suppliers");
	setupResource("users");
	setupResource("sales");
	setupResource("sales_items");
	setupResource("categories");
	setupResource("purchases");
	setupResource("inventory");
	setupResource("locations");

	app.get("/api/health", (req, res) =>
		res.json({ status: "ok", db: db.isEnabled() }),
	);

	app.get("/api/sales/summary", async (req, res) => {
		try {
			const sales =
				db && db.isEnabled()
					? await db.readAll("sales")
					: JSON.parse(
							fs.readFileSync(path.join(DATA_DIR, "sales.json"), "utf8") ||
								"[]",
						);
			const items = db && db.isEnabled() ? await db.readAll("sales_items") : [];
			const products = db && db.isEnabled() ? await db.readAll("products") : [];

			const totalSales = sales.reduce((s, x) => s + Number(x.total || 0), 0);
			const orders = sales.length;

			const qtyByProduct = {};
			(items || []).forEach((it) => {
				qtyByProduct[it.product_id] =
					(qtyByProduct[it.product_id] || 0) + Number(it.quantity || 0);
			});
			const top = Object.keys(qtyByProduct)
				.map((pid) => ({
					product_id: pid,
					qty: qtyByProduct[pid],
					name:
						(products.find((p) => String(p.id) === String(pid)) || {}).name ||
						String(pid),
				}))
				.sort((a, b) => b.qty - a.qty)
				.slice(0, 5);

			res.json({ totalSales, orders, topProducts: top });
		} catch (err) {
			res.status(500).json({ error: "Summary failed", details: String(err) });
		}
	});

	app.post("/api/auth/login", handleAsync(async (req, res) => {
		const { username, password } = req.body || {};
		if (!username || !password)
			return res.status(400).json({ error: "username and password required" });
		const user = await findUserByUsername(username);
		if (!user) return res.status(401).json({ error: "Invalid credentials" });
		const hashed = String(user.password || "");

		async function verifyPassword(storedHash, plain) {
			if (!storedHash) return false;
			if (String(storedHash).startsWith("pbkdf2$")) {
				try {
					const parts = String(storedHash).split("$");
					if (parts.length !== 4) return false;
					const iter = parseInt(parts[1], 10);
					const salt = parts[2];
					const key = parts[3];
					const derived = crypto
						.pbkdf2Sync(String(plain), salt, iter, 32, "sha256")
						.toString("hex");
					return derived === key;
				} catch (e) {
					return false;
				}
			}

			try {
				return await bcrypt.compare(String(plain), String(storedHash));
			} catch (e) {
				return false;
			}
		}

		const match = await verifyPassword(hashed, password);
		if (!match) return res.status(401).json({ error: "Invalid credentials" });

		let isLocked = false;
		if (typeof user.locked !== "undefined") {
			isLocked =
				user.locked === 1 || user.locked === "1" || user.locked === true;
		} else if (typeof user.active !== "undefined") {
			isLocked = user.active === 0 || user.active === "0";
		}
		if (isLocked) return res.status(403).json({ error: "Invalid credentials" });

		req.session.user = {
			id: user.id,
			username: user.username,
			fullName: user.fullName || user.name || "",
		};
		req.session.role = user.role || "worker";
		res.json({
			ok: true,
			user: {
				id: user.id,
				username: user.username,
				fullName: req.session.user.fullName,
				role: req.session.role,
			},
		});
	}));

	app.post("/api/auth/logout", handleAsync(async (req, res) => {
		req.session.destroy((err) => {
			if (err) return res.status(500).json({ error: "Logout failed" });
			res.json({ ok: true });
		});
	}));

	app.get("/api/auth/me", handleAsync(async (req, res) => {
		if (!req.session || !req.session.user)
			return res.status(401).json({ error: "Unauthorized" });
		const user = await db.readOne("users", req.session.user.id);
		if (!user) return res.status(401).json({ error: "Unauthorized" });
		return res.json({
			user: { id: user.id, username: user.username, fullName: user.fullName || user.name || "" },
			role: req.session.role,
		});
	}));

	app.post("/api/auth/register", handleAsync(async (req, res) => {
		if (
			!req.session ||
			(req.session.role !== "admin" && req.session.role !== "manager")
		)
			return res.status(401).json({ error: "Unauthorized" });
		const { username, password, fullName, role } = req.body || {};
		if (!username || !password)
			return res.status(400).json({ error: "username and password required" });

		let finalRole = "worker";
		if (
			role &&
			(req.session.role === "admin" || req.session.role === "manager")
		)
			finalRole = role;
		try {
			function hashPasswordPBKDF2(plain) {
				const salt = crypto.randomBytes(12).toString("hex");
				const iter = 100000;
				const key = crypto
					.pbkdf2Sync(String(plain), salt, iter, 32, "sha256")
					.toString("hex");
				return `pbkdf2$${iter}$${salt}$${key}`;
			}
			const hashed = hashPasswordPBKDF2(String(password));

			let locked = 0;
			if (typeof req.body.locked !== "undefined")
				locked = req.body.locked ? 1 : 0;
			else if (typeof req.body.active !== "undefined")
				locked = req.body.active === 0 || req.body.active === "0" ? 1 : 0;
			else if (typeof req.body.status !== "undefined")
				locked =
					String(req.body.status || "").toLowerCase() === "active" ? 0 : 1;
			const userObj = {
				username,
				password: hashed,
				fullName: fullName || "",
				role: finalRole,
				locked,
			};
			if (db && db.isEnabled()) {
				const created = await audit.change(req, "users", "created", userObj);
				return res.status(201).json(created);
			}

			const usersFile = path.join(DATA_DIR, "users.json");
			const arr = fs.existsSync(usersFile)
				? JSON.parse(fs.readFileSync(usersFile, "utf8") || "[]")
				: [];
			const nextId = arr.reduce((m, x) => Math.max(m, x.id || 0), 0) + 1;
			userObj.id = nextId;
			arr.push(userObj);
			fs.writeFileSync(usersFile, JSON.stringify(arr, null, 2), "utf8");
			return res.status(201).json(userObj);
		} catch (err) {
			return res
				.status(500)
				.json({ error: "Registration failed", details: String(err) });
		}
	}));

	try {
		const users =
			db && db.isEnabled()
				? await db.readAll("users")
				: JSON.parse(
						fs.readFileSync(path.join(DATA_DIR, "users.json"), "utf8") || "[]",
					);
		const hasAdmin =
			Array.isArray(users) && users.some((u) => u.role === "admin");
		if (!hasAdmin) {
			const adminPass = process.env.ADMIN_PASSWORD || "admin123";

			function hashPasswordPBKDF2(plain) {
				const salt = crypto.randomBytes(12).toString("hex");
				const iter = 100000;
				const key = crypto
					.pbkdf2Sync(String(plain), salt, iter, 32, "sha256")
					.toString("hex");
				return `pbkdf2$${iter}$${salt}$${key}`;
			}
			const hashed = hashPasswordPBKDF2(String(adminPass));
			const adminUser = {
				username: "admin",
				password: hashed,
				role: "admin",
				name: "Administrator",
				email: "admin@bakery.example",
				locked: 0,
			};
			if (db && db.isEnabled()) {
				await db.insert("users", adminUser);
				console.log("Created initial admin user in DB: username=admin");
			} else {
				const usersFile = path.join(DATA_DIR, "users.json");
				const arr = Array.isArray(users) ? users : [];
				const nextId = arr.reduce((m, x) => Math.max(m, x.id || 0), 0) + 1;
				adminUser.id = nextId;
				arr.push(adminUser);
				fs.writeFileSync(usersFile, JSON.stringify(arr, null, 2), "utf8");
				console.log("Created initial admin user file: username=admin");
			}
		}
	} catch (err) {
		console.warn("Failed to seed admin user:", err);
	}

	app.use((error, req, res, next) => {
		if (res.headersSent) return next(error);
		console.error("Request failed", req.method, req.path, error.code || error.name);
		res.status(500).json({ error: "Request failed. Check the server log." });
	});

	app.listen(PORT, () =>
		console.log(`Server running on http://localhost:${PORT}`),
	);
}

start().catch((err) => {
	console.error("Failed to start server", err);
	process.exit(1);
});
