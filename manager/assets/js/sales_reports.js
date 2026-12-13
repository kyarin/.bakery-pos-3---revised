const apiClient = {
	base: "/api",
	async getAll(route) {
		const res = await fetch(`${this.base}/${route}`);
		if (res.status === 401) {
			window.location.href = "/login.html";
			return [];
		}
		if (!res.ok) throw new Error(await res.text());
		return res.json();
	},
};
window.apiClient = apiClient;

function setFormError(id, msg) {
	const el = document.getElementById(id);
	if (!el) return;
	if (!msg) {
		el.textContent = "";
		el.classList.remove("active");
		return;
	}
	el.textContent = msg.error || msg.message || String(msg);
	el.classList.add("active");
}
function getErrorMessage(err) {
	if (!err) return "";
	if (err instanceof Error && err.message) {
		try {
			const p = JSON.parse(err.message);
			return p.error || p.message || err.message;
		} catch (e) {}
		return err.message;
	}
	if (typeof err === "string") {
		try {
			const p = JSON.parse(err);
			return p.error || p.message || err;
		} catch (e) {}
		return err;
	}
	if (typeof err === "object") {
		return err.error || err.message || JSON.stringify(err);
	}
	return String(err);
}

async function initReportsPage() {
	try {
		const [products, categories, users] = await Promise.all([
			apiClient.getAll("products"),
			apiClient.getAll("categories"),
			apiClient.getAll("cashiers"),
		]);

		const filters = ["productFilter", "categoryFilter", "cashierFilter"]
			.map(id => document.getElementById(id)).filter(Boolean);
		const selected = filters.map(select => select.value);
		const prodSel = document.getElementById("productFilter");
		if (prodSel && Array.isArray(products)) {
			prodSel.innerHTML =
				'<option value="">All Products</option>' +
				products
					.map((p) => `<option value="${p.id}">${p.name}</option>`)
					.join("");
		}

		const catSel = document.getElementById("categoryFilter");
		if (catSel && Array.isArray(categories)) {
			catSel.innerHTML =
				'<option value="">All Categories</option>' +
				categories
					.map((c) => `<option value="${c.id}">${c.name}</option>`)
					.join("");
		}

		const cashierSel = document.getElementById("cashierFilter");
		if (cashierSel && Array.isArray(users)) {
			cashierSel.replaceChildren(new Option("All Cashiers", ""));
			for (const user of users) cashierSel.add(new Option(user.fullName || user.username, user.id));
		}

		filters.forEach((select, i) => {
			if (Array.from(select.options).some(o => o.value === selected[i])) select.value = selected[i];
		});

		window.resetFilters = function () {
			document.getElementById("startDate").value = "";
			document.getElementById("endDate").value = "";
			if (prodSel) prodSel.value = "";
			if (catSel) catSel.value = "";
			if (cashierSel) cashierSel.value = "";
			setFormError("salesReportError", "");
		};

		try {
			const cd = new Date();
			const dateEl = document.getElementById("currentDate");
			if (dateEl) dateEl.textContent = cd.toLocaleString();
			const meRaw = await apiClient.getAll("auth/me");
			const meUser = meRaw && meRaw.user ? meRaw.user : meRaw;
			if (meUser) {
				const mn = document.getElementById("managerName");
				if (mn)
					mn.textContent =
						meUser.fullName || meUser.name || meUser.username || "";
			}
		} catch (e) {}

		await generateReport();
	} catch (err) {
		console.error("initReportsPage failed", err);
		setFormError("salesReportError", getErrorMessage(err));
	}
}

let salesChart = null;

function buildLastNDaysTotals(byDate, endDateStr, n = 7) {
	const end = endDateStr ? new Date(endDateStr) : new Date();

	const days = [];
	for (let i = n - 1; i >= 0; i--) {
		const d = new Date(end.getFullYear(), end.getMonth(), end.getDate());
		d.setDate(d.getDate() - i);
		const key = d.toISOString().slice(0, 10);
		const label = d.toLocaleDateString();
		const total = byDate && byDate[key] ? Number(byDate[key].total || 0) : 0;
		days.push({ key, label, total });
	}
	return days;
}

function updateSalesChartWithData(byDate, endDateStr) {
	try {
		const days = buildLastNDaysTotals(byDate, endDateStr, 7);
		const labels = days.map((d) => d.label);
		const data = days.map((d) => d.total);
		const ctx = document.getElementById("salesChart");
		if (!ctx) return;
		if (window.Chart) {
			Chart.defaults.color = "#894e3f";
			if (!salesChart) {
				salesChart = new Chart(ctx.getContext("2d"), {
					type: "line",
					data: {
						labels,
						datasets: [
							{
								label: "Sales (₱)",
								data,
								fill: true,
								backgroundColor: "rgba(75,192,192,0.2)",
								borderColor: "rgba(75,192,192,1)",
								tension: 0.2,
							},
						],
					},
					options: {
						responsive: true,
						maintainAspectRatio: false,
						scales: {
							y: {
								beginAtZero: true,
							},
						},
					},
				});
			} else {
				salesChart.data.labels = labels;
				salesChart.data.datasets[0].data = data;
				salesChart.update();
			}
		}
	} catch (e) {
		console.warn("updateSalesChart failed", e);
	}
}

