const apiClient = {
	base: "/api",
	async getAll(r) {
		const res = await fetch(`${this.base}/${r}`);
		if (res.status === 401) {
			window.location.href = "/login.html";
			return [];
		}
		if (!res.ok) throw new Error(await res.text());
		return res.json();
	},
	async create(r, o) {
		const res = await fetch(`${this.base}/${r}`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(o),
		});
		if (res.status === 401) {
			window.location.href = "/login.html";
			return null;
		}
		if (!res.ok) {
			const txt = await res.text();
			try {
				const j = JSON.parse(txt);
				const errMsg =
					typeof j.error === "string"
						? j.error
						: j.error && j.error.message
							? j.error.message
							: typeof j.details === "string"
								? j.details
								: String(j.error) || txt;
				throw new Error(errMsg);
			} catch (e) {
				throw new Error(String(txt));
			}
		}
		return res.json();
	},
	async update(r, id, o) {
		const res = await fetch(`${this.base}/${r}/${id}`, {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(o),
		});
		if (res.status === 401) {
			window.location.href = "/login.html";
			return null;
		}
		if (!res.ok) {
			const txt = await res.text();
			try {
				const j = JSON.parse(txt);
				const errMsg =
					typeof j.error === "string"
						? j.error
						: j.error && j.error.message
							? j.error.message
							: typeof j.details === "string"
								? j.details
								: String(j.error) || txt;
				throw new Error(errMsg);
			} catch (e) {
				throw new Error(String(txt));
			}
		}
		return res.json();
	},
	async remove(r, id) {
		const res = await fetch(`${this.base}/${r}/${id}`, { method: "DELETE" });
		if (res.status === 401) {
			window.location.href = "/login.html";
			return null;
		}
		if (!res.ok) {
			const txt = await res.text();
			try {
				const j = JSON.parse(txt);
				const errMsg =
					typeof j.error === "string"
						? j.error
						: j.error && j.error.message
							? j.error.message
							: typeof j.details === "string"
								? j.details
								: String(j.error) || txt;
				throw new Error(errMsg);
			} catch (e) {
				throw new Error(String(txt));
			}
		}
		return res.json();
	},
};
window.apiClient = apiClient;

