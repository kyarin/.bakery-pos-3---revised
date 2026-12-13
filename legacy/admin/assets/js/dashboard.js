const apiClient = {
	base: "/api",
	async getAll(r) {
		const res = await fetch(`/api/${r}`);
		if (res.status === 401) {
			window.location.href = "/login.html";
			return [];
		}
		if (!res.ok) throw new Error(await res.text());
		return res.json();
	},
};
window.apiClient = apiClient;

async function loadDashboardStats() {
	try {
		const sales = (await apiClient.getAll("sales")) || [];
		const salesItems = (await apiClient.getAll("sales_items")) || [];
		const products = (await apiClient.getAll("products")) || [];
		const inventory = (await apiClient.getAll("inventory")) || [];
		const totalSales = (sales || []).reduce(
			(s, x) => s + Number(x.total || 0),
			0,
		);
		const statSales = document.getElementById("stat-sales");
		if (statSales) statSales.textContent = `₱${totalSales.toFixed(2)}`;
		const statOrders = document.getElementById("stat-orders");
		if (statOrders) statOrders.textContent = (sales || []).length;
		const statBest = document.getElementById("stat-best");
		if (statBest) {
			try {
				const prodMap = {};
				products.forEach((p) => (prodMap[String(p.id)] = p));
				const counts = {};
				(salesItems || []).forEach((it) => {
					const pid = String(it.product_id || it.productId || it.product || "");
					const q = Number(it.quantity || it.qty || it.total || 0) || 0;
					counts[pid] = (counts[pid] || 0) + q;
				});
				let bestId = null;
				let bestCount = 0;
				Object.keys(counts).forEach((k) => {
					if (counts[k] > bestCount) {
						bestCount = counts[k];
						bestId = k;
					}
				});
				if (bestId && prodMap[bestId])
					statBest.textContent = `${prodMap[bestId].name} (${bestCount} sold)`;
				else statBest.textContent = "—";
			} catch (e) {
				statBest.textContent = (products[0] && products[0].name) || "—";
			}
		}
		const statLow = document.getElementById("stat-low");
		if (statLow)
			statLow.textContent = (inventory || []).filter(
				(i) => Number(i.quantity || 0) < (i.reorderLevel || 10),
			).length;
	} catch (err) {
		console.warn("Could not load dashboard stats", err);
	}
}

document.addEventListener("DOMContentLoaded", loadDashboardStats);
