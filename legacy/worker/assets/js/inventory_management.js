const apiClient = {
	base: "/api",
	async getAll(resource) {
		const r = await fetch(`${this.base}/${resource}`);
		if (r.status === 401) {
			window.location.href = "/login.html";
			return [];
		}
		if (!r.ok) throw new Error(await r.text());
		return r.json();
	},
	async getOne(resource, id) {
		const r = await fetch(`${this.base}/${resource}/${id}`);
		if (r.status === 401) {
			window.location.href = "/login.html";
			return null;
		}
		if (r.status === 404) return null;
		if (!r.ok) throw new Error(await r.text());
		return r.json();
	},
	async update(resource, id, obj) {
		const r = await fetch(`${this.base}/${resource}/${id}`, {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(obj),
		});
		if (r.status === 401) {
			window.location.href = "/login.html";
			return null;
		}
		if (!r.ok) throw new Error(await r.text());
		return r.json();
	},
};
window.apiClient = apiClient;

(function () {
	function el(s) {
		return document.querySelector(s);
	}
	function escapeHtml(s) {
		if (!s) return "";
		return String(s)
			.replaceAll("&", "&amp;")
			.replaceAll("<", "&lt;")
			.replaceAll(">", "&gt;");
	}

window.onBakeryChange(["inventory", "products", "categories", "suppliers", "locations", "sales"], async changed => {
		if (changed.has("locations") || changed.has("categories")) {
			const filters = [el("#filterCategory"), el("#filterLocation")].filter(Boolean);
			const values = filters.map(select => select.value);
			await populateFilters();
			filters.forEach((select, i) => {
				if (Array.from(select.options).some(o => o.value === values[i])) select.value = values[i];
			});
		}
		await renderInventoryTable();
	});

	const renderInventoryTable = window.renderStockGroups;

	async function populateFilters() {
		try {
			const cats = (await apiClient.getAll("categories").catch(() => [])) || [];
			const catSel = el("#filterCategory");
			if (catSel) {
				catSel.innerHTML = '<option value="all">All Categories</option>';
				cats.forEach((c) => {
					const o = document.createElement("option");
					o.value = c.id || c.name;
					o.textContent = c.name || c.id;
					catSel.appendChild(o);
				});
			}
			const locs = (await apiClient.getAll("locations").catch(() => [])) || [];
			const locSel = el("#filterLocation");
			if (locSel) {
				locSel.innerHTML = '<option value="all">All Locations</option>';
				locs.forEach((l) => {
					const o = document.createElement("option");
					o.value = l.id;
					o.textContent = l.name || l.id;
					locSel.appendChild(o);
				});
			}
		} catch (e) {
			console.warn("populateFilters", e);
		}
	}

	document
		.querySelector("#addStockModal form")
		?.addEventListener("submit", async (e) => {
			e.preventDefault();
			try {
				const modal = el("#addStockModal");
				const invId = modal.dataset.invId;
				if (!invId) {
					setFormError("addStockFormError", "No inventory selected");
					return;
				}
				const qty = Number(el("#addStockQty").value) || 0;
				if (qty <= 0) {
					const elErr = document.getElementById("addStockQtyError");
					if (elErr) elErr.textContent = "Enter valid quantity";
					return;
				}
				const location = el("#addStockLocation")?.value || undefined;
				const expiry = el("#addStockExpiry")?.value || undefined;
				const payload = { stock_in: qty };
				if (expiry) payload.expiry_date = expiry;
				if (location) payload.location_id = Number(location);
				const submit = el("#addStockSubmit");
				if (submit.disabled) return;
				submit.disabled = true;
				try { await apiClient.update("inventory", invId, payload); }
				finally { submit.disabled = false; }
				modal.querySelector("form").reset();
				modal.style.display = "none";
				await renderInventoryTable();
			} catch (err) {
				const fe = document.getElementById("addStockFormError");
				if (fe) fe.textContent = err && err.message ? err.message : String(err);
			}
		});

	function setFormError(id, msg) {
		const e = document.getElementById(id);
		if (!e) return;
		e.textContent = msg || "";
		if (msg) e.classList.add("active");
		else e.classList.remove("active");
	}

	document.addEventListener("click", (e) => {
		if (
			e.target.matches(".modal .close-btn") ||
			(e.target.matches(".modal .btn-danger") && e.target.closest(".modal"))
		) {
			const modal = e.target.closest(".modal");
			if (modal) modal.style.display = "none";
		}
	});

	document.addEventListener("DOMContentLoaded", async () => {
		await populateFilters();
		await renderInventoryTable();
		try {
			const searchBtn = el("#inventorySearchBtn");
			const searchInput = el("#inventorySearchInput");
			if (searchBtn)
				searchBtn.addEventListener("click", async () => {
					await renderInventoryTable();
				});
			if (searchInput)
				searchInput.addEventListener("keypress", async (ev) => {
					if (ev.key === "Enter") {
						ev.preventDefault();
						await renderInventoryTable();
					}
				});
		} catch (e) {
			console.warn("attach filter handlers", e);
		}
		try {
			const now = new Date();
			const dEl = el("#currentDate");
			if (dEl) dEl.textContent = now.toLocaleString();
			const meRaw = await apiClient.getOne("auth/me").catch(() => null);
			const meUser =
				meRaw && meRaw.user
					? meRaw.user
					: (window.apiClient && window.apiClient.currentUser) || meRaw;
			if (meUser) {
				const wn = el("#workerName");
				if (wn)
					wn.textContent =
						meUser.fullName || meUser.name || meUser.username || "";
			}
		} catch (e) {}
	});
})();
