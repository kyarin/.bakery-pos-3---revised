const crypto = require("node:crypto");
const { promisify } = require("node:util");
const bcrypt = require("bcryptjs");
const db = require("./db");
const audit = require("./audit");
const changes = require("./changes");

const derive = promisify(crypto.pbkdf2);
const roles = ["admin", "manager", "worker"];
const idleMs = 60 * 60 * 1000;
const fields = "id, username, fullName, role, email, locked";
const wrap = fn => (req, res, next) => fn(req, res, next).catch(next);
const reject = (res, status, error) => res.status(status).json({ error });
const validPassword = value => typeof value === "string" && value.length >= 8 && value.length <= 256 && value.trim();

async function init() {
	const pool = db.getPool();
	const [columns] = await pool.query("SHOW COLUMNS FROM users");
	const additions = {
		locked: "TINYINT(1) NOT NULL DEFAULT 0",
		session_version: "INT NOT NULL DEFAULT 0",
		failed_attempts: "INT NOT NULL DEFAULT 0",
		blocked_until: "DATETIME NULL",
	};
	for (const [column, type] of Object.entries(additions)) {
		if (!columns.some(c => c.Field === column)) await pool.query(`ALTER TABLE users ADD COLUMN ${column} ${type}`);
	}
}

async function hashPassword(password) {
	const salt = crypto.randomBytes(16).toString("hex");
	const key = await derive(password, salt, 600000, 32, "sha256");
	return "pbkdf2$600000$" + salt + "$" + key.toString("hex");
}

async function matches(hash, password) {
	if (typeof password !== "string" || !password || password.length > 256) return false;
	if (hash.startsWith("$2")) return bcrypt.compare(password, hash);
	const [kind, rounds, salt, hex] = hash.split("$");
	if (kind !== "pbkdf2" || !salt || !/^[0-9a-f]{64}$/i.test(hex || "") ||
		!Number.isInteger(+rounds) || +rounds < 1 || +rounds > 2000000) return false;
	const key = await derive(password, salt, +rounds, 32, "sha256");
	return crypto.timingSafeEqual(key, Buffer.from(hex, "hex"));
}

// Serialize attempts for an account so simultaneous failures share the same limit.
async function verify(res, username, password, session) {
	const conn = await db.getPool().getConnection();
	try {
		await conn.beginTransaction();
		const [[user]] = await conn.query(`SELECT *, blocked_until > UTC_TIMESTAMP() AS paused
			FROM users WHERE username = ? FOR UPDATE`, [username]);
		let error;
		if (!user || user.locked || !roles.includes(user.role) ||
			(session && (session.user.id !== user.id || session.version !== user.session_version))) {
			error = [401, "Invalid credentials."];
		} else if (user.paused) {
			error = [429, "Too many failed attempts. Try again in 15 minutes."];
		} else if (!(await matches(user.password, password))) {
			const attempts = user.blocked_until ? 1 : user.failed_attempts + 1;
			await conn.query(`UPDATE users SET failed_attempts = ?,
				blocked_until = IF(? >= 5, UTC_TIMESTAMP() + INTERVAL 15 MINUTE, NULL) WHERE id = ?`,
				[attempts, attempts, user.id]);
			error = attempts >= 5 ? [429, "Too many failed attempts. Try again in 15 minutes."]
				: [session ? 403 : 401, session ? "Incorrect password." : "Invalid credentials."];
		} else if (user.failed_attempts) {
			await conn.query("UPDATE users SET failed_attempts = 0, blocked_until = NULL WHERE id = ?", [user.id]);
		}
		await conn.commit();
		if (!error) return user;
		reject(res, ...error);
	} catch (err) {
		await conn.rollback();
		throw err;
	} finally {
		conn.release();
	}
}

function identity(user) {
	return { id: user.id, username: user.username, fullName: user.fullName || "" };
}

