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
		if (!res.ok) throw new Error(await res.text());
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
		if (!res.ok) throw new Error(await res.text());
		return res.json();
	},
	async remove(r, id) {
		const res = await fetch(`${this.base}/${r}/${id}`, { method: "DELETE" });
		if (res.status === 401) {
			window.location.href = "/login.html";
			return null;
		}
		if (!res.ok) throw new Error(await res.text());
		return res.json();
	},
};
window.apiClient = apiClient;

(function () {
	let usersData = [];
	let currentUserId = null;
	let currentPasswordUserId = null;
	let pendingDeleteUserId = null;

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
	function clearUserFormErrors() {
		[
			"addFullNameError",
			"editFullNameError",
			"addUsernameError",
			"editUsernameError",
			"addPasswordError",
			"editPasswordError",
			"newPasswordError",
			"confirmPasswordError",
		].forEach((id) => setFieldError(id, ""));
		[
			"addUserFormError",
			"editUserFormError",
			"passwordFormError",
			"deleteUserFormError",
		].forEach((id) => setFormError(id, ""));
	}

	function getInitials(fullName) {
		if (!fullName) return "";
		const names = fullName.split(" ");
		if (names.length >= 2)
			return (names[0][0] + names[names.length - 1][0]).toUpperCase();
		return fullName.substring(0, 2).toUpperCase();
	}
	function formatLastLogin(dateString) {
		if (!dateString) return "-";
		const date = new Date(dateString);
		return date.toLocaleString("en-US", {
			year: "numeric",
			month: "short",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
		});
	}

	function escapeHtml(s) {
		if (s === null || s === undefined) return "";
		return String(s)
			.replaceAll("&", "&amp;")
			.replaceAll("<", "&lt;")
			.replaceAll(">", "&gt;")
			.replaceAll('"', "&quot;")
			.replaceAll("'", "&#39;");
	}

	async function loadUsers() {
		try {
			const res = await apiClient.getAll("users");

			if (Array.isArray(res)) usersData = res;
			else if (res && Array.isArray(res.users)) usersData = res.users;
			else if (res && Array.isArray(res.data)) usersData = res.data;
			else usersData = [];
			window.searchUsers();
			await updateStatistics();
		} catch (err) {
			console.error("loadUsers", err);
		}
	}

	function renderUsersTable(users = usersData) {
		const tbody = document.getElementById("usersTableBody");
		if (!tbody) return;
		tbody.innerHTML = "";
		if ((users || []).length === 0) {
			tbody.innerHTML =
				'<tr><td colspan="5" style="text-align:center;padding:30px">No users found</td></tr>';
			return;
		}
		users.forEach((user) => {
			const row = document.createElement("tr");
			const roleBadge =
				user.role === "admin"
					? "badge-manager"
					: user.role === "manager"
						? "badge-manager"
						: "badge-worker";
			const roleText =
				(user.role || "").charAt(0).toUpperCase() + (user.role || "").slice(1);
			const isLocked =
				user.locked === 1 || user.locked === "1" || user.locked === true;
			const statusLabel = isLocked ? "Inactive" : "Active";
			const statusClass = isLocked ? "badge-danger" : "badge-success";

			row.innerHTML = `
				<td><span>${escapeHtml(user.fullName || user.username || "")}</span></td>
				<td>${escapeHtml(user.username || "")}</td>
				<td><span class="badge ${roleBadge}">${escapeHtml(roleText)}</span></td>
				<td><span class="badge ${statusClass}">${escapeHtml(statusLabel)}</span></td>
				<td>
					<div class="action-buttons">
						<button class="btn btn-primary btn-sm" onclick="openEditUser(${user.id})">✏️ Edit</button>
						<button class="btn btn-warning btn-sm" onclick="openResetPassword(${user.id})">🔒 Reset</button>
						<button class="btn btn-danger btn-sm" onclick="deleteUser(${user.id})">🗑️ Delete</button>
					</div>
				</td>
			`;
			tbody.appendChild(row);
		});
	}

	async function updateStatistics() {
		const totalUsers = usersData.length;
		const admins = usersData.filter(
			(u) => String(u.role || "").toLowerCase() === "admin",
		).length;
		const managers = usersData.filter(
			(u) => String(u.role || "").toLowerCase() === "manager",
		).length;
		const workers = usersData.filter(
			(u) => String(u.role || "").toLowerCase() === "worker",
		).length;
		const totalEl = document.getElementById("totalUsersValue");
		if (totalEl) totalEl.textContent = totalUsers;
		const adminsEl = document.getElementById("adminsValue");
		if (adminsEl) adminsEl.textContent = admins;
		const managersEl = document.getElementById("managersValue");
		if (managersEl) managersEl.textContent = managers;
		const workersEl = document.getElementById("workersValue");
		if (workersEl) workersEl.textContent = workers;
	}

	
	window.openAddUserModal = function () {
		openPasswordModal(() => {
			clearUserFormErrors();
			const modal = document.getElementById("addUserModal");
			const form = document.getElementById("addUserForm");
			form.reset();
			const pwd = document.getElementById("addPassword");
			if (pwd) pwd.required = true;
			if (modal) modal.classList.add("active");
		});
	};

	window.closeAddUserModal = function () {
		const modal = document.getElementById("addUserModal");
		if (modal) modal.classList.remove("active");
		document.getElementById("addUserForm")?.reset();
	};
	document
		.getElementById("addUserForm")
		?.addEventListener("submit", async (e) => {
			e.preventDefault();
			clearUserFormErrors();
			const formData = {
				fullName: document.getElementById("addFullName").value.trim(),
				username: document.getElementById("addUserUsername").value.trim(),
				password: document.getElementById("addPassword").value,
				role: document.getElementById("addRole").value,
				status: document.getElementById("addStatus").value,
			};
			let hasErr = false;
			if (!formData.fullName) {
				setFieldError("addFullNameError", "Enter full name");
				hasErr = true;
			}
			if (!formData.username) {
				setFieldError("addUsernameError", "Enter username");
				hasErr = true;
			}
			if (!formData.role) {
				setFormError("addUserFormError", "Select a role");
				hasErr = true;
			}
			if (!formData.status) {
				setFormError("addUserFormError", "Select a status");
				hasErr = true;
			}
			if (hasErr) return;
			try {
				if (!formData.password) {
					setFieldError("addPasswordError", "Password required for new user");
					return;
				}
				const lockedVal = formData.status === "active" ? 0 : 1;
				const payload = {
					fullName: formData.fullName,
					username: formData.username,
					password: formData.password,
					role: formData.role,
					locked: lockedVal,
					lastLogin: new Date().toISOString(),
				};
				await apiClient.create("users", payload);
				await loadUsers();
				closeAddUserModal();
			} catch (err) {
				setFormError("addUserFormError", getErrorMessage(err) || "Save failed");
			}
		});

	
	window.openEditUser = function (userId) {
		openPasswordModal(() => {
			currentUserId = userId;
			clearUserFormErrors();
			const user = usersData.find((u) => u.id === userId);
			if (!user) return;
			document.getElementById("editUserId").value = userId;
			document.getElementById("editFullName").value = user.fullName || "";
			document.getElementById("editUserUsername").value = user.username || "";
			document.getElementById("editPassword").value = "";
			document.getElementById("editRole").value = user.role || "";
			const isLocked = user.locked === 1 || user.locked === "1" || user.locked === true;
			const statusEl = document.getElementById("editStatus");
			if (statusEl) statusEl.value = isLocked ? "inactive" : "active";
			const pwd = document.getElementById("editPassword");
			if (pwd) pwd.required = false;
			const modal = document.getElementById("editUserModal");
			if (modal) modal.classList.add("active");
		});
	};

	window.closeEditUserModal = function () {
		const modal = document.getElementById("editUserModal");
		if (modal) modal.classList.remove("active");
		currentUserId = null;
		document.getElementById("editUserForm")?.reset();
	};
	document
		.getElementById("editUserForm")
		?.addEventListener("submit", async (e) => {
			e.preventDefault();
			clearUserFormErrors();
			const id = document.getElementById("editUserId").value || currentUserId;
			const formData = {
				fullName: document.getElementById("editFullName").value.trim(),
				username: document.getElementById("editUserUsername").value.trim(),
				password: document.getElementById("editPassword").value,
				role: document.getElementById("editRole").value,
				status: document.getElementById("editStatus").value,
			};
			let hasErr = false;
			if (!formData.fullName) {
				setFieldError("editFullNameError", "Enter full name");
				hasErr = true;
			}
			if (!formData.username) {
				setFieldError("editUsernameError", "Enter username");
				hasErr = true;
			}
			if (!formData.role) {
				setFormError("editUserFormError", "Select a role");
				hasErr = true;
			}
			if (!formData.status) {
				setFormError("editUserFormError", "Select a status");
				hasErr = true;
			}
			if (hasErr) return;
			try {
				const lockedVal = formData.status === "active" ? 0 : 1;
				const payload = {
					fullName: formData.fullName,
					username: formData.username,
					role: formData.role,
					locked: lockedVal,
				};
				if (formData.password) payload.password = formData.password;
				await apiClient.update("users", id, payload);
				await loadUsers();
				closeEditUserModal();
			} catch (err) {
				setFormError(
					"editUserFormError",
					getErrorMessage(err) || "Save failed",
				);
			}
		});

	window.openResetPassword = function (userId) {
		openPasswordModal(() => {
			currentPasswordUserId = userId;
			const modal = document.getElementById("passwordModal");
			if (modal) modal.classList.add("active");
		});
	};


	window.closeResetPasswordModal = function () {
		const modal = document.getElementById("passwordModal");
		if (modal) modal.classList.remove("active");
		currentPasswordUserId = null;
		document.getElementById("passwordForm")?.reset();
	};

	document
		.getElementById("passwordForm")
		?.addEventListener("submit", async (e) => {
			e.preventDefault();
			clearUserFormErrors();
			const newPassword = document.getElementById("newPassword").value;
			const confirmPassword = document.getElementById("confirmPassword").value;
			if (!newPassword || !confirmPassword) {
				setFieldError("newPasswordError", "Enter password");
				setFieldError("confirmPasswordError", "Confirm password");
				return;
			}
			if (newPassword !== confirmPassword) {
				setFieldError("confirmPasswordError", "Passwords do not match");
				return;
			}
			if (newPassword.length < 6) {
				setFieldError("newPasswordError", "Password must be 6+ chars");
				return;
			}
			try {
				await apiClient.update("users", currentPasswordUserId, {
					password: newPassword,
				});
				await loadUsers();
				closePasswordModal();
			} catch (err) {
				setFormError(
					"passwordFormError",
					getErrorMessage(err) || "Reset failed",
				);
			}
		});

	window.deleteUser = function (userId) {
		openPasswordModal(() => {
			pendingDeleteUserId = userId;
			const modal = document.getElementById("deleteUserModal");
			const text = document.getElementById("deleteUserText");
			const user = usersData.find((u) => u.id === userId);
			if (text && user)
				text.textContent = `Delete user "${user.fullName || user.username}"?`;
			clearUserFormErrors();
			if (modal) modal.classList.add("active");
		});
	};


	window.closeDeleteUserModal = function () {
		const modal = document.getElementById("deleteUserModal");
		if (modal) modal.classList.remove("active");
		pendingDeleteUserId = null;
	};

	window.confirmDeleteUser = async function () {
		if (!pendingDeleteUserId) return closeDeleteUserModal();
		try {
			setFormError("deleteUserFormError", "");
			await apiClient.remove("users", pendingDeleteUserId);
			await loadUsers();
			closeDeleteUserModal();
		} catch (err) {
			setFormError(
				"deleteUserFormError",
				getErrorMessage(err) || "Delete failed",
			);
		}
	};

	document
		.getElementById("searchInput")
		?.addEventListener("keypress", function (e) {
			if (e.key === "Enter") document.getElementById("searchBtn")?.click();
		});

	window.onBakeryChange(["users"], loadUsers);

	window.searchUsers = function () {
		const searchInput = document.getElementById("searchInput");
		const term = (searchInput?.value || "").toLowerCase().trim();
		if (!term) {
			renderUsersTable();
			return;
		}
		const filtered = usersData.filter(
			(u) =>
				(u.fullName || "").toLowerCase().includes(term) ||
				(u.username || "").toLowerCase().includes(term) ||
				(u.role || "").toLowerCase().includes(term),
		);
		renderUsersTable(filtered);
	};

	document.addEventListener("DOMContentLoaded", async () => {
		await loadUsers();

		try {
			const nowEl = document.getElementById("currentDate");
			if (nowEl) nowEl.textContent = new Date().toLocaleString();

			let meRaw = null;
			try {
				meRaw = await apiClient.getAll("auth/me");
			} catch (e) {
				meRaw = null;
			}
			const meUser = meRaw && meRaw.user ? meRaw.user : meRaw;
			if (meUser) {
				const mn = document.getElementById("managerName");
				if (mn)
					mn.textContent =
						meUser.fullName || meUser.name || meUser.username || "";
			}
		} catch (e) {}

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
	});
})();

window.editUser = window.openEditUser;
window.resetPassword = window.openResetPassword;
