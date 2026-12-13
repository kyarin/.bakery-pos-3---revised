const db = require("./db");
const fs = require("fs");
const crypto = require("crypto");

async function main() {
	try {
		await db.init();
		if (!db.isEnabled()) {
			console.log("Database not enabled. Set USE_MYSQL=1 and DB_* env vars.");
			return;
		}

		const pool = db.getPool();
		if (!pool) {
			console.log("DB pool not available; ensure USE_MYSQL=1");
			return;
		}

		await pool.query(`
      CREATE TABLE IF NOT EXISTS suppliers (
        id INT PRIMARY KEY AUTO_INCREMENT,
        name VARCHAR(255) NOT NULL,
        contact VARCHAR(255),
        phone VARCHAR(64),
        email VARCHAR(255),
        address VARCHAR(512),
        active TINYINT(1) DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_suppliers_name (name)
      );
    `);
		await pool.query(`
      CREATE TABLE IF NOT EXISTS categories (
        id INT PRIMARY KEY AUTO_INCREMENT,
        name VARCHAR(255) NOT NULL
      );
    `);
		await pool.query(`
			CREATE TABLE IF NOT EXISTS users (
				id INT PRIMARY KEY AUTO_INCREMENT,
				username VARCHAR(100) NOT NULL UNIQUE,
				password VARCHAR(255) NOT NULL,
				role VARCHAR(50) DEFAULT 'worker',
				fullName VARCHAR(255),
				email VARCHAR(255),
				locked TINYINT(1) DEFAULT 0,
				created_at DATETIME DEFAULT CURRENT_TIMESTAMP
			);
    `);
		await pool.query(`
      CREATE TABLE IF NOT EXISTS products (
        id INT PRIMARY KEY AUTO_INCREMENT,
        name VARCHAR(255) NOT NULL,
        sku VARCHAR(128) DEFAULT NULL,
        description TEXT,
        price DECIMAL(10,2) DEFAULT 0,
        supplier_id INT DEFAULT NULL,
        category_id INT DEFAULT NULL,
        status VARCHAR(32) DEFAULT 'Active',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX (category_id),
        INDEX (supplier_id),
        FOREIGN KEY (supplier_id) REFERENCES suppliers(id) ON DELETE SET NULL,
        FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
        UNIQUE KEY uq_products_name (name)
      );
    `);

		await pool.query(`
        CREATE TABLE IF NOT EXISTS product_locations (
          id INT PRIMARY KEY AUTO_INCREMENT,
          name VARCHAR(255) NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uq_product_locations_name (name)
        );
      `);

		await pool.query(`
        CREATE TABLE IF NOT EXISTS inventory (
          id INT PRIMARY KEY AUTO_INCREMENT,
          product_id INT DEFAULT NULL,
          location_id INT DEFAULT NULL,
          quantity INT DEFAULT 0,
          reorder_level INT DEFAULT 10,
          expiry_date DATE,
          INDEX (product_id),
          INDEX (location_id),
          FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL,
          FOREIGN KEY (location_id) REFERENCES product_locations(id) ON DELETE SET NULL
        );
      `);

		await pool.query(`
      CREATE TABLE IF NOT EXISTS purchases (
        id INT PRIMARY KEY AUTO_INCREMENT,
        product_id INT,
        supplier_id INT,
        quantity INT,
        price DECIMAL(10,2),
        date DATETIME DEFAULT CURRENT_TIMESTAMP
      );
    `);
		await pool.query(`
      CREATE TABLE IF NOT EXISTS sales (
        id INT PRIMARY KEY AUTO_INCREMENT,
        receipt_no VARCHAR(64) NOT NULL,
        total DECIMAL(12,2) DEFAULT 0,
        date DATETIME DEFAULT CURRENT_TIMESTAMP,
        user_id INT
      );
    `);
		await pool.query(`
      CREATE TABLE IF NOT EXISTS sales_items (
        id INT PRIMARY KEY AUTO_INCREMENT,
        sale_id INT NOT NULL,
        product_id INT NOT NULL,
        quantity INT DEFAULT 1,
        price DECIMAL(10,2) DEFAULT 0,
        total DECIMAL(12,2) DEFAULT 0,
        FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE
      );
    `);

		try {
			await pool.query(
				`ALTER TABLE suppliers ADD UNIQUE INDEX uq_suppliers_name (name)`,
			);
		} catch (e) {}
		try {
			await pool.query(
				`ALTER TABLE products ADD UNIQUE INDEX uq_products_name (name)`,
			);
		} catch (e) {}

		const dataDir = require("node:path").join(__dirname, "data");

		const loadJson = (name) => {
			const p = `${dataDir}/${name}`;
			if (!fs.existsSync(p)) return null;
			try {
				return JSON.parse(fs.readFileSync(p, "utf8"));
			} catch (e) {
				console.warn("Failed to parse", p, e.message);
				return null;
			}
		};

		const existing = {};
		async function cacheExisting(resource, keyField = "name") {
			try {
				const rows = await db.readAll(resource);
				existing[resource] = rows || [];
			} catch (e) {
				existing[resource] = [];
			}
		}

		await cacheExisting("suppliers");
		await cacheExisting("categories");
		await cacheExisting("users");
		await cacheExisting("products");
		await cacheExisting("locations");
		await cacheExisting("inventory");

		async function findOrCreateByName(resource, obj, nameField = "name") {
			const name = (obj[nameField] || "").toString();
			const rows = existing[resource] || [];
			const found = rows.find(
				(r) =>
					r[nameField] &&
					String(r[nameField]).toLowerCase() === name.toLowerCase(),
			);
			if (found) return found.id;
			try {
				const inserted = await db.insert(resource, obj);

				existing[resource] = existing[resource] || [];
				existing[resource].push(inserted);
				return inserted.id;
			} catch (err) {
				await cacheExisting(resource);
				const rows2 = existing[resource] || [];
				const found2 = rows2.find(
					(r) =>
						r[nameField] &&
						String(r[nameField]).toLowerCase() === name.toLowerCase(),
				);
				if (found2) return found2.id;
				throw err;
			}
		}

		const suppliersData = loadJson("suppliers.json");
		const supplierMap = {};
		if (suppliersData && Array.isArray(suppliersData)) {
			for (const s of suppliersData) {
				try {
					const nameVal = s.name || s.title || s;
					const existingSup = (existing.suppliers || []).find(
						(x) =>
							x.name &&
							String(x.name).toLowerCase() ===
								String(nameVal || "").toLowerCase(),
					);
					let newid;
					if (existingSup) newid = existingSup.id;
					else {
						const payload = {
							name: nameVal,
							contact: s.contact || s.contact_name || "",
							phone: s.phone || s.phone_number || "",
							email: s.email || s.contact_email || "",
							address: s.address || s.location || "",
							active: typeof s.active !== "undefined" ? s.active : 1,
						};
						const ins = await db.insert("suppliers", payload);
						newid = ins.id;
						existing.suppliers = existing.suppliers || [];
						existing.suppliers.push(ins);
					}
					if (s.id) supplierMap[s.id] = newid;
				} catch (e) {
					console.warn("seed supplier", s.name, e.message);
				}
			}
		}

		const categoriesData = loadJson("categories.json");
		const categoryMap = {};
		if (categoriesData && Array.isArray(categoriesData)) {
			for (const c of categoriesData) {
				try {
					const newid = await findOrCreateByName("categories", {
						name: c.name || c,
					});
					if (c.id) categoryMap[c.id] = newid;
				} catch (e) {
					console.warn("seed category", c.name, e.message);
				}
			}
		}

		const usersData = loadJson("users.json");
		function hashPassword(plain) {
			const salt = crypto.randomBytes(12).toString("hex");
			const iter = 100000;
			const key = crypto
				.pbkdf2Sync(String(plain || "password"), salt, iter, 32, "sha256")
				.toString("hex");
			return `pbkdf2$${iter}$${salt}$${key}`;
		}
		if (usersData && Array.isArray(usersData)) {
			const userMap = {};
			for (const u of usersData) {
				try {
					const uname = u.username || u.user || u.name;
					const existingUser = (existing.users || []).find(
						(x) =>
							x.username &&
							x.username.toLowerCase() === String(uname || "").toLowerCase(),
					);
					if (existingUser) continue;
					const plain = u.password || "password";
					const hashed = hashPassword(plain);
					const ins = await db.insert("users", {
						username: uname,
						password: hashed,
						role: u.role || "worker",
						fullName: u.fullName || u.name || "",
						email: u.email || "",
					});
					existing.users = existing.users || [];
					existing.users.push(ins);
					if (u.id) userMap[u.id] = ins.id;
				} catch (e) {
					console.warn("seed user", u.username, e.message);
				}
			}
		}

		const productsData = loadJson("products.json");
		const productMap = {};
		if (productsData && Array.isArray(productsData)) {
			for (const p of productsData) {
				try {
					const payload = {
						name: p.name || p.title || "",
						sku: p.sku || null,
						description: p.description || "",
						price: p.price || 0,
					};
					if (p.supplier_id && supplierMap[p.supplier_id])
						payload.supplier_id = supplierMap[p.supplier_id];
					if (p.category_id && categoryMap[p.category_id])
						payload.category_id = categoryMap[p.category_id];

					const existingProd = (existing.products || []).find(
						(x) =>
							x.name &&
							x.name.toLowerCase() === String(payload.name || "").toLowerCase(),
					);
					let newid;
					if (existingProd) newid = existingProd.id;
					else {
						const ins = await db.insert("products", payload);
						newid = ins.id;
						existing.products.push(ins);
					}
					if (p.id) productMap[p.id] = newid;
				} catch (e) {
					console.warn("seed product", p.name, e.message);
				}
			}
		}

		const invJson = loadJson("inventory.json") || [];
		const locsFromInv = Array.from(
			new Set(invJson.map((i) => i.location).filter(Boolean)),
		);
		for (const l of locsFromInv) {
			try {
				await findOrCreateByName("locations", { name: l }, "name");
			} catch (e) {
				console.warn("seed location", l, e.message);
			}
		}

		await cacheExisting("locations");

		const inventoryData = invJson;
		if (inventoryData && Array.isArray(inventoryData)) {
			for (const it of inventoryData) {
				try {
					const payload = {
						quantity: it.quantity || 0,
						reorder_level:
							typeof it.reorder_level !== "undefined" ? it.reorder_level : 10,
						expiry_date: it.expiry_date || new Date().toISOString(),
					};
					if (it.product_id && productMap[it.product_id])
						payload.product_id = productMap[it.product_id];

					if (it.location) {
						const locRow = (existing.locations || []).find(
							(x) =>
								x.name &&
								String(x.name).toLowerCase() ===
									String(it.location).toLowerCase(),
						);
						if (locRow) payload.location_id = locRow.id;
					}

					const exists = (existing.inventory || []).find(
						(x) =>
							String(x.product_id) === String(payload.product_id) &&
							String(x.location_id || "") === String(payload.location_id || ""),
					);
					if (exists) continue;
					const ins = await db.insert("inventory", payload);
					existing.inventory.push(ins);
				} catch (e) {
					console.warn("seed inventory", it, e.message);
				}
			}
		}

		const purchasesData = loadJson("purchases.json");
		if (purchasesData && Array.isArray(purchasesData)) {
			for (const p of purchasesData) {
				try {
					const payload = {
						product_id:
							p.product_id && productMap[p.product_id]
								? productMap[p.product_id]
								: null,
						supplier_id:
							p.supplier_id && supplierMap[p.supplier_id]
								? supplierMap[p.supplier_id]
								: null,
						quantity: p.quantity || 0,
						price: p.price || 0,
						date: p.date || p.created_at || new Date().toISOString(),
					};
					await db.insert("purchases", payload);
				} catch (e) {
					console.warn("seed purchase", p, e.message);
				}
			}
		}

		const salesData = loadJson("sales.json");

		const workerUser = (existing.users || []).find(
			(u) => u.role && String(u.role).toLowerCase() === "worker",
		);
		const defaultWorkerId = workerUser ? workerUser.id : null;
		if (salesData && Array.isArray(salesData)) {
			for (const s of salesData) {
				try {
					const items = s.items || s.items_sold || [];
					if (Array.isArray(items) && items.length > 0) {
						const receipt =
							s.receipt_no ||
							`R-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
						const userRef =
							s.user_id && typeof userMap !== "undefined" && userMap[s.user_id]
								? userMap[s.user_id]
								: s.user_id || defaultWorkerId;
						const payload = {
							receipt_no: receipt,
							total: s.total || 0,
							date: s.date || new Date().toISOString(),
							user_id: userRef,
						};
						const ins = await db.insert("sales", payload);
						for (const si of items) {
							const prodId =
								si.product_id && productMap[si.product_id]
									? productMap[si.product_id]
									: null;
							await db.insert("sales_items", {
								sale_id: ins.id,
								product_id: prodId,
								quantity: si.quantity || si.qty || 1,
								price: si.price || 0,
								total: si.total || 0,
							});
						}
					} else if (s.product_id && (s.quantity || s.quantity === 0)) {
						const receipt =
							s.receipt_no ||
							`R-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
						const userRef =
							s.user_id && typeof userMap !== "undefined" && userMap[s.user_id]
								? userMap[s.user_id]
								: s.user_id || defaultWorkerId;
						const payload = {
							receipt_no: receipt,
							total: s.total || (s.price ? s.price * s.quantity : 0),
							date: s.date || new Date().toISOString(),
							user_id: userRef,
						};
						const ins = await db.insert("sales", payload);
						const prodId =
							s.product_id && productMap[s.product_id]
								? productMap[s.product_id]
								: null;
						await db.insert("sales_items", {
							sale_id: ins.id,
							product_id: prodId,
							quantity: s.quantity || s.qty || 1,
							price: s.price || 0,
							total: s.total || 0,
						});
					}
				} catch (e) {
					console.warn("seed sale", s, e.message);
				}
			}
		}

		console.log("Seeding complete.");
	} catch (err) {
		console.error("Seeding failed", err);
	}
	process.exit(0);
}
main();
