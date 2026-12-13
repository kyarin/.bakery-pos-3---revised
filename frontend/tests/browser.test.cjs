const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID, randomBytes } = require("node:crypto");
const { spawn, execFileSync } = require("node:child_process");
const { once } = require("node:events");

const name = "bakery_auth_test_" + randomBytes(12).toString("hex");
process.env.DB_NAME = name;
process.env.PORT = "0";
process.env.USE_MYSQL = "1";
const db = require("../../backend/db");

test(
	"React browser integration using an isolated MySQL schema",
	{ timeout: 90000 },
	async (t) => {
		await db.init();
		const pool = db.getPool();
		const rows = async (sql, args = []) => (await pool.query(sql, args))[0];
		assert.equal((await rows("SELECT DATABASE() AS db"))[0].db, name);
		t.after(async () => {
			try {
				if (/^bakery_auth_test_[a-f0-9]{24}$/.test(name))
					await pool.query("DROP DATABASE ??", [name]);
			} finally {
				await pool.end();
			}
		});
		execFileSync(process.execPath, ["backend/seed.js"]);
		const server = spawn(process.execPath, ["backend/server.js"], {
			stdio: ["ignore", "pipe", "inherit"],
		});
		t.after(() => {
			server.kill();
		});
		const base = await new Promise((resolve, reject) => {
			server.stdout.on("data", (data) => {
				const match = data
					.toString()
					.match(/Server running on (http:\/\/localhost:\d+)/);
				if (match) resolve(match[1] + "/api/");
			});
			once(server, "exit").then(() =>
				reject(new Error("Server failed to start")),
			);
		});

		const { chromium } = require("playwright-core");
		const browser = await chromium.launch({
			channel: "chrome",
			headless: true,
		});
		t.after(() => browser.close());
		const errors = [];
		const pr = await rows(
			"INSERT INTO products(name,sku,price,status) VALUES('Demo Bread','009823',23.5,'Active')",
		);
		await rows(
			"INSERT INTO inventory(product_id,quantity,expiry_date) VALUES (?,30,'2099-01-01')",
			[pr.insertId],
		);
		const priorReceipts = [];
		await rows("INSERT INTO inventory(product_id,quantity,expiry_date) VALUES (?,7,'2000-01-01'),(?,5,'2000-01-02')",[pr.insertId,pr.insertId]);
		for (let i = 0; i < 11; i++)
			await rows(
				"INSERT INTO products(name,sku,price,status) VALUES(?,?,10,'Active')",
				["Test loaf " + i, "TEST-" + i],
			);
		for (const [user, pass, count] of [
			["admin", "admin123", 8],
			["manager", "manager123", 6],
			["worker1", "worker123", 3],
		]) {
			const page = await browser.newPage();
			page.setDefaultTimeout(3500);
			page.on("pageerror", (e) => {
				console.log(e.message);
				errors.push(e.message);
			});
			page.on("response", (r) => {
				if (r.status() >= 400) {
					errors.push(r.url());
					console.log(r.status(), r.url());
				}
			});
			await page.route("**/*", (r) =>
				r.request().url().startsWith("http://localhost")
					? r.continue()
					: r.abort(),
			);
			await page.goto(new URL("/login.html", base).href);
			await page.fill("#loginUser", user);
			await page.fill("#loginPass", pass);
			await page.getByRole("button", { name: "Show password" }).click();
			assert.equal(await page.getAttribute("#loginPass", "type"), "text");
			await page.getByRole("button", { name: "Hide password" }).click();
			await page.press("#loginPass", "Enter");
			await page.waitForSelector("nav a");
			await page.evaluate(() => (window.marker = 1));
			const tabs = page.locator("nav a");
			assert.equal(await tabs.count(), count);
			await page.getByRole("button", { name: "Notifications" }).click();
			await page.getByText("Stock and expiry alerts").waitFor();
			await page.keyboard.press("Escape");
			for (let i = count - 1; i >= 0; i--) {
				await tabs.nth(i).click();
				await page.waitForSelector("main[aria-busy=false]");
				await page.waitForTimeout(120);
				assert.ok(await page.locator("main").innerText());
				await page.setViewportSize({ width: 390, height: 820 });
				assert.ok(
					await page.evaluate(
						() => document.documentElement.scrollWidth <= 390,
					),
					user + " page " + i,
				);
				await page.setViewportSize({ width: 1280, height: 900 });
			}
			assert.equal(await page.evaluate(() => window.marker), 1);
			const period = page.getByLabel("Period");
			assert.equal(await period.inputValue(), "1");
			const dashboard = await page.innerText("main");
			assert.equal(
				dashboard.includes("Recent administrative changes"),
				user === "admin",
			);
			assert.equal(
				dashboard.includes("Cashier performance"),
				user === "manager",
			);
			assert.equal(
				dashboard.includes("Available products"),
				user === "worker1",
			);
			if (user === "admin")
				assert.equal(await page.locator(".sales-trend progress").count(), 7);
			if (user === "worker1") {
				await period.selectOption("");
				const recent = await page.innerText("#recent");
				for (const receipt of priorReceipts)
					assert.ok(!recent.includes(receipt));
			}
			await tabs.nth(1).click();
			await page
				.locator("article")
				.filter({ hasText: "Demo Bread" })
				.locator(".add-btn")
				.click();
			await page.keyboard.press("F4");
			await page.keyboard.press("F6");
			const click = (name) =>
				page.getByRole("button", { name, exact: true }).click();
			await click("Resume");
			await page.keyboard.press("F8");
			await click("Exact");
			await click("Complete sale");
			await page.waitForSelector("#receiptModal");
			assert.match(await page.innerText("#receiptModal"), /23\.50/);
			priorReceipts.push(
				(await page.innerText("#receiptModal")).match(/R-[\w-]+/)[0],
			);
			await click("Close");
			await click("Transactions");
			await page.getByRole("button", { name: "Reprint" }).first().click();
			await page.waitForSelector("#receiptModal");
			assert.match(await page.innerText("#receiptModal"), /Demo Bread/);
			await page.keyboard.press("Escape");
			await page.getByRole("link", { name: "Inventory", exact: true }).click();
			const bread = page
				.locator("tr")
				.filter({ hasText: "Classic White Bread" })
				.first();
			const before = Number(await bread.locator("td").nth(2).innerText());
			await bread.getByText("Stock In").click();
			await page.fill("#quantity", "12");
			await page.fill("#expiry_date", "2099-01-01");
			await click("Save");
			await page.waitForSelector("dialog", { state: "detached" });
			await bread
				.getByText(String(before + 12), { exact: true })
				.first()
				.waitFor();
			if (user === "admin") {
				const search = page.getByPlaceholder("Search product or SKU");
				await search.fill("Demo Bread");
				await page.getByRole("button",{name:"Dispose expired stock (2)"}).click();
				await page.getByLabel("Select all (2)").check();
				await page.getByText(/12 units .*282.00/).waitFor();
				await page.getByLabel("Disposal reason").fill("Test shelf check");
				await click("Review disposal");
				await click("Cancel");
				await click("Review disposal");
				await click("Confirm disposal");
				await page.waitForSelector("#stockDialog",{state:"detached"});
				await page.getByText("Test shelf check").first().waitFor();
				await search.fill("");
				await tabs.nth(6).click();
				await page
					.locator("tr")
					.filter({ hasText: "worker1" })
					.getByText("Edit")
					.click();
				await page.fill("#fullName", "Updated Worker");
				await page.keyboard.press("Escape");
				await click("Cancel");
				assert.equal(await page.inputValue("#fullName"), "Updated Worker");
				await page.fill("#approval", pass);
				await page.locator("dialog button[type=submit]").click();
				await page.getByText("Updated Worker", { exact: true }).waitFor();
				await page.locator(".sort-head").first().click();
				assert.equal(
					await page.locator("th").first().getAttribute("aria-sort"),
					"ascending",
				);
				await page.locator("main input[type=search]").fill("worker1");
				await tabs.first().click();
				await tabs.nth(6).click();
				assert.equal(
					await page.locator("main input[type=search]").inputValue(),
					"worker1",
				);
				await tabs.nth(2).click();
				await page.locator("main input[type=search]").fill("Test loaf");
				await click("Next");
				assert.equal(await page.locator("main tbody tr:visible").count(), 1);
				await click("Previous");
				await page.locator("main input[type=search]").fill("Demo Bread");
				await click("Edit");
				await page.fill("#name", "Stale edit");
				await rows("UPDATE products SET name='Updated elsewhere' WHERE id=?", [
					pr.insertId,
				]);
				await page.fill("#approval", pass);
				await page.locator("dialog button[type=submit]").click();
				await page.getByText(/changed or was removed/).waitFor();
				assert.equal(
					(await rows("SELECT name FROM products WHERE id=?", [pr.insertId]))[0]
						.name,
					"Updated elsewhere",
				);
				await page.keyboard.press("Escape");
				await click("Discard changes");
				await rows("UPDATE products SET name='Demo Bread' WHERE id=?", [
					pr.insertId,
				]);
			}
			await click("Logout");
			await page.waitForSelector("#loginUser");
			await page.close();
		}
		assert.deepEqual(errors, []);
	},
);
