const apiClient = {
	base: "/api",
	async getAll(resource) {
		const r = await fetch(`${this.base}/${resource}`);
		if (r.status === 401) {
			window.location.href = "/login.html";
			return;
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
	async create(resource, obj) {
		const r = await fetch(`${this.base}/${resource}`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(obj),
		});
		if (r.status === 401) {
			window.location.href = "/login.html";
			return;
		}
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
			return;
		}
		if (!r.ok) throw new Error(await r.text());
		return r.json();
	},
	async remove(resource, id) {
		const r = await fetch(`${this.base}/${resource}/${id}`, {
			method: "DELETE",
		});
		if (r.status === 401) {
			window.location.href = "/login.html";
			return null;
		}
		if (r.status === 404) return null;
		if (!r.ok) throw new Error(await r.text());
		return r.json();
	},
	exportUrl(resource, format = "json") {
		return `${this.base}/${resource}/export?format=${encodeURIComponent(format)}`;
	},
};
apiClient.getMe = async function () {
	try {
		const r = await fetch("/api/auth/me");
		if (r.status === 401) return null;
		if (!r.ok) throw new Error(await r.text());
		const j = await r.json();
		this.currentUser = j.user;
		this.currentRole = j.role;
		return j;
	} catch (err) {
		console.warn("getMe failed", err);
		return null;
	}
};

window.apiClient = apiClient;

(async function () {
	try {
		await apiClient.getMe();
	} catch (e) {}
	window.__inventoryHelpers = {};
	async function populateSuppliers() {
		try {
			const suppliers = (await apiClient.getAll("suppliers")) || [];
			return suppliers;
		} catch (e) {
			console.warn(e);
			return [];
		}
	}
	async function populateProducts() {
		try {
			const prods = (await apiClient.getAll("products")) || [];
			return prods;
		} catch (e) {
			console.warn(e);
			return [];
		}
	}
	window.__inventoryHelpers.populateSuppliers = populateSuppliers;
	window.__inventoryHelpers.populateProducts = populateProducts;

	try {
		window.__inventoryHelpers._suppliers = await populateSuppliers();
		window.__inventoryHelpers._products = await populateProducts();
	} catch (e) {}
})();

