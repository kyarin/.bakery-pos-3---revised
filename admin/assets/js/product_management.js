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

window.apiClient = apiClient;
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

(async function () {
	try {
		await apiClient.getMe();
	} catch (e) {}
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
	function clearProductFormErrors() {
		["addSkuError", "addNameError", "editSkuError", "editNameError"].forEach(
			(id) => setFieldError(id, ""),
		);
		setFormError("addFormError", "");
		setFormError("editFormError", "");
		setFormError("deleteFormError", "");
		setFormError("categoryFormError", "");
	}
	const table = el("#productTable tbody");
	let selectedId = null;
	const btnEditAction = el(".action-buttons .edit") || el("#btnEditProduct");
	const btnDeleteAction =
		el(".action-buttons .delete") || el("#btnDeleteProduct");
	const suppliersSelAdd = el("#addSupplier");
	const suppliersSelEdit = el("#editSupplier");
	const categorySelAdd = el("#addCategory");
	const categorySelEdit = el("#editCategory");
	const addForm = el("#addForm");
	const editForm = el("#editForm");
	if (!table || !addForm) return;

	let categoriesCache = [];

	async function loadCategories() {
		try {
			const cats = (await apiClient.getAll("categories")) || [];
			categoriesCache = cats;

			[categorySelAdd, categorySelEdit].forEach((sel) => {
				if (!sel) return;

				sel.innerHTML = '<option value="">-- Select Category --</option>';
				cats
					.sort((a, b) => a.name.localeCompare(b.name))
					.forEach((c) => {
						const o = document.createElement("option");
						o.value = c.id || c.name;
						o.textContent = c.name || c.id;
						sel.appendChild(o);
					});
			});

			const filterSel = el("#filterCategory");
			if (filterSel) {
				filterSel.innerHTML = '<option value="all">All Categories</option>';
				cats.forEach((c) => {
					const o = document.createElement("option");
					o.value = c.id;
					o.textContent = c.name;
					filterSel.appendChild(o);
				});
			}

			const catTableBody = el("#categoryTable tbody");
			if (catTableBody) {
				catTableBody.innerHTML = "";
				cats.forEach((c) => {
					const tr = document.createElement("tr");
					tr.dataset.id = c.id;
					tr.innerHTML = `<td>${c.id}</td><td>${c.name}</td><td><button class='btn btn-sm edit-cat' data-id='${c.id}'>Edit</button> <button class='btn btn-sm del-cat' data-id='${c.id}'>Delete</button></td>`;
					catTableBody.appendChild(tr);
				});
			}
		} catch (err) {
			console.warn("loadCategories", err);
		}
	}

	async function loadSuppliers() {
		try {
			const suppliers = (await apiClient.getAll("suppliers")) || [];
			[suppliersSelAdd, suppliersSelEdit].forEach((sel) => {
				if (!sel) return;
				sel.innerHTML = '<option value="">-- Select Supplier --</option>';
				suppliers.forEach((s) => {
					const o = document.createElement("option");
					o.value = s.id;
					o.textContent = s.name || s.contact || s.id;

					if (
						typeof s.active !== "undefined" &&
						(s.active === 0 || s.active === "0")
					) {
						o.disabled = true;
						o.textContent = `${o.textContent} (Disabled)`;
					}
					sel.appendChild(o);
				});
			});

			window.__product_suppliers = suppliers;
		} catch (e) {
			console.warn("loadSuppliers", e);
		}
	}

	async function loadProducts() {
		try {
			const products = (await apiClient.getAll("products")) || [];

			if (categoriesCache.length === 0) await loadCategories();

			const suppliers =
				window.__product_suppliers ||
				(await apiClient.getAll("suppliers")) ||
				[];
			const supMap = {};
			suppliers.forEach((s) => (supMap[s.id] = s.name || s.contact || s.id));
			const catMap = {};
			categoriesCache.forEach((c) => {
				catMap[c.id] = c.name;
				catMap[c.name] = c.name;
			});
			table.innerHTML = "";
			productsCache = products;
			products.forEach((p) => {
				const tr = document.createElement("tr");
				tr.dataset.id = p.id;
				const catLabel =
					catMap[p.category] ||
					catMap[p.category_id] ||
					p.category ||
					p.category_id ||
					"";
				const supplierLabel =
					p.supplier_id && supMap[p.supplier_id]
						? supMap[p.supplier_id]
						: p.supplier || "";
				const statusLabel = p.status || "Active";

				tr.innerHTML = `<td>${p.sku || p.id}</td><td>${p.name || ""}</td><td>${catLabel}</td><td>${p.price || ""}</td><td>${supplierLabel}</td><td>${'<span class="status ' + (statusLabel.toLowerCase() === "active" ? "active" : "inactive") + '">' + statusLabel + "</span>"}</td>`;
				table.appendChild(tr);
			});

			selectedId = null;
			Array.from(table.querySelectorAll("tr.selected")).forEach((r) =>
				r.classList.remove("selected"),
			);
			if (btnEditAction) btnEditAction.disabled = true;
			if (btnDeleteAction) btnDeleteAction.disabled = true;
		} catch (e) {
			console.warn("loadProducts failed", e);
		}
	}

	let productsCache = [];
	function renderProductRows(list) {
		table.innerHTML = "";
		list.forEach((p) => {
			const tr = document.createElement("tr");
			tr.dataset.id = p.id;
			const catLabel =
				categoriesCache.find((c) => c.id == p.category_id)?.name ||
				p.category ||
				"";
			const supplierLabel =
				(window.__product_suppliers || []).find((s) => s.id == p.supplier_id)
					?.name ||
				p.supplier ||
				"";
			const statusLabel = p.status || "Active";

			tr.innerHTML = `<td>${p.sku || p.id}</td><td>${p.name || ""}</td><td>${catLabel}</td><td>${p.price || ""}</td><td>${supplierLabel}</td><td>${'<span class="status ' + (statusLabel.toLowerCase() === "active" ? "active" : "inactive") + '">' + statusLabel + "</span>"}</td>`;
			table.appendChild(tr);
		});

		selectedId = null;
		Array.from(table.querySelectorAll("tr.selected")).forEach((r) =>
			r.classList.remove("selected"),
		);
		if (btnEditAction) btnEditAction.disabled = true;
		if (btnDeleteAction) btnDeleteAction.disabled = true;
	}

	function applyProductFilters() {
		const term = (el("#searchProduct")?.value || "").toLowerCase().trim();
		const cat = el("#filterCategory")?.value || "all";
		const status = el("#filterStatus")?.value || "all";
		let list = productsCache.slice();
		if (cat && cat !== "all") {
			list = list.filter(
				(p) =>
					String(p.category_id) === String(cat) ||
					(p.category || "").toLowerCase() === String(cat).toLowerCase(),
			);
		}
		if (status && status !== "all") {
			list = list.filter(
				(p) => (p.status || "").toLowerCase() === String(status).toLowerCase(),
			);
		}
		if (term) {
			list = list.filter(
				(p) =>
					(p.name || "").toLowerCase().includes(term) ||
					String(p.id).toLowerCase().includes(term) ||
					(p.sku || "").toLowerCase().includes(term) ||
					(p.supplier || "").toLowerCase().includes(term),
			);
		}
		renderProductRows(list);
	}

	const searchInputEl = document.getElementById("searchProduct");
	const searchBtnEl = document.getElementById("searchProductBtn");
	searchInputEl?.addEventListener("keypress", (e) => {
		if (e.key === "Enter") applyProductFilters();
	});
	searchBtnEl?.addEventListener("click", () => {
		applyProductFilters();
	});

	window.openCategoryModal = function () {
		const m = document.getElementById("categoryModal");
		if (!m) return;
		m.style.display = "flex";
		loadCategories();
	};
	window.closeCategoryModal = function () {
		const m = document.getElementById("categoryModal");
		if (!m) return;
		m.style.display = "none";
	};

	document.addEventListener("click", async (e) => {
		// ADD CATEGORY
		if (e.target && e.target.id === "addCategoryBtn") {
			openPasswordModal(async () => {
				const nameEl = el("#newCategoryName");
				if (!nameEl) return;
				const name = (nameEl.value || "").trim();
				if (!name) {
					setFormError("categoryFormError", "Enter category name");
					return;
				}
				try {
					await apiClient.create("categories", { name });
					nameEl.value = "";
					setFormError("categoryFormError", "");
					await loadCategories();
					await loadProducts();
				} catch (err) {
					setFormError(
						"categoryFormError",
						getErrorMessage(err) || "Add category failed"
					);
				}
			});
		}

		// EDIT CATEGORY
		if (e.target && e.target.classList.contains("edit-cat")) {
			openPasswordModal(async () => {
				const id = e.target.dataset.id;
				const newName = prompt("Edit category name");
				if (!newName) return;
				try {
					await apiClient.update("categories", id, { name: newName });
					setFormError("categoryFormError", "");
					await loadCategories();
					await loadProducts();
				} catch (err) {
					setFormError(
						"categoryFormError",
						getErrorMessage(err) || "Edit failed"
					);
				}
			});
		}

		// DELETE CATEGORY
		if (e.target && e.target.classList.contains("del-cat")) {
			openPasswordModal(async () => {
				const id = e.target.dataset.id;
				if (!confirm("Delete category?")) return;
				try {
					await apiClient.remove("categories", id);
					setFormError("categoryFormError", "");
					await loadCategories();
					await loadProducts();
				} catch (err) {
					setFormError(
						"categoryFormError",
						getErrorMessage(err) || "Delete failed"
					);
				}
			});
		}
	});


	table.addEventListener("click", (ev) => {
		const tr = ev.target.closest("tr");
		if (!tr) return;
		const id = tr.dataset.id;
		if (!id) return;

		Array.from(table.querySelectorAll("tr.selected")).forEach((r) =>
			r.classList.remove("selected"),
		);
		tr.classList.add("selected");
		if (btnEditAction) btnEditAction.disabled = false;
		if (btnDeleteAction) btnDeleteAction.disabled = false;
		(async () => {
			try {
				const p = await apiClient.getOne("products", id);
				if (!p) return;
				el("#editSku") && (el("#editSku").value = p.sku || "");
				el("#editName").value = p.name || "";
				el("#editCategory").value = p.category || p.category_id || "";
				el("#editPrice").value = p.price || "";
				if (el("#editSupplier"))
					el("#editSupplier").value = p.supplier_id || p.supplier || "";
				el("#editStatus").value = p.status || "Active";
				editForm.dataset.editId = id;
				selectedId = id;
			} catch (e) {
				console.warn(e);
			}
		})();
	});

	window.openAddModal = function () {
		const m = document.getElementById("addModal");
		if (!m) return;
		clearProductFormErrors();
		m.style.display = "flex";
		document.getElementById("addForm").reset();
	};
	window.closeAddModal = function () {
		const m = document.getElementById("addModal");
		if (!m) return;
		m.style.display = "none";
	};

	window.openEditModal = function () {
		const id = editForm.dataset.editId || selectedId;
		if (!id) {
			setFormError(
				"editFormError",
				"Select a product row first (click a row).",
			);
			return;
		}
		clearProductFormErrors();
		const m = document.getElementById("editModal");
		if (!m) return;
		m.style.display = "flex";
	};
	window.closeEditModal = function () {
		const m = document.getElementById("editModal");
		if (!m) return;
		m.style.display = "none";
	};

	window.openDeleteModal = function () {
		const id = editForm.dataset.editId || selectedId;
		if (!id) {
			setFormError(
				"deleteFormError",
				"Select a product row first (click a row).",
			);
			return;
		}
		const m = document.getElementById("deleteModal");
		const text = document.getElementById("deleteText");
		const row = document.querySelector(
			`#productTable tbody tr[data-id="${id}"]`,
		);
		if (text && row)
			text.textContent = `Delete product "${row.children[1].textContent.trim()}"?`;
		if (!m) return;
		setFormError("deleteFormError", "");
		m.style.display = "flex";
	};
	window.closeDeleteModal = function () {
		const m = document.getElementById("deleteModal");
		if (!m) return;
		m.style.display = "none";
	};

	window.confirmDelete = function () {
		openPasswordModal(() => doDeleteProduct());
	};	

	async function doDeleteProduct() {
		const id = editForm.dataset.editId || selectedId;
		if (!id) return setFormError("deleteFormError", "No product selected.");

		try {
			await apiClient.remove("products", id);
			await loadProducts();
			closeDeleteModal();
		} catch (err) {
			setFormError("deleteFormError", getErrorMessage(err));
		}
	}


	addForm.addEventListener("submit", (e) => {
		e.preventDefault();
		openPasswordModal(() => doAddProduct());
	});

	async function doAddProduct() {
		clearProductFormErrors();

		const sku = el("#addSku") ? el("#addSku").value.trim() : undefined;
		const name = el("#addName").value.trim();
		const categoryVal = el("#addCategory").value;
		const price = el("#addPrice").value;
		const supplier = el("#addSupplier").value;
		const status = el("#addStatus").value;

		if (sku) {
			const dup = productsCache.find(
				p => p.sku && String(p.sku).toLowerCase() === sku.toLowerCase()
			);
			if (dup) return setFieldError("addSkuError", "SKU already exists");
		}

		if (name) {
			const dupName = productsCache.find(
				p => p.name.toLowerCase() === name.toLowerCase()
			);
			if (dupName) return setFieldError("addNameError", "Product name already exists");
		}

		const payload = { name, price, status };
		if (sku) payload.sku = sku;
		if (supplier) payload.supplier_id = supplier;

		if (categoryVal) {
			const match = categoriesCache.find(
				c => String(c.id) === categoryVal || c.name === categoryVal
			);
			payload.category_id = match?.id || categoryVal;
		}

		try {
			await apiClient.create("products", payload);
			await loadProducts();
			addForm.reset();
			closeAddModal();
		} catch (err) {
			setFormError("addFormError", getErrorMessage(err));
		}
	}


	editForm.addEventListener("submit", (e) => {
		e.preventDefault();
		openPasswordModal(() => doEditProduct());
	});


	async function doEditProduct() {
		const id = editForm.dataset.editId;

		if (!id) return setFormError("editFormError", "No product selected.");
		clearProductFormErrors();

		const sku = el("#editSku")?.value.trim();
		const name = el("#editName").value.trim();
		const categoryVal = el("#editCategory").value;
		const price = el("#editPrice").value;
		const supplier = el("#editSupplier").value;
		const status = el("#editStatus").value;

		if (sku) {
			const dup = productsCache.find(p =>
				p.sku?.toLowerCase() === sku.toLowerCase() && String(p.id) !== id
			);
			if (dup) return setFieldError("editSkuError", "SKU already exists");
		}

		if (name) {
			const dupName = productsCache.find(p =>
				p.name?.toLowerCase() === name.toLowerCase() && String(p.id) !== id
			);
			if (dupName) return setFieldError("editNameError", "Product name already exists");
		}

		const payload = { name, price, status };
		if (sku) payload.sku = sku;
		if (supplier) payload.supplier_id = supplier;

		if (categoryVal) {
			const match = categoriesCache.find(
				c => String(c.id) === categoryVal || c.name === categoryVal
			);
			payload.category_id = match?.id || categoryVal;
		}

		try {
			await apiClient.update("products", id, payload);
			await loadProducts();
			closeEditModal();
		} catch (err) {
			setFormError("editFormError", getErrorMessage(err));
		}
	}

	let passwordCallback = null;

	window.openPasswordModal = function (callback) {
		passwordCallback = callback;
		document.getElementById("adminPasswordInput").value = "";
		document.getElementById("adminPasswordError").textContent = "";
		document.getElementById("passwordConfirmModal").style.display = "flex";
	};

	window.closePasswordModal = function () {
		document.getElementById("passwordConfirmModal").style.display = "none";
	};

	window.confirmAdminPassword = function () {
		const input = document.getElementById("adminPasswordInput").value.trim();
		const err = document.getElementById("adminPasswordError");

		if (input !== "admin123") {
			err.textContent = "Incorrect admin password.";
			return;
		}

		err.textContent = "";
		closePasswordModal();

		if (typeof passwordCallback === "function") {
			passwordCallback();
			passwordCallback = null;
		}
	};

	window.onBakeryChange(["products", "categories", "suppliers"], async changed => {
		if (changed.has("categories")) {
			const filter = el("#filterCategory");
			const category = filter?.value;
			await loadCategories();
			if (filter && Array.from(filter.options).some(o => o.value === category)) filter.value = category;
		}
		if (changed.has("suppliers")) await loadSuppliers();
		await loadProducts();
		applyProductFilters();
	});

	await loadSuppliers();
	await loadProducts();
})();