window.generateReport = async function () {
	try {
		setFormError("salesReportError", "");
		const start = document.getElementById("startDate")?.value;
		const end = document.getElementById("endDate")?.value;

		function parseDateOnly(str) {
			if (!str) return null;

			const parts = String(str).split("-");
			if (parts.length === 3) {
				const y = Number(parts[0]);
				const m = Number(parts[1]) - 1;
				const d = Number(parts[2]);
				if (!isNaN(y) && !isNaN(m) && !isNaN(d))
					return new Date(y, m, d, 0, 0, 0, 0);
			}
			const dd = new Date(str);
			if (isNaN(dd.getTime())) return null;
			dd.setHours(0, 0, 0, 0);
			return dd;
		}

		const startDateObj = start ? parseDateOnly(start) : null;
		const endDateObj = end
			? (function () {
					const e = parseDateOnly(end);
					if (!e) return null;
					e.setHours(23, 59, 59, 999);
					return e;
				})()
			: null;
		const productId = document.getElementById("productFilter")?.value;
		const categoryId = document.getElementById("categoryFilter")?.value;
		const cashierId = document.getElementById("cashierFilter")?.value;

		const [sales, items, products, users, categories] = await Promise.all([
			apiClient.getAll("sales"),
			apiClient.getAll("sales_items"),
			apiClient.getAll("products"),
			apiClient.getAll("cashiers"),
			apiClient.getAll("categories"),
		]);

		const prodMap = {};
		(products || []).forEach((p) => {
			prodMap[String(p.id)] = p;
		});

		const salesMap = {};
		const filteredSales = (sales || []).filter((s) => {
			const d = new Date(s.date);
			if (startDateObj && d < startDateObj) return false;
			if (endDateObj && d > endDateObj) return false;
			if (cashierId && String(s.user_id) !== String(cashierId)) return false;
			salesMap[String(s.id)] = s;
			return true;
		});
		const filteredSaleIds = new Set(filteredSales.map((s) => String(s.id)));

		const filteredItems = (items || []).filter((it) =>
			filteredSaleIds.has(String(it.sale_id)),
		);

		const finalItems = filteredItems.filter((it) => {
			if (productId && String(it.product_id) !== String(productId))
				return false;
			if (categoryId) {
				const p = prodMap[String(it.product_id)];
				if (!p) return false;
				if (String(p.category_id) !== String(categoryId)) return false;
			}
			return true;
		});

		const prodAgg = {};
		finalItems.forEach((it) => {
			const pid = String(it.product_id);
			prodAgg[pid] = prodAgg[pid] || { product_id: pid, qty: 0, revenue: 0 };
			prodAgg[pid].qty += Number(it.quantity || 0);
			prodAgg[pid].revenue += Number(
				it.total || Number(it.price || 0) * Number(it.quantity || 0) || 0,
			);
		});
		const topProducts = Object.keys(prodAgg)
			.map((pid) => ({
				product_id: pid,
				qty: prodAgg[pid].qty,
				revenue: prodAgg[pid].revenue,
				name: (prodMap[pid] || {}).name || pid,
			}))
			.sort((a, b) => b.qty - a.qty);

		const bestTbody = document
			.querySelectorAll(".report-section table")[0]
			?.querySelector("tbody");

		const categoryMap = {};
		(categories || []).forEach((c) => {
			categoryMap[String(c.id)] = c.name || c.title || "";
		});

		if (bestTbody) {
			bestTbody.innerHTML = "";

			const qtyValues = topProducts.map((t) => Number(t.qty || 0));
			const avgQty = qtyValues.length
				? qtyValues.reduce((s, n) => s + n, 0) / qtyValues.length
				: 0;
			const defaultMarginPercent = 30;
			topProducts.forEach((p, i) => {
				const prodObj = prodMap[p.product_id] || {};
				const revenue = Number(p.revenue || 0);

				const marginPercent =
					prodObj.marginPercent ||
					prodObj.profit_margin ||
					defaultMarginPercent;
				const marginDisplay = `${Number(marginPercent || 0).toFixed(0)}%`;

				let statusLabel = "Low Demand";
				let badgeClass = "badge badge-danger";
				if (avgQty > 0) {
					if (p.qty >= avgQty * 1.5) {
						statusLabel = "High Demand";
						badgeClass = "badge badge-success";
					} else if (p.qty >= avgQty * 0.75) {
						statusLabel = "Moderate";
						badgeClass = "badge badge-warning";
					} else {
						statusLabel = "Low Demand";
						badgeClass = "badge badge-danger";
					}
				} else {
					if (p.qty >= 100) {
						statusLabel = "High Demand";
						badgeClass = "badge-success";
					} else if (p.qty >= 50) {
						statusLabel = "Moderate";
						badgeClass = "badge-warning";
					} else {
						statusLabel = "Low Demand";
						badgeClass = "badge badge-danger";
					}
				}

				const categoryName =
					categoryMap[String(prodObj.category_id)] ||
					prodObj.category_name ||
					prodObj.category ||
					"";
				const tr = document.createElement("tr");
				tr.innerHTML = `<td>${i + 1}</td><td>${escapeHtml(p.name)}</td><td>${escapeHtml(categoryName)}</td><td>${p.qty}</td><td>₱${revenue.toFixed(2)}</td><td>${marginDisplay}</td><td><span class="${badgeClass}">${escapeHtml(statusLabel)}</span></td>`;
				bestTbody.appendChild(tr);
			});
		}

		const byDate = {};
		filteredSales.forEach((s) => {
			const dKey = new Date(s.date).toISOString().slice(0, 10);
			byDate[dKey] = byDate[dKey] || {
				transactions: 0,
				total: 0,
				profit: 0,
				cashiers: {},
			};
			byDate[dKey].transactions += 1;
			byDate[dKey].total += Number(s.total || 0);
			byDate[dKey].profit += Number(s.total || 0) * 0.3;
			const uid = s.user_id || "unknown";
			byDate[dKey].cashiers[uid] = (byDate[dKey].cashiers[uid] || 0) + 1;
		});
		const dailyTbody = document
			.querySelectorAll(".report-section table")[1]
			?.querySelector("tbody");

		const userMap = {};
		(users || []).forEach((u) => {
			userMap[String(u.id)] = u.fullName || u.username || `user_${u.id}`;
		});
		if (dailyTbody) {
			dailyTbody.innerHTML = "";
			Object.keys(byDate)
				.sort()
				.reverse()
				.forEach((date) => {
					const row = document.createElement("tr");
					const cashierCounts = Object.keys(byDate[date].cashiers)
						.map((k) => userMap[String(k)] || String(k))
						.join(", ");
					row.innerHTML = `<td>${new Date(date).toLocaleDateString()}</td><td>${byDate[date].transactions}</td><td>₱${byDate[date].total.toFixed(2)}</td><td>₱${byDate[date].profit.toFixed(2)}</td><td></td>`;
					row.lastElementChild.textContent = cashierCounts;
					dailyTbody.appendChild(row);
				});
		}

		try {
			updateSalesChartWithData(byDate, end);
		} catch (e) {
			console.warn(e);
		}

		try {
			const totalSales = (filteredSales || []).reduce(
				(s, x) => s + Number(x.total || 0),
				0,
			);
			const totalTransactions = (filteredSales || []).length;
			const avgTransaction = totalTransactions
				? totalSales / totalTransactions
				: 0;
			const grossProfit = totalSales * 0.3;
			const fmt = (v) => `₱${Number(v || 0).toFixed(2)}`;
			const setText = (id, text) => {
				const el = document.getElementById(id);
				if (el) el.textContent = text;
			};
			setText("totalSalesValue", fmt(totalSales));
			setText("grossProfitValue", fmt(grossProfit));
			setText("totalTransactionsValue", String(totalTransactions));
			setText("avgTransactionValue", fmt(avgTransaction));
		} catch (e) {
			console.warn("populate stats failed", e);
		}
	} catch (err) {
		console.error("generateReport failed", err);
		setFormError("salesReportError", getErrorMessage(err) || "Generate failed");
	}
};

function escapeHtml(s) {
	if (!s) return "";
	return String(s)
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;");
}

window.exportData = function (format) {
	try {
		const dailyRows = Array.from(
			document
				.querySelectorAll(".report-section table")[1]
				?.querySelectorAll("tbody tr") || [],
		).map((tr) =>
			Array.from(tr.children)
				.map((td) => td.textContent.trim())
				.join(","),
		);
		const content =
			format === "json"
				? JSON.stringify(dailyRows, null, 2)
				: dailyRows.join("\n");
		const blob = new Blob([content], {
			type: format === "json" ? "application/json" : "text/csv",
		});
		const a = document.createElement("a");
		a.href = URL.createObjectURL(blob);
		a.download = `sales_report.${format === "json" ? "json" : "csv"}`;
		a.click();
		URL.revokeObjectURL(a.href);
	} catch (e) {
		setFormError("salesReportError", getErrorMessage(e));
	}
};

window.printReport = function () {
	window.print();
};

window.onBakeryChange(["sales", "sales_items", "products", "categories", "users"], changed =>
	["products", "categories", "users"].some(key => changed.has(key)) ? initReportsPage() : generateReport()
);
document.addEventListener("DOMContentLoaded", initReportsPage);