(function () {
	function el(sel) {
		return document.querySelector(sel);
	}

	function setFieldError(id, msg) {
		const el = document.getElementById(id);
		if (!el) return;
		const text =
			msg && typeof msg === "object"
				? msg.message || JSON.stringify(msg)
				: msg || "";
		el.textContent = text;
	}
	function setFormError(id, msg) {
		const el = document.getElementById(id);
		if (!el) return;
		const text =
			msg && typeof msg === "object"
				? msg.message || JSON.stringify(msg)
				: msg || "";
		if (text) {
			el.textContent = text;
			el.classList.add("active");
		} else {
			el.textContent = "";
			el.classList.remove("active");
		}
	}
	function getErrorMessage(err) {
		if (!err) return "";
		if (err instanceof Error && err.message) {
			try {
				const p = JSON.parse(err.message);
				if (p && (p.error || p.details || p.message))
					return p.error || p.details || p.message;
			} catch (e) {}
			return err.message;
		}
		if (typeof err === "string") {
			try {
				const p = JSON.parse(err);
				if (p && (p.error || p.details || p.message))
					return p.error || p.details || p.message;
			} catch (e) {}
			return err;
		}
		if (typeof err === "object") {
			return err.error || err.message || err.details || JSON.stringify(err);
		}
		return String(err);
	}
	function clearInventoryFormErrors() {
		["addStockQtyError", "deductQtyError", "editReorderError"].forEach((id) =>
			setFieldError(id, ""),
		);
		setFormError("addStockFormError", "");
		setFormError("deductFormError", "");
		setFormError("editProductFormError", "");
	}

	window.onBakeryChange(["inventory", "products", "categories", "suppliers", "locations", "sales"], async changed => {
		const cache = window.__inventoryHelpers;
		if (changed.has("products")) cache._products = await cache.populateProducts();
		if (changed.has("suppliers")) cache._suppliers = await cache.populateSuppliers();
		if (changed.has("locations") || changed.has("categories")) {
			const filters = [el("#filterCategory"), el("#filterLocation")].filter(Boolean);
			const values = filters.map(select => select.value);
			await populateSelects();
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
			const products =
				(window.__inventoryHelpers && window.__inventoryHelpers._products) ||
				(await apiClient.getAll("products")) ||
				[];
			const suppliers =
				(window.__inventoryHelpers && window.__inventoryHelpers._suppliers) ||
				(await apiClient.getAll("suppliers")) ||
				[];

			const categories =
				(await apiClient.getAll("categories").catch(() => [])) || [];
			const catMap = {};
			categories.forEach((c) => {
				if (c && (c.id || c.name)) catMap[c.id || c.name] = c.name || c.id;
			});
			const prodMap = {};
			products.forEach((p) => (prodMap[p.id] = p));
			const supMap = {};
			suppliers.forEach((s) => (supMap[s.id] = s.name || s.contact || s.id));
			tbody.innerHTML = "";

			const term = (el("#inventorySearchInput")?.value || "")
				.toLowerCase()
				.trim();
			const filterCat = el("#filterCategory")?.value || "all";
			const filterLoc = el("#filterLocation")?.value || "all";
			const expiryEl = el("#filterExpiryDays");
			const filterExpiryDays =
				expiryEl && expiryEl.value !== "" ? Number(expiryEl.value) : null;
			const filtered = items.filter((it) => {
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

				if (filterExpiryDays !== null) {
					const expiry = it.expiry_date ? new Date(it.expiry_date) : null;
					if (!expiry || isNaN(expiry)) return false;
					const now = new Date();
					const msPerDay = 24 * 60 * 60 * 1000;
					const days = Math.ceil((expiry - now) / msPerDay);
					if (days > filterExpiryDays || days < 0) return false;
				}
				return true;
			});
			filtered.forEach((it) => {
				const tr = document.createElement("tr");
				tr.dataset.id = it.id || "";
				const qty = Number(it.quantity || 0);
				const reorder = Number(it.reorder_level);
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
						(prod.category_id && catMap[prod.category_id]) ||
						"";
				}
				if (!categoryLabel) categoryLabel = it.category || "";
				const categoryHtml = categoryLabel
					? escapeHtml(categoryLabel)
					: "<em>Uncategorized</em>";
				const supplierLabel = prod
					? prod.supplier || (prod.supplier_id ? supMap[prod.supplier_id] : "")
					: it.supplier || "";
				tr.innerHTML = `
					<td data-field="product">${escapeHtml(prodMap[it.product_id]?.name || it.product_name || "")}</td>
					<td data-field="category">${categoryHtml}</td>
					<td data-field="supplier">${escapeHtml(supplierLabel)}</td>
					<td data-field="quantity"><span class="quantity-display">${qty}</span></td>
					<td data-field="reorder">${reorder}</td>
					<td data-field="location">${escapeHtml(it.location || (prod && prod.location) || "")}</td>
					<td data-field="expiry">${it.expiry_date ? new Date(it.expiry_date).toLocaleDateString() : ""}</td>
					<td data-field="status"><span class="badge ${badgeClass}">${status}</span></td>
					<td><div class="action-buttons"><button class="btn btn-success btn-sm stock-in">Stock In</button><button class="btn btn-primary btn-sm edit-row">Edit</button></div></td>
				`;
				tbody.appendChild(tr);
			});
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
				const invId = r.dataset.id || "";
				const stock = r.querySelector(".quantity-display").textContent.trim();
				const reorder = r.children[4].textContent.trim();
				return `<div class="alert-item"><div class="alert-content"><strong>${escapeHtml(name)}</strong><p>Current Stock: ${escapeHtml(stock)} units | Restock Threshold: ${escapeHtml(reorder)} units</p></div><button class="btn btn-warning btn-sm add-stock-alert" data-product="${escapeAttr(name)}" data-inv-id="${escapeAttr(invId)}">+ Add Stock</button></div>`;
			})
			.join("");
		alerts.innerHTML = `<h3>Low-Stock Alerts</h3>${html}`;
	}

	function escapeHtml(s) {
		if (!s) return "";
		return String(s)
			.replaceAll("&", "&amp;")
			.replaceAll("<", "&lt;")
			.replaceAll(">", "&gt;");
	}
	function escapeAttr(s) {
		return String(s).replaceAll('"', "&quot;").replaceAll("'", "&#39;");
	}

	async function resolveSupplierNameForProductName(name) {
		if (!name) return "";
		try {
			const prods =
				(window.__inventoryHelpers && window.__inventoryHelpers._products) ||
				(await apiClient.getAll("products").catch(() => [])) ||
				[];
			const prod = prods.find(
				(p) => String(p.name || "").trim() === String(name || "").trim(),
			);
			if (!prod) return "";
			if (prod.supplier && typeof prod.supplier === "string")
				return prod.supplier;
			const supId = prod.supplier_id || prod.supplierId || prod.supplier;
			if (!supId) return "";
			const sups =
				(window.__inventoryHelpers && window.__inventoryHelpers._suppliers) ||
				(await apiClient.getAll("suppliers").catch(() => [])) ||
				[];
			const sup = sups.find((s) => String(s.id) === String(supId));
			if (sup) return sup.name || sup.contact || String(supId);
			try {
				const sup2 = await apiClient.getOne("suppliers", supId);
				if (sup2) return sup2.name || sup2.contact || String(supId);
			} catch (e) {}
			return String(supId || "");
		} catch (e) {
			return "";
		}

        
	}

	function formatMySQLDatetime(d) {
		if (!d) d = new Date();
		const dt = d instanceof Date ? d : new Date(d);
		const Y = dt.getFullYear();
		const M = String(dt.getMonth() + 1).padStart(2, "0");
		const D = String(dt.getDate()).padStart(2, "0");
		const h = String(dt.getHours()).padStart(2, "0");
		const m = String(dt.getMinutes()).padStart(2, "0");
		const s = String(dt.getSeconds()).padStart(2, "0");
		return `${Y}-${M}-${D} ${h}:${m}:${s}`;
	}

	function formatDateOnly(d) {
		if (!d) d = new Date();
		const dt = d instanceof Date ? d : new Date(d);
		const Y = dt.getFullYear();
		const M = String(dt.getMonth() + 1).padStart(2, "0");
		const D = String(dt.getDate()).padStart(2, "0");
		return `${Y}-${M}-${D}`;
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

	async function populateSelects() {
		try {
			const prods =
				(window.__inventoryHelpers && window.__inventoryHelpers._products) ||
				(await apiClient.getAll("products")) ||
				[];
			const sups =
				(window.__inventoryHelpers && window.__inventoryHelpers._suppliers) ||
				(await apiClient.getAll("suppliers")) ||
				[];
			const editSel = el("#editProductSelect");
			if (editSel) {
				editSel.innerHTML = '<option value="">-- Select Product --</option>';
				prods.forEach((p) => {
					const o = document.createElement("option");
					o.value = p.id;
					o.textContent = p.name;
					editSel.appendChild(o);
				});
			}
			const editSup = el("#editStockSupplier");
			if (editSup) {
				editSup.innerHTML = '<option value="">-- Select Supplier --</option>';
				sups.forEach((sp) => {
					const o = document.createElement("option");
					o.value = sp.id;
					o.textContent = sp.name;
					editSup.appendChild(o);
				});
			}

			try {
				let cats = (await apiClient.getAll("categories").catch(() => [])) || [];
				cats = cats
					.slice()
					.sort((a, b) =>
						String(a.name || a.id).localeCompare(String(b.name || b.id)),
					);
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
			} catch (e) {}

			const locSel = el("#filterLocation");
			if (locSel) {
				locSel.innerHTML = '<option value="all">All Locations</option>';
				try {
					const locs = (await apiClient.getAll("locations")) || [];
					const sorted = locs
						.slice()
						.sort((a, b) =>
							String(a.name || a.id).localeCompare(String(b.name || b.id)),
						);
					sorted.forEach((l) => {
						const o = document.createElement("option");
						o.value = l.id;
						o.textContent = l.name || l.id;
						locSel.appendChild(o);
					});
				} catch (e) {
					console.warn("populate locations", e);
				}
			}

			const createProdSel = el("#createInvProduct");
			const createLocSel = el("#createInvLocation");
			if (createProdSel || createLocSel) {
				try {
					const invRows = (await apiClient.getAll("inventory")) || [];
					const invProductIds = new Set(
						invRows.map((x) => String(x.product_id)),
					);
					const availableProds = prods.filter(
						(p) => !invProductIds.has(String(p.id)),
					);
					if (createProdSel) {
						createProdSel.innerHTML =
							'<option value="">-- Select Product --</option>';
						availableProds.forEach((p) => {
							const o = document.createElement("option");
							o.value = p.id;
							o.textContent = p.name;
							createProdSel.appendChild(o);
						});
					}
					if (createLocSel) {
						createLocSel.innerHTML =
							'<option value="">-- Select Location --</option>';
						const locs = (await apiClient.getAll("locations")) || [];
						locs.forEach((l) => {
							const o = document.createElement("option");
							o.value = l.id;
							o.textContent = l.name || l.id;
							createLocSel.appendChild(o);
						});
					}
				} catch (e) {
					console.warn("populate create-inv selects", e);
				}
			}
		} catch (e) {
			console.warn("populateSelects", e);
		}
	}

	document.addEventListener("DOMContentLoaded", () => {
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

		const manageBtn = el("#manageLocationsBtn");
		if (manageBtn)
			manageBtn.addEventListener("click", async () => {
				openLocationModal();
			});
	});

	window.openLocationModal = function () {
		const m = document.getElementById("manageLocationsModal");
		if (!m) return;
		m.style.display = "flex";
		loadLocations();
	};
	window.closeLocationModal = function () {
		const m = document.getElementById("manageLocationsModal");
		if (!m) return;
		m.style.display = "none";
	};

	async function loadLocations() {
		try {
			const rows = (await apiClient.getAll("locations")) || [];
			const tbody = document.querySelector("#locationsTable tbody");
			if (!tbody) return;
			tbody.innerHTML = "";
			rows.forEach((r) => {
				const tr = document.createElement("tr");
				tr.dataset.id = r.id;
				tr.innerHTML = `<td>${r.id}</td><td>${escapeHtml(r.name)}</td><td><button class="btn btn-sm edit-loc" data-id="${r.id}">Edit</button> <button class="btn btn-sm del-loc" data-id="${r.id}">Delete</button></td>`;
				tbody.appendChild(tr);
			});
		} catch (e) {
			console.warn("loadLocations", e);
		}
	}

	document
		.getElementById("addLocationForm")
		?.addEventListener("submit", async (e) => {
			e.preventDefault();
			const nameEl = el("#newLocationName");
			if (!nameEl) return;
			const name = (nameEl.value || "").trim();
			if (!name) {
				setFieldError("addLocationError", "Enter location name");
				return;
			}
			try {
				await apiClient.create("locations", { name });
				nameEl.value = "";
				setFieldError("addLocationError", "");
				await loadLocations();
				await populateSelects();
			} catch (err) {
				setFieldError(
					"addLocationError",
					getErrorMessage(err) || "Add location failed",
				);
			}
		});

	document.addEventListener("click", async (e) => {
		if (e.target && e.target.classList.contains("edit-loc")) {
			const id = e.target.dataset.id;
			const newName = prompt("Edit location name");
			if (!newName) return;
			try {
				await apiClient.update("locations", id, { name: newName });
				await loadLocations();
				await populateSelects();
			} catch (err) {
				alert(getErrorMessage(err) || "Update failed");
			}
		}
		if (e.target && e.target.classList.contains("del-loc")) {
			const id = e.target.dataset.id;
			if (!confirm("Delete location?")) return;
			try {
				await apiClient.remove("locations", id);
				await loadLocations();
				await populateSelects();
			} catch (err) {
				alert(getErrorMessage(err) || "Delete failed");
			}
		}
	});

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
						// fetch inventory item to get supplier id directly from DB
						try {
							const item = await apiClient.getOne("inventory", invId).catch(() => null);
							if (item) supId = item.supplier_id || item.supplierId || item.supplier || null;
						} catch (e) {}
					}
					if (!supId) {
						// fallback: try to resolve supplier from product record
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
								// done — skip fallback
								handled = true;
							}
						} catch (e) {}
					}
					// fallback: resolve name and use helper (may use cached list)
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
					} catch (e) {
						
					}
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
			const supplierEl = tr.querySelector('[data-field="supplier"]');
			const supplier = supplierEl ? supplierEl.textContent.trim() : "";
			el("#addStockProductNameDisplay").textContent = prodName || "";
			if (supplier) el("#addStockSupplierDisplay").textContent = supplier;
			else {
				const sname = await resolveSupplierNameForProductName(prodName);
				el("#addStockSupplierDisplay").textContent = sname || "";
				await setAddStockSubmitStateBySupplierLabel(sname || "");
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
					if (item && item.location_id) {
						sel.value = item.location_id;
					}
				}
			} catch (e) {
				console.warn("load locations", e);
			}
			addModal.style.display = "flex";
			return;
		}
		if (btn.classList.contains("edit-row")) {
			const edit = el("#editProductModal");
			if (!edit) return;
			const reorder = tr
				.querySelector('[data-field="reorder"]')
				.textContent.trim();
			const invId = tr.dataset.id || "";
			const input = edit.querySelector("#editReorderLevel");
			if (input) input.value = Number(reorder) || 0;
			edit.dataset.invId = invId;
			edit.style.display = "flex";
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
					setFieldError("addStockQtyError", "Enter valid quantity");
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
					payload.expiry_date = formatDateOnly(sel);
				} else {
				}
				if (location) payload.location_id = Number(location);
				await apiClient.update("inventory", invId, payload);
				modal.querySelector("form").reset();
				modal.style.display = "none";
				await renderInventoryTable();
			} catch (err) {
				setFormError(
					"addStockFormError",
					getErrorMessage(err) || "Add stock failed",
				);
			}
		});

	document
		.querySelector("#editProductModal form")
		?.addEventListener("submit", async (e) => {
			e.preventDefault();
			try {
				const modal = el("#editProductModal");
				const invId = modal.dataset.invId;
				if (!invId) {
					setFormError("editProductFormError", "No item selected");
					return;
				}
				const reorder =
					Number(modal.querySelector("#editReorderLevel").value) || 0;
				const payload = {
					reorder_level: reorder,
				};
				await apiClient.update("inventory", invId, payload);
				modal.style.display = "none";
				await renderInventoryTable();
			} catch (err) {
				setFormError(
					"editProductFormError",
					getErrorMessage(err) || "Save failed",
				);
			}
		});

	function getTableData() {
		const headers = Array.from(document.querySelectorAll("thead th")).map(
			(th) => th.textContent.trim(),
		);
		const rows = Array.from(document.querySelectorAll("tbody tr")).map((tr) =>
			Array.from(tr.children)
				.slice(0, 6)
				.map((td) => td.textContent.trim()),
		);
		return { headers, rows };
	}
	function downloadFile(data, filename, type) {
		const blob = new Blob([data], { type });
		const link = document.createElement("a");
		link.href = URL.createObjectURL(blob);
		link.download = filename;
		link.click();
		URL.revokeObjectURL(link.href);
	}

	document
		.querySelector("#createInventoryBtn")
		?.addEventListener("click", async () => {
			const modal = el("#createInventoryModal");
			if (!modal) return;

			await populateSelects();
			modal.style.display = "flex";
		});

	document.addEventListener("click", (e) => {
		if (
			e.target.matches(".modal .close-btn") ||
			(e.target.matches(".modal .btn-danger") && e.target.closest(".modal"))
		) {
			const modal = e.target.closest(".modal");
			if (modal) modal.style.display = "none";
		}
		if (e.target === document.querySelector("body")) {
		}
	});

	document
		.getElementById("createInventoryForm")
		?.addEventListener("submit", async (e) => {
			e.preventDefault();
			try {
				const productId = Number(el("#createInvProduct").value || 0);
				const locationId = Number(el("#createInvLocation").value || 0);
				const qty = Number(el("#createInvQty").value) || 0;
				const reorder = Number(el("#createInvReorder").value) || 0;
				const expiry = el("#createInvExpiry")?.value || undefined;
				if (!productId || !locationId) {
					setFormError("createInvError", "Product and Location are required");
					return;
				}
				const payload = {
					product_id: productId,
					location_id: locationId,
					quantity: qty,
					reorder_level: reorder,
				};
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
							"createInvError",
							"Expiry date must be at least tomorrow",
						);
						return;
					}
					payload.expiry_date = formatDateOnly(sel);
				} else {
				}
				await apiClient.create("inventory", payload);
				el("#createInventoryModal").style.display = "none";
				await populateSelects();
				await renderInventoryTable();
			} catch (err) {
				setFormError(
					"createInvError",
					getErrorMessage(err) || "Create inventory failed",
				);
			}
		});

	document.addEventListener("DOMContentLoaded", async () => {
		await populateSelects();
		await renderInventoryTable();

		try {
			const now = new Date();
			const dEl = el("#currentDate");
			if (dEl) dEl.textContent = now.toLocaleString();

			const meRaw = apiClient.currentUser || (await apiClient.getMe());

			const meUser = meRaw && meRaw.user ? meRaw.user : meRaw;
			if (meUser) {
				const mn = el("#managerName");
				if (mn)
					mn.textContent =
						meUser.fullName || meUser.name || meUser.username || "";
			}
		} catch (e) {}
	});
})();
