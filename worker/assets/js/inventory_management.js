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

async function setAddStockSubmitStateBySupplierLabel(label) {
	const submit = el("#addStockSubmit");
	if (!submit) return;
	try {
		if (!label) {
			submit.disabled = false;
			return;
		}
		const sups = (window.__inventoryHelpers && window.__inventoryHelpers._suppliers) || (await apiClient.getAll("suppliers").catch(() => [])) || [];
		const lab = String(label || "").trim().toLowerCase();
		const found = sups.find((s) => {
			const name = String(s.name || "").trim().toLowerCase();
			const contact = String(s.contact || "").trim().toLowerCase();
			const id = String(s.id || "").trim().toLowerCase();
			if (!lab) return false;
			if (id && id === lab) return true;
			if (name && (name === lab || name.includes(lab) || lab.includes(name))) return true;
			if (contact && (contact === lab || contact.includes(lab) || lab.includes(contact))) return true;
			return false;
		});
		if (!found) {
			submit.disabled = false;
			return;
		}
		const active = found.active === 1 || found.active === "1" || found.active === true;
		submit.disabled = !active;
	} catch (e) {
		submit.disabled = false;
	}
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

	async function renderInventoryTable() {
		try {
			const tbody = el("table tbody");

			if (!tbody) return;
			const items = (await apiClient.getAll("inventory")) || [];
			const products = (await apiClient.getAll("products")) || [];
			const categories =
				(await apiClient.getAll("categories").catch(() => [])) || [];
			const catMap = {};
			categories.forEach((c) => {
				if (c && (c.id || c.name)) catMap[c.id || c.name] = c.name || c.id;
			});
			const prodMap = {};
			products.forEach((p) => (prodMap[p.id] = p));
			const suppliers =
				(await apiClient.getAll("suppliers").catch(() => [])) || [];
			const supMap = {};
			suppliers.forEach((s) => (supMap[s.id] = s.name || s.contact || s.id));

			const term = (el("#inventorySearchInput")?.value || "")
				.toLowerCase()
				.trim();
			const filterCat = el("#filterCategory")?.value || "all";
			const filterLoc = el("#filterLocation")?.value || "all";

			let rows = items.slice();
			rows = rows.filter((it) => {
				const prod = prodMap[it.product_id];
				const prodName =
					prod && prod.name
						? String(prod.name).toLowerCase()
						: String(it.product_name || "").toLowerCase();
				if (term) {
					if (
						!(
							prodName.includes(term) ||
							(it.category || "").toLowerCase().includes(term) ||
							(it.location || "").toLowerCase().includes(term)
						)
					)
						return false;
				}
				if (filterCat && filterCat !== "all") {
					const catName =
						(prod &&
							(prod.category ||
								(prod.category_id && catMap[prod.category_id]))) ||
						it.category ||
						"";
					if (
						String(catName) !== String(filterCat) &&
						String(prod.category_id) !== String(filterCat)
					)
						return false;
				}
				if (filterLoc && filterLoc !== "all") {
					if (
						String(it.location_id || "") !== String(filterLoc) &&
						String(it.location || "") !== String(filterLoc) &&
						String((prod && prod.location) || "") !== String(filterLoc)
					)
						return false;
				}
				return true;
			});

			tbody.innerHTML = "";
			let totalItems = 0,
				inStock = 0,
				lowStock = 0;
			rows.forEach((it) => {
				const qty = Number(it.quantity || 0);
				const reorder = Number(it.reorder_level || 0);

				totalItems += qty;
				if (qty > 0) inStock++;
				if (!isNaN(reorder) && qty < reorder) lowStock++;
				const status =
					qty === 0 ? "Out of Stock" : qty < reorder ? "Low Stock" : "In Stock";
				const badgeClass =
					status === "In Stock"
						? "badge-success"
						: status === "Low Stock"
							? "badge-warning"
							: "badge-danger";
				const prod = prodMap[it.product_id];
				let categoryLabel = "";
				if (prod) {
					categoryLabel =
						prod.category ||
						(prod.category_id ? catMap[prod.category_id] : "") ||
						"";
				}
				if (!categoryLabel) categoryLabel = it.category || "";
				const tr = document.createElement("tr");
				tr.dataset.id = it.id || "";
				const supplierLabel = prod
					? prod.supplier || (prod.supplier_id ? supMap[prod.supplier_id] : "")
					: it.supplier || "";
				tr.innerHTML = `
					<td data-field="product">${escapeHtml(prod?.name || it.product_name || "")}</td>
					<td data-field="category">${escapeHtml(categoryLabel || "<em>Uncategorized</em>")}</td>
					<td data-field="supplier">${escapeHtml(supplierLabel)}</td>
					<td data-field="quantity"><span class="quantity-display">${qty}</span></td>
					<td data-field="reorder">${reorder}</td>
					<td data-field="location">${escapeHtml(it.location || (prod && prod.location) || "")}</td>
					<td data-field="expiry">${it.expiry_date ? new Date(it.expiry_date).toLocaleDateString() : ""}</td>
					<td data-field="status"><span class="badge ${badgeClass}">${status}</span></td>
					<td><div class="action-buttons"><button class="btn btn-success btn-sm stock-in">Stock In</button></div></td>
				`;
				tbody.appendChild(tr);
			});

			try {
				const statTotal = document.getElementById("statTotal");
				if (statTotal) statTotal.textContent = totalItems;
				const statIn = document.getElementById("statIn");
				if (statIn) statIn.textContent = inStock;
				const statLow = document.getElementById("statLow");
				if (statLow) statLow.textContent = lowStock;
			} catch (e) {}

			renderLowStockAlerts();
		} catch (err) {
			console.warn("renderInventoryTable", err);
		}
	}

	function renderLowStockAlerts() {
		const alerts = el(".alerts-section");
		if (!alerts) return;
		const rows = Array.from(document.querySelectorAll("table tbody tr"));
		const low = rows.filter((r) => {
			const b = r.querySelector(".badge");
			return (
				b &&
				(b.textContent.includes("Low Stock") ||
					b.textContent.includes("Out of Stock"))
			);
		});
		if (low.length === 0) {
			alerts.innerHTML =
				"<h3>Low-Stock Alerts</h3><p>All stocks are sufficient!</p>";
			return;
		}
		const html = low
			.map((r) => {
				const name = r.children[0].textContent.trim();
				const stock = r.querySelector(".quantity-display").textContent.trim();
				const reorder = r.children[4].textContent.trim();
				const id = r.dataset.id || "";
				return `<div class="alert-item"><div class="alert-content"><strong>${escapeHtml(name)}</strong><p>Current Stock: ${escapeHtml(stock)} units | Restock Threshold: ${escapeHtml(reorder)} units</p></div><button class="btn btn-warning btn-sm add-stock-alert" data-product="${escapeHtml(name)}" data-inv-id="${escapeHtml(id)}">+ Add Stock</button></div>`;
			})
			.join("");
		alerts.innerHTML = `<h3>Low-Stock Alerts</h3>${html}`;
	}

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

	document.addEventListener("click", async (e) => {
		const btn = e.target.closest("button");
		if (!btn) return;
		if (btn.classList.contains("add-stock-alert")) {
			const product = btn.dataset.product;
			const invId = btn.dataset.invId || "";
			const addModal = el("#addStockModal");
			if (addModal) {
				const pname = el("#addStockProductNameDisplay");
				const psupp = el("#addStockSupplierDisplay");
				if (pname) pname.textContent = product || "";
				if (psupp) {
					let supplierName = "";
					let supId = null;
					if (invId) {
						try {
							const item = await apiClient.getOne("inventory", invId).catch(() => null);
							if (item) supId = item.supplier_id || item.supplierId || item.supplier || null;
						} catch (e) {}
					}
					if (!supId) {
						const prod = await (async () => {
							try {
								const prods = await apiClient.getAll("products").catch(() => []);
								return (prods || []).find((p) => String(p.name || "").trim() === String(product || "").trim());
							} catch (e) {
								return null;
							}
						})();
						if (prod) supId = prod.supplier_id || prod.supplierId || prod.supplier || null;
					}
					let handled = false;
					if (supId) {
						try {
							const sup = await apiClient.getOne("suppliers", supId).catch(() => null);
							if (sup) {
								supplierName = sup.name || sup.contact || String(sup.id || "");
								psupp.textContent = supplierName;
								const active = sup.active === 1 || sup.active === "1" || sup.active === true;
								el("#addStockSubmit").disabled = !active;
								handled = true;
							}
						} catch (e) {}
					}
					if (!handled) {
						const sname = await resolveSupplierNameForProductName(product);
						psupp.textContent = sname || "";
						await setAddStockSubmitStateBySupplierLabel(sname || "");
					}
				}
				const qty = el("#addStockQty");
				if (qty) qty.value = "";
				addModal.dataset.invId = invId;
				if (invId) {
					try {
						const item = await apiClient
							.getOne("inventory", invId)
							.catch(() => null);
						const sel = el("#addStockLocation");
						if (sel) {
							sel.innerHTML = '<option value="">(Select location)</option>';
							const locs = (await apiClient.getAll("locations")) || [];
							locs.forEach((l) => {
								const o = document.createElement("option");
								o.value = l.id;
								o.textContent = l.name || l.id;
								sel.appendChild(o);
							});
							if (item && item.location_id) sel.value = item.location_id;
						}
					} catch (e) {}
				}
				addModal.style.display = "flex";
			}
			return;
		}
		const tr = btn.closest("tr");
		if (!tr) return;
		if (btn.classList.contains("stock-in")) {
			const addModal = el("#addStockModal");
			if (!addModal) return;
			const invId = tr.dataset.id || "";
			addModal.dataset.invId = invId;
			const prodName = tr
				.querySelector('[data-field="product"]')
				.textContent.trim();
			el("#addStockProductNameDisplay").textContent = prodName || "";
			try {
				let supplierName = "";
				const item = await apiClient
					.getOne("inventory", invId)
					.catch(() => null);
				let supId =
					item && (item.supplier_id || item.supplierId || item.supplier)
						? item.supplier_id || item.supplierId || item.supplier
						: null;
				if (!supId) {
					const prod = await apiClient
						.getOne("products", item ? item.product_id : undefined)
						.catch(() => null);
					if (prod && (prod.supplier_id || prod.supplierId || prod.supplier))
						supId = prod.supplier_id || prod.supplierId || prod.supplier;
				}
				if (supId) {
					const sup = await apiClient
						.getOne("suppliers", supId)
						.catch(() => null);
					if (sup)
						supplierName = sup.name || sup.contact || String(sup.id || "");
				}
					el("#addStockSupplierDisplay").textContent = supplierName;
					// update submit enabled state based on supplier active status
					await setAddStockSubmitStateBySupplierLabel(supplierName || "");
			} catch (e) {
				console.warn("populate supplier (stock-in)", e);
				el("#addStockSupplierDisplay").textContent = "";
			}
			el("#addStockQty").value = "";
			try {
				const locs = (await apiClient.getAll("locations")) || [];
				const sel = el("#addStockLocation");
				if (sel) {
					sel.innerHTML = '<option value="">(Select location)</option>';
					locs.forEach((l) => {
						const o = document.createElement("option");
						o.value = l.id;
						o.textContent = l.name || l.id;
						sel.appendChild(o);
					});
					const item = await apiClient
						.getOne("inventory", invId)
						.catch(() => null);
					if (item && item.location_id) sel.value = item.location_id;
				}
			} catch (e) {
				console.warn("load locations", e);
			}
			addModal.style.display = "flex";
			return;
		}
	});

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
				const item = await apiClient.getOne("inventory", invId);
				if (!item) {
					setFormError("addStockFormError", "Inventory item not found");
					return;
				}
				const newQty = Number(item.quantity || 0) + qty;
				const payload = { quantity: newQty };
				if (expiry) {
					const sel = new Date(expiry);
					const now = new Date();
					const tomorrow = new Date(
						now.getFullYear(),
						now.getMonth(),
						now.getDate() + 1,
					);
					const selDateOnly = new Date(
						sel.getFullYear(),
						sel.getMonth(),
						sel.getDate(),
					);
					if (selDateOnly < tomorrow) {
						setFormError(
							"addStockFormError",
							"Expiry date must be at least tomorrow",
						);
						return;
					}
					payload.expiry_date = `${sel.getFullYear()}-${String(sel.getMonth() + 1).padStart(2, "0")}-${String(sel.getDate()).padStart(2, "0")}`;
				}
				if (location) payload.location_id = Number(location);
				await apiClient.update("inventory", invId, payload);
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