const login = wrap(async (req, res) => {
	const { username, password } = req.body || {};
	if (typeof username !== "string" || !username.trim() || typeof password !== "string" || !password) {
		return reject(res, 400, "Enter a username and password.");
	}
	const user = await verify(res, username.trim(), password);
	if (!user) return;
	const previous = req.sessionID;
	await promisify(req.session.regenerate.bind(req.session))();
	changes.endSession(previous);
	Object.assign(req.session, {
		user: identity(user), role: user.role, version: user.session_version, lastActivity: Date.now(),
	});
	res.json({ user: { ...identity(user), role: user.role } });
});

function destroy(req, res, next) {
	const id = req.sessionID;
	req.session.destroy(err => {
		if (err) return next(err);
		changes.endSession(id);
		res.clearCookie("connect.sid");
		res.json({ ok: true });
	});
}

const check = wrap(async (req, res, next) => {
	const session = req.session;
	const api = req.baseUrl.toLowerCase() === "/api";
	res.set("Cache-Control", "no-store");
	if (session?.user && Date.now() - session.lastActivity < idleMs) {
		const [[user]] = await db.getPool().query(`SELECT ${fields}, session_version FROM users WHERE id = ?`, [session.user.id]);
		if (user && !user.locked && user.role === session.role && user.session_version === session.version) {
			req.actor = user;
			session.user = identity(user);
			if (!api && req.path.endsWith(".html")) session.lastActivity = Date.now();
			return next();
		}
	}
	if (session?.user) {
		changes.endSession(req.sessionID);
		await promisify(session.destroy.bind(session))();
		res.clearCookie("connect.sid");
	}
	if (!api) return res.redirect("/login.html");
	reject(res, 401, "Please sign in again.");
});

function staff(req, res, next) {
	if (req.session.role !== "worker") return next();
	return reject(res, 403, "Manager or administrator access required.");
}

function confirmed(scope) {
	return (req, res, next) => {
		const proof = req.session.confirmation;
		if (proof?.scope === scope && Date.now() - proof.time < 300000) return next();
		return reject(res, 403, "Confirm your password again to save this change.");
	};
}

function resource(name) {
	return (req, res, next) => {
		const role = req.session.role;
		const read = ["GET", "HEAD"].includes(req.method);
		if (name === "purchases" && role === "worker") return reject(res, 403, "Access denied.");
		if (role === "worker" && read) {
			if (["sales", "sales_items"].includes(name)) {
				if (req.path !== "/") return reject(res, 403, "Access denied.");
				const sql = name === "sales" ? "SELECT * FROM sales WHERE user_id = ?"
					: "SELECT i.* FROM sales_items i JOIN sales s ON i.sale_id=s.id WHERE s.user_id = ?";
				return db.getPool().query(sql, [req.actor.id]).then(([rows]) => res.json(rows)).catch(next);
			}
			if (name === "suppliers") {
				const match = req.path.match(/^\/(\d+)$/);
				if (!match && req.path !== "/") return reject(res, 403, "Access denied.");
				const sql = "SELECT id, name FROM suppliers" + (match ? " WHERE id = ?" : "");
				return db.getPool().query(sql, match ? [match[1]] : []).then(([rows]) =>
					res.json(match ? rows[0] || null : rows)).catch(next);
			}
		}
		if (read || name === "sales" || name === "sales_items") return next();
		if (role === "worker") {
			if (name === "inventory" && req.method === "PUT" && /^\/\d+$/.test(req.path) &&
				Object.hasOwn(req.body || {}, "stock_in") &&
				Object.keys(req.body).every(k => ["stock_in", "expiry_date", "location_id"].includes(k))) return next();
			return reject(res, 403, "Access denied.");
		}
		if (name === "purchases" && role !== "admin") return reject(res, 403, "Access denied.");
		if (["products", "categories", "suppliers"].includes(name)) {
			return confirmed(name === "suppliers" ? name : "products")(req, res, next);
		}
		next();
	};
}

