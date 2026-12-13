const stock = require("./stock");
const express = require("express");
const path = require("path");
const fs = require("fs");
const { Parser: Json2csvParser } = require("json2csv");
const csvParser = require("csv-parser");
const xml2js = require("xml2js");
const multer = require("multer");
const session = require("express-session");
const auth = require("./auth");
const db = require("./db");
const audit = require("./audit");
const transactions = require("./transactions");
const checkout = require("./checkout");

function handleAsync(handler) {
	return (req, res, next) => handler(req, res, next).catch(next);
}
require("dotenv").config();

const app = express();
const changes = require("./changes");
const crypto = require("crypto");
const upload = multer({ storage: multer.memoryStorage() });
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(
	session({
		secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex"),
		resave: false,
		saveUninitialized: false,
		cookie: { maxAge: 1000 * 60 * 60, httpOnly: true, sameSite: "lax", secure: "auto" },
	}),
);

app.use("/api", (req, res, next) => {
	res.set("Cache-Control", "no-store");
	if (req.get("Sec-Fetch-Site") === "cross-site" && !["GET", "HEAD"].includes(req.method)) {
		return res.status(403).json({ error: "Cross-site requests are not allowed." });
	}
	next();
});
app.post("/api/auth/login", auth.login);
app.post("/api/auth/logout", auth.destroy);
app.get("/api/health", (req, res) => res.json({ status: "ok", db: db.isEnabled() }));
app.use("/api", auth.check);
auth.routes(app);

const clientDir = path.join(__dirname, "..", "frontend", "dist");
const clientIndex = path.join(clientDir, "index.html");
const reactEnabled = process.env.LEGACY_UI !== "1" && fs.existsSync(clientIndex);
const serveClient = (req, res) => res.sendFile(clientIndex);
if (reactEnabled) {
	app.use("/client", express.static(clientDir));
	app.get(["/", "/welcomepage.html", "/login.html"], serveClient);
}

app.get("/", (req, res) => {
	return res.sendFile(path.join(__dirname, "..", "legacy", "welcome", "welcomepage.html"));
});
app.use("/assets", express.static(path.join(__dirname, "..", "frontend", "assets")));
app.use("/", express.static(path.join(__dirname, "..", "legacy", "welcome")));
for (const role of ["admin", "manager", "worker"]) {
	app.use("/" + role, auth.check, (req, res, next) => {
		if (req.actor.role === role) {
			if (reactEnabled && req.path.endsWith(".html")) return serveClient(req, res);
			return next();
		}
		res.redirect("/" + req.actor.role + "/dashboard.html");
	}, express.static(path.join(__dirname, "..", "legacy", role), { cacheControl: false }));
}
app.get("/api/audit-log", handleAsync(audit.list));

const DATA_DIR = path.join(__dirname, "data");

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
	app.use(base, auth.resource(resourceName), changes.watch(resourceName));

	app.get(base, handleAsync(async (req, res) => {
		if (db && db.isEnabled()) {
			if (["sales", "sales_items"].includes(resourceName)) return res.json(await transactions.netSales(resourceName, req.actor));
			return res.json(await db.readAll(resourceName));
		}
		return res.json(readAll());
	}));

	app.get(`${base}/:id(\\d+)`, handleAsync(async (req, res) => {
		const item = await db.readOne(resourceName, req.params.id);
		if (!item) return res.status(404).json({ error: "Not found" });
		return res.json(item);
	}));

	// Sales and line items can only be written together through checkout.
	if (resourceName === "sales") app.post(base, handleAsync(checkout.complete));
	if (resourceName === "sales" || resourceName === "sales_items") {
		app.use(base, (req, res, next) => {
			if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
			res.status(405).json({ error: "Use POS checkout to record a sale." });
		});
	}

	app.post(base, handleAsync(async (req, res) => {
		if (db && db.isEnabled()) {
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

	await auth.init();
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
								obj.password = await auth.hashPassword(pw);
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
							const hashed = await auth.hashPassword(pw);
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

	await audit.init();
	await stock.init();
	stock.routes(app, handleAsync);
	await checkout.init();
	await transactions.init();
	transactions.routes(app, handleAsync);
	app.get("/api/pos-catalog", handleAsync(checkout.catalog));
	app.get("/api/changes", changes.subscribe);
	setupResource("products");
	setupResource("suppliers");
	setupResource("sales");
	setupResource("sales_items");
	setupResource("categories");
	setupResource("purchases");
	setupResource("inventory");
	setupResource("locations");

	app.get("/api/sales/summary", auth.staff, async (req, res) => {
		try {
			const sales = await transactions.netSales("sales", req.actor);
			const items = await transactions.netSales("sales_items", req.actor);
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

	if (process.env.ADMIN_PASSWORD) {
		const [[admin]] = await db.getPool().query("SELECT id FROM users WHERE role='admin' LIMIT 1");
		if (!admin) await db.insert("users", {
			username: "admin", role: "admin", fullName: "Administrator",
			password: await auth.hashPassword(process.env.ADMIN_PASSWORD),
		});
	}

	app.use((error, req, res, next) => {
		if (res.headersSent) return next(error);
		if (error instanceof RangeError && req.body?.stock_in !== undefined) {
			return res.status(400).json({ error: error.message });
		}
		console.error("Request failed", req.method, req.path, error.code || error.name);
		res.status(500).json({ error: "Request failed. Check the server log." });
	});

	const server = app.listen(PORT, () =>
		console.log(`Server running on http://localhost:${server.address().port}`),
	);
}

start().catch((err) => {
	console.error("Failed to start server", err);
	process.exit(1);
});