(function () {
	let selectedRow = null;
	let suppliersCache = [];
	const table = document.getElementById("supplierTable");
	const tbody = table?.querySelector("tbody");
	const btnEditSupplier =
		document.querySelector(".action-buttons .edit") ||
		document.getElementById("btnEditSupplier");
	const btnDeleteSupplier =
		document.querySelector(".action-buttons .delete") ||
		document.getElementById("btnDeleteSupplier");
	const btnViewSupplier =
		document.querySelector(".action-buttons .view") ||
		document.getElementById("btnViewSupplier");
	const btnToggleSupplier = document.getElementById("btnToggleSupplier");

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
				const parsed = JSON.parse(err.message);
				if (parsed && (parsed.error || parsed.details || parsed.message))
					return parsed.error || parsed.details || parsed.message;
			} catch (e) {}
			return err.message;
		}

		if (typeof err === "string") {
			try {
				const parsed = JSON.parse(err);
				if (parsed && (parsed.error || parsed.details || parsed.message))
					return parsed.error || parsed.details || parsed.message;
			} catch (e) {}
			return err;
		}

		if (typeof err === "object") {
			return err.error || err.message || err.details || JSON.stringify(err);
		}
		return String(err);
	}
	function clearAllFormErrors() {
		["addNameError", "editNameError"].forEach((id) => setFieldError(id, ""));
		setFormError("addFormError", "");
		setFormError("editFormError", "");
	}

	function normalizeSupplierName(name) {
		if (!name) return "";
		name = String(name).trim().replace(/\s+/g, " ");
		return name
			.split(" ")
			.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
			.join(" ");
	}

	async function loadSuppliers() {
		try {
			const items = (await apiClient.getAll("suppliers")) || [];
			suppliersCache = items;
			renderSuppliersTable(items);
		} catch (err) {
			console.error("loadSuppliers", err);
		}
	}

	function renderSuppliersTable(list) {
		if (!tbody) return;
		tbody.innerHTML = "";
		if (!list || list.length === 0) {
			tbody.innerHTML =
				'<tr><td colspan="6" style="text-align:center;padding:20px">No suppliers found</td></tr>';
			selectedRow = null;
			if (btnEditSupplier) btnEditSupplier.disabled = true;
			if (btnDeleteSupplier) btnDeleteSupplier.disabled = true;
			if (btnViewSupplier) btnViewSupplier.disabled = true;
			if (btnToggleSupplier) btnToggleSupplier.disabled = true;
			return;
		}
		list.forEach((su) => {
			const tr = document.createElement("tr");
			tr.dataset.id = su.id;
			const isActive = !(su.active === 0 || su.active === "0");
			const statusHtml = `<span class="status ${isActive ? "available" : "unavailable"}">${isActive ? "Active" : "Disabled"}</span>`;
			tr.innerHTML = `<td>${su.name}</td><td>${su.contact || ""}</td><td>${su.phone || ""}</td><td>${su.email || ""}</td><td>${su.address || ""}</td><td>${statusHtml}</td>`;
			tbody.appendChild(tr);
		});

		selectedRow = null;
		if (btnEditSupplier) btnEditSupplier.disabled = true;
		if (btnDeleteSupplier) btnDeleteSupplier.disabled = true;
		if (btnViewSupplier) btnViewSupplier.disabled = true;
		if (btnToggleSupplier) btnToggleSupplier.disabled = true;
	}

	function applySupplierSearch() {
		const term = (document.getElementById("searchSupplier")?.value || "")
			.toLowerCase()
			.trim();
		const statusFilter =
			document.getElementById("filterSupplierStatus")?.value || "all";
		let list = suppliersCache.slice();
		if (statusFilter && statusFilter !== "all") {
			if (statusFilter === "active")
				list = list.filter((s) => !(s.active === 0 || s.active === "0"));
			if (statusFilter === "disabled")
				list = list.filter((s) => s.active === 0 || s.active === "0");
		}
		if (term) {
			list = list.filter(
				(s) =>
					(s.name || "").toLowerCase().includes(term) ||
					(s.contact || "").toLowerCase().includes(term) ||
					(s.email || "").toLowerCase().includes(term),
			);
		}
		renderSuppliersTable(list);
	}

	const supplierSearchEl = document.getElementById("searchSupplier");
	const supplierSearchBtn = document.getElementById("searchSupplierBtn");
	supplierSearchEl?.addEventListener("keypress", (e) => {
		if (e.key === "Enter") applySupplierSearch();
	});
	supplierSearchBtn?.addEventListener("click", () => applySupplierSearch());
	document
		.getElementById("filterSupplierStatus")
		?.addEventListener("change", () => applySupplierSearch());

	table?.addEventListener("click", (e) => {
		const tr = e.target.closest("tr");
		if (!tr || tr.parentNode.tagName === "THEAD") return;
		tbody.querySelectorAll("tr").forEach((r) => r.classList.remove("selected"));
		tr.classList.add("selected");
		selectedRow = tr;
		if (btnEditSupplier) btnEditSupplier.disabled = false;
		if (btnDeleteSupplier) btnDeleteSupplier.disabled = false;
		if (btnViewSupplier) btnViewSupplier.disabled = false;
		if (btnToggleSupplier) {
			const id = tr.dataset.id;
			const supplier = suppliersCache.find((s) => String(s.id) === String(id));
			if (supplier) {
				btnToggleSupplier.disabled = false;
				btnToggleSupplier.textContent =
					supplier.active === 1 || supplier.active === "1"
						? "⛔ Disable"
						: "✅ Enable";
			} else {
				btnToggleSupplier.disabled = false;
				btnToggleSupplier.textContent = "⛔ Disable";
			}
		}
	});

	document
		.getElementById("addSupplierForm")
		?.addEventListener("submit", async (e) => {
			e.preventDefault();
			clearAllFormErrors();
			try {
				let name = document.getElementById("addName").value || "";
				name = normalizeSupplierName(name);
				const contact = (
					document.getElementById("addContact").value || ""
				).trim();
				const phone = (document.getElementById("addPhone").value || "").trim();
				const email = (document.getElementById("addEmail").value || "")
					.trim()
					.toLowerCase();
				const address = (
					document.getElementById("addAddress").value || ""
				).trim();
				if (!name) {
					setFieldError("addNameError", "Enter supplier name");
					return;
				}
				const dup = suppliersCache.find(
					(s) => (s.name || "").toLowerCase() === name.toLowerCase(),
				);
				if (dup) {
					setFieldError("addNameError", "Supplier name already exists");
					return;
				}
				const payload = { name, contact, phone, email, address };
				await apiClient.create("suppliers", payload);
				await loadSuppliers();
				e.target.reset();
				document.getElementById("addSupplierModal").style.display = "none";
			} catch (err) {
				const msg = getErrorMessage(err) || "Failed to add supplier";
				if (msg.toLowerCase().includes("supplier name"))
					setFieldError("addNameError", msg);
				else setFormError("addFormError", msg);
			}
		});

	document
		.getElementById("editSupplierForm")
		?.addEventListener("submit", async (e) => {
			e.preventDefault();
			clearAllFormErrors();
			try {
				if (!selectedRow) {
					setFormError("editFormError", "Select a supplier");
					return;
				}
				const id = selectedRow.dataset.id;
				let name = document.getElementById("editName").value || "";
				name = normalizeSupplierName(name);
				const contact = (
					document.getElementById("editContact").value || ""
				).trim();
				const phone = (document.getElementById("editPhone").value || "").trim();
				const email = (document.getElementById("editEmail").value || "")
					.trim()
					.toLowerCase();
				const address = (
					document.getElementById("editAddress").value || ""
				).trim();
				if (!name) {
					setFieldError("editNameError", "Enter supplier name");
					return;
				}
				const dup = suppliersCache.find(
					(s) =>
						(s.name || "").toLowerCase() === name.toLowerCase() &&
						String(s.id) !== String(id),
				);
				if (dup) {
					setFieldError("editNameError", "Supplier name already exists");
					return;
				}
				const payload = { name, contact, phone, email, address };
				await apiClient.update("suppliers", id, payload);
				await loadSuppliers();
				document.getElementById("editSupplierModal").style.display = "none";
			} catch (err) {
				const msg = getErrorMessage(err) || "Failed to update supplier";
				if (msg.toLowerCase().includes("supplier name"))
					setFieldError("editNameError", msg);
				else setFormError("editFormError", msg);
			}
		});

	window.openConfirmToggleModal = function (
		supplierId,
		supplierName,
		newActive,
	) {
		const m = document.getElementById("confirmToggleModal");
		if (!m) return;
		m.dataset.supplierId = supplierId;
		m.dataset.newActive = String(newActive);
		const textEl = document.getElementById("confirmToggleText");
		if (textEl)
			textEl.textContent = `Are you sure you want to ${newActive ? "enable" : "disable"} supplier "${supplierName}"?`;
		m.style.display = "flex";
	};
	window.closeConfirmToggleModal = function () {
		const m = document.getElementById("confirmToggleModal");
		if (!m) return;
		delete m.dataset.supplierId;
		delete m.dataset.newActive;
		m.style.display = "none";
	};
	document
		.getElementById("confirmToggleBtn")
		?.addEventListener("click", async () => {
			const m = document.getElementById("confirmToggleModal");
			if (!m) return;
			const id = m.dataset.supplierId;
			const newActive =
				m.dataset.newActive === "true" || m.dataset.newActive === "1";
			if (!id) return closeConfirmToggleModal();
			try {
				await apiClient.update("suppliers", id, { active: newActive ? 1 : 0 });
				closeConfirmToggleModal();
				await loadSuppliers();
			} catch (err) {
				const errEl =
					document.getElementById("addFormError") ||
					document.getElementById("editFormError");
				const msg = getErrorMessage(err) || "Failed to update supplier";
				if (errEl) {
					setFormError(errEl.id, msg);
				} else {
					console.error("Failed to update supplier:", err);
				}
				closeConfirmToggleModal();
			}
		});

	window.toggleSupplierActive = function () {
		if (!selectedRow) {
			setFormError("editFormError", "Select a supplier to toggle");
			return;
		}
		openPasswordModal(() => {
			const id = selectedRow.dataset.id;
			const supplier = suppliersCache.find((s) => String(s.id) === String(id));
			if (!supplier) {
				setFormError("editFormError", "Supplier not found");
				return;
			}
			const newActive = supplier.active === 1 || supplier.active === "1" ? 0 : 1;
			openConfirmToggleModal(id, supplier.name, newActive);
		});
	};


	window.confirmDeleteSupplier = async function () {
		try {
			setFormError("deleteFormError", "");
			setFormError("editFormError", "");
			if (!selectedRow) {
				setFormError("editFormError", "Select a supplier");
				return;
			}
			const id = selectedRow.dataset.id;
			await apiClient.remove("suppliers", id);
			selectedRow = null;
			await loadSuppliers();
			document.getElementById("deleteSupplierModal").style.display = "none";
		} catch (err) {
			const msg = getErrorMessage(err) || "Failed to delete supplier";

			if (msg.toLowerCase().includes("purchase")) {
				setFormError("deleteFormError", msg);
			} else {
				setFormError("editFormError", msg);
			}
		}
	};

	window.openAddSupplierModal = function () {
		openPasswordModal(() => {
			clearAllFormErrors();
			document.getElementById("addSupplierModal").style.display = "flex";
		});
	};

	window.closeAddSupplierModal = function () {
		document.getElementById("addSupplierModal").style.display = "none";
	};
	window.openEditSupplierModal = function () {
		if (!selectedRow) {
			setFormError("editFormError", "Select a supplier");
			return;
		}
		openPasswordModal(() => {
			clearAllFormErrors();
			const cells = selectedRow.children;
			document.getElementById("editName").value = cells[0].textContent.trim();
			document.getElementById("editContact").value = cells[1].textContent.trim();
			document.getElementById("editPhone").value = cells[2].textContent.trim();
			document.getElementById("editEmail").value = cells[3].textContent.trim();
			document.getElementById("editAddress").value = cells[4].textContent.trim();
			document.getElementById("editSupplierModal").style.display = "flex";
		});
	};

	window.closeEditSupplierModal = function () {
		document.getElementById("editSupplierModal").style.display = "none";
	};
	window.openDeleteSupplierModal = function () {
		if (!selectedRow) {
			setFormError("editFormError", "Select a supplier");
			return;
		}
		openPasswordModal(() => {
			const name = selectedRow.children[0].textContent;
			document.getElementById("deleteText").textContent = `Delete supplier "${name}"?`;
			document.getElementById("deleteSupplierModal").style.display = "flex";
		});
	};

	window.closeDeleteSupplierModal = function () {
		document.getElementById("deleteSupplierModal").style.display = "none";
	};

	window.openViewModal = async function () {
		if (!selectedRow) {
			setFormError("editFormError", "Select a supplier first");
			return;
		}
		const id = selectedRow.dataset.id;
		const modal = document.getElementById("viewModal");
		if (!modal) return;
		const tbodyView = document.querySelector("#viewTable tbody");
		tbodyView.innerHTML = '<tr><td colspan="4">Loading...</td></tr>';
		try {
			const purchases = (await apiClient.getAll("purchases")) || [];
			const rows = purchases.filter(
				(p) => String(p.supplier_id || p.supplier) === String(id),
			);
			if (rows.length === 0)
				tbodyView.innerHTML =
					'<tr><td colspan="4">No purchase history found</td></tr>';
			else
				tbodyView.innerHTML = rows
					.map(
						(r) =>
							`<tr><td>${new Date(r.date).toLocaleDateString()}</td><td>${r.item || r.product_name || ""}</td><td>${r.quantity || r.qty || ""}</td><td>${r.total || ""}</td></tr>`,
					)
					.join("");
		} catch (err) {
			tbodyView.innerHTML = '<tr><td colspan="4">Failed to load</td></tr>';
		}
		modal.style.display = "flex";
	};
	window.closeViewModal = function () {
		const m = document.getElementById("viewModal");
		if (m) m.style.display = "none";
	};

	window.addEventListener("click", (e) => {
		document.querySelectorAll(".modal").forEach((m) => {
			if (e.target === m) m.style.display = "none";
		});
	});

	document
		.getElementById("addName")
		?.addEventListener("input", () => setFieldError("addNameError", ""));
	document
		.getElementById("editName")
		?.addEventListener("input", () => setFieldError("editNameError", ""));

	document.addEventListener("DOMContentLoaded", loadSuppliers);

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
})();