async function writeUser(req, res, operation, input) {
	if (!input || typeof input !== "object" || Array.isArray(input)) return reject(res, 400, "Invalid account data.");
	if (operation !== "created" && !/^[1-9]\d*$/.test(req.params.id)) return reject(res, 400, "Invalid user.");
	const id = Number(req.params.id);
	if (id === req.actor.id && (operation === "deleted" || input.locked || (input.role && input.role !== req.actor.role))) {
		return reject(res, 400, "You cannot disable, delete, or change the role of your own account.");
	}
	const data = {};
	for (const [key, limit] of [["username", 100], ["fullName", 255], ["email", 255]]) {
		if (!Object.hasOwn(input, key)) continue;
		if (typeof input[key] !== "string" || input[key].length > limit) return reject(res, 400, "Invalid " + key);
		data[key] = input[key].trim();
	}
	if ((operation === "created" || "username" in data) && !data.username) return reject(res, 400, "Username required.");
	if ("role" in input) {
		if (!roles.includes(input.role)) return reject(res, 400, "Invalid role.");
		data.role = input.role;
	}
	if ("locked" in input) {
		if (![0, 1, false, true].includes(input.locked)) return reject(res, 400, "Invalid status.");
		data.locked = Number(input.locked);
	}
	if (operation === "created" || "password" in input) {
		if (!validPassword(input.password)) return reject(res, 400, "Use a password of 8 to 256 characters.");
		data.password = await hashPassword(input.password);
	}
	try {
		const row = await audit.change(req, "users", operation, data);
		if (!row) return reject(res, 404, "User not found.");
		if (operation === "deleted") return res.json({ removed: identity(row) });
		res.status(operation === "created" ? 201 : 200).json({ ...identity(row), role: row.role, locked: row.locked });
	} catch (err) {
		if (err.code === "ER_DUP_ENTRY") return reject(res, 409, "Username already exists.");
		throw err;
	}
}

function routes(app) {
	app.post("/api/auth/activity", (req, res) => {
		req.session.lastActivity = Date.now();
		res.sendStatus(204);
	});
	app.get("/api/auth/me", (req, res) => res.json({ user: identity(req.actor), role: req.actor.role }));
	app.post("/api/auth/confirm", staff, wrap(async (req, res) => {
		const { scope, password } = req.body || {};
		if (!["products", "suppliers", "users"].includes(scope) || (scope === "users" && req.actor.role !== "admin")) {
			return reject(res, 403, "Access denied.");
		}
		if (!await verify(res, req.actor.username, password, req.session)) return;
		req.session.confirmation = { scope, time: Date.now() };
		res.json({ ok: true });
	}));
	app.put("/api/auth/profile", changes.watch("users"), wrap(async (req, res) => {
		const { fullName, currentPassword, password } = req.body || {};
		if (typeof fullName !== "string" || !fullName.trim()) return reject(res, 400, "Enter your name.");
		if (!await verify(res, req.actor.username, currentPassword, req.session)) return;
		req.params.id = req.actor.id;
		await writeUser(req, res, "updated", password ? { fullName, password } : { fullName });
	}));
	app.get("/api/cashiers", staff, wrap(async (req, res) => {
		const [rows] = await db.getPool().query("SELECT id, username, fullName FROM users");
		res.json(rows);
	}));
	app.use(["/api/users", "/api/auth/register"], (req, res, next) => {
		if (req.actor.role !== "admin") return reject(res, 403, "Administrator access required.");
		if (["GET", "HEAD"].includes(req.method)) return next();
		return confirmed("users")(req, res, next);
	}, changes.watch("users"));
	app.get("/api/users", wrap(async (req, res) => {
		const [rows] = await db.getPool().query("SELECT " + fields + " FROM users");
		res.json(rows);
	}));
	app.get("/api/users/:id", wrap(async (req, res) => {
		const [[row]] = await db.getPool().query("SELECT " + fields + " FROM users WHERE id = ?", [req.params.id]);
		if (!row) return reject(res, 404, "User not found.");
		res.json(row);
	}));
	app.post(["/api/users", "/api/auth/register"], wrap((req, res) => writeUser(req, res, "created", req.body || {})));
	app.put("/api/users/:id", wrap((req, res) => writeUser(req, res, "updated", req.body || {})));
	app.delete("/api/users/:id", wrap((req, res) => writeUser(req, res, "deleted", {})));
}

module.exports = { init, hashPassword, login, destroy, check, routes, resource, staff };

