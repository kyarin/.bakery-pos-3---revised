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

	const renderInventoryTable = window.renderStockGroups;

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

	function formatDateOnly(d) {
		if (!d) d = new Date();
		const dt = d instanceof Date ? d : new Date(d);
		const Y = dt.getFullYear();
		const M = String(dt.getMonth() + 1).padStart(2, "0");
		const D = String(dt.getDate()).padStart(2, "0");
		return `${Y}-${M}-${D}`;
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
		const tr = btn.closest("tr");
		if (!tr) return;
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
