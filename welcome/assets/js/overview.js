const byId = (id) => document.getElementById(id);
const money = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });
const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Manila" });
const saleDate = new Intl.DateTimeFormat("en-PH", {
	timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short",
});

async function getRows(resource) {
	const response = await fetch("/api/" + resource);
	if (response.status === 401) location.replace("/login.html");
	if (!response.ok) throw new Error(resource);
	return response.json();
}

function fillTable(id, rows, empty) {
	const body = byId(id);
	body.replaceChildren();
	if (!rows.length) {
		const cell = body.insertRow().insertCell();
		cell.colSpan = body.closest("table").tHead.rows[0].cells.length;
		cell.textContent = empty;
		cell.className = "empty";
	}
	for (const values of rows) {
		const row = body.insertRow();
		for (const value of values) row.insertCell().append(value);
	}
}

function renderSales(sales, items, names) {
	const period = byId("period").value;
	const today = day.format(new Date());
	const start = new Date(today);
	if (period === "week") start.setUTCDate(start.getUTCDate() - 6);
	const first = day.format(start);
	const orders = sales.filter((sale) => {
		if (period === "all") return true;
		const date = day.format(new Date(sale.date));
		return date >= first && date <= today;
	});
	const ids = new Set(orders.map((sale) => sale.id));
	const total = orders.reduce((sum, sale) => sum + Number(sale.total), 0);
	const counts = new Map();
	let units = 0;
	for (const item of items) {
		if (!ids.has(item.sale_id)) continue;
		const qty = Number(item.quantity);
		units += qty;
		counts.set(item.product_id, (counts.get(item.product_id) || 0) + qty);
	}
	byId("stat-sales").textContent = money.format(total);
	byId("stat-orders").textContent = orders.length;
	byId("stat-units").textContent = units;
	byId("stat-average").textContent = money.format(orders.length ? total / orders.length : 0);
	orders.sort((a, b) => new Date(b.date) - new Date(a.date) || b.id - a.id);
	fillTable("recent", orders.slice(0, 5).map((sale) => [
		sale.receipt_no || "#" + sale.id, saleDate.format(new Date(sale.date)), money.format(sale.total),
	]), "No sales in this period.");

	const ranking = byId("ranking");
	ranking.replaceChildren();
	const best = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5);
	if (!best.length) ranking.textContent = "No items sold in this period.";
	for (const [id, count] of best) {
		const line = document.createElement("div");
		const amount = document.createElement("strong");
		amount.textContent = count;
		const bar = document.createElement("progress");
		bar.max = best[0][1] || 1;
		bar.value = count;
		bar.setAttribute("aria-label", names.get(id) || "Product #" + id);
		line.append(names.get(id) || "Product #" + id, amount, bar);
		ranking.append(line);
	}
}

function renderStock(inventory, names) {
	const today = day.format(new Date());
	const alerts = [];
	for (const row of inventory) {
		const expiry = row.expiry_date ? day.format(new Date(row.expiry_date)) : "";
		const status = document.createElement("span");
		status.className = "badge badge-danger";
		if (!Number(row.quantity)) status.textContent = "Out of stock";
		else if (expiry && expiry < today) status.textContent = "Expired";
		else if (Number(row.quantity) < Number(row.reorder_level)) {
			status.className = "badge badge-warning";
			status.textContent = "Low stock";
		} else continue;
		alerts.push([names.get(row.product_id) || "Unknown product", row.location || "—",
			row.quantity, row.reorder_level ?? "—", expiry || "—", status]);
	}
	byId("stat-low").textContent = alerts.length;
	fillTable("stock-alerts", alerts, "No stock alerts.");
}

async function loadOverview() {
	try {
		const [sales, items, products, inventory] = await Promise.all(
			["sales", "sales_items", "products", "inventory"].map(getRows),
		);
		const names = new Map(products.map((product) => [product.id, product.name]));
		byId("period").onchange = () => renderSales(sales, items, names);
		renderSales(sales, items, names);
		renderStock(inventory, names);
		byId("dashboard-status").hidden = true;
	} catch (error) {
		byId("dashboard-status").textContent = "Could not load the dashboard. Refresh to try again.";
	}
}
window.onBakeryChange(["products", "inventory", "sales", "sales_items"], loadOverview);
loadOverview();
