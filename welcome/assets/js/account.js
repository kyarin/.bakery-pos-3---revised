(() => {
	const [, role, page] = location.pathname.split("/");
	const scope = {
		"product_management.html": "products", "supplier_management.html": "suppliers",
		"user_management.html": "users",
	}[page];
	let leaving = false;
	const signIn = () => {
		if (!leaving) location.replace("/login.html?expired=1");
		leaving = true;
	};
	window.addEventListener("session-ended", signIn);

	// Background updates should never keep an unattended till signed in.
	let lastActivity = Date.now();
	async function checkSession(active = false) {
		try {
			const response = active
				? await fetch("/api/auth/activity", { method: "POST" })
				: await fetch("/api/auth/me");
			if (response.status === 401) return signIn();
			if (response.ok && !active) {
				const account = await response.json();
				if (account.role !== role) location.replace("/" + account.role + "/dashboard.html");
			}
		} catch {
			// Retry on the next activity or visibility change if offline.
		}
	}
	function recordActivity() {
		if (Date.now() - lastActivity < 60000) return;
		lastActivity = Date.now();
		checkSession(true);
	}
	for (const event of ["pointerdown", "keydown", "wheel", "touchstart"]) {
		document.addEventListener(event, recordActivity, { passive: true });
	}
	setInterval(() => {
		if (!document.hidden && Date.now() - lastActivity >= 59 * 60000) checkSession();
	}, 30000);
	document.addEventListener("visibilitychange", () => { if (!document.hidden) checkSession(); });
	window.addEventListener("pageshow", event => { if (event.persisted) checkSession(); });

	async function submit(path, method, data) {
		const response = await fetch("/api/auth/" + path, {
			method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
		});
		if (response.status === 401) return signIn();
		const result = await response.json();
		if (!response.ok) throw new Error(result.error || "Please try again.");
		return result;
	}

	function dialog(id, title, content, action) {
		document.body.insertAdjacentHTML("beforeend", `
			<div class="modal" id="${id}" role="dialog" aria-modal="true" aria-labelledby="${id}Title">
				<form class="modal-content">
					<div class="modal-header">
						<h2 id="${id}Title">${title}</h2>
						<button type="button" class="close-btn" aria-label="Close">×</button>
					</div>
					${content}
					<div class="form-error" role="alert"></div>
					<div class="modal-actions">
						<button type="button" class="cancel">Cancel</button>
						<button type="submit" class="btn-primary">${action}</button>
					</div>
				</form>
			</div>`);
		const modal = document.getElementById(id);
		const form = modal.querySelector("form");
		const error = form.querySelector(".form-error");
		const button = form.querySelector("[type=submit]");
		let previous;
		function close() {
			if (button.disabled) return;
			modal.style.display = "none";
			form.reset();
			error.textContent = "";
			previous?.focus();
		}
		modal.querySelectorAll("button[type=button]").forEach(b => b.onclick = close);
		modal.addEventListener("click", e => { if (e.target === modal) close(); });
		modal.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
		return function open(save) {
			previous = document.activeElement;
			modal.style.display = "flex";
			form.querySelector("input").focus();
			form.onsubmit = async event => {
				event.preventDefault();
				if (button.disabled) return;
				button.disabled = true;
				error.textContent = "";
				try {
					const done = await save(form);
					button.disabled = false;
					close();
					done?.();
				} catch (err) {
					error.textContent = err.message;
				} finally {
					button.disabled = false;
				}
			};
		};
	}

	if (scope) {
		const confirm = dialog("passwordConfirmModal", "Confirm your password", `
			<label for="adminPasswordInput">Your account password</label>
			<input type="password" id="adminPasswordInput" name="password" autocomplete="current-password" required>
		`, "Confirm");
		window.openPasswordModal = callback => confirm(async form => {
			const verified = await submit("confirm", "POST", { scope, password: form.elements.password.value });
			if (verified) return callback;
		});
	}

	const profile = dialog("accountModal", "My account", `
		<div class="form-group"><label for="profileName">Full name</label>
		<input id="profileName" name="fullName" maxlength="255" autocomplete="name" required></div>
		<div class="form-group"><label for="currentPassword">Current password</label>
		<input type="password" id="currentPassword" name="currentPassword" autocomplete="current-password" required></div>
		<div class="form-group"><label for="profilePassword">New password (optional)</label>
		<input type="password" id="profilePassword" name="password" autocomplete="new-password" minlength="8" maxlength="256" placeholder="At least 8 characters"></div>
		<div class="form-group"><label for="repeatPassword">Confirm new password</label>
		<input type="password" id="repeatPassword" name="repeat" autocomplete="new-password"></div>
		<p>Changing your password signs you out on all devices.</p>
	`, "Save changes");
	document.addEventListener("DOMContentLoaded", () => {
		document.querySelector(".profile-btn").onclick = () => {
			document.getElementById("profileName").value = document.getElementById("username").textContent;
			profile(async form => {
				const values = Object.fromEntries(new FormData(form));
				if (values.password !== values.repeat) throw new Error("New passwords do not match.");
				const user = await submit("profile", "PUT", values);
				if (!user) return;
				document.getElementById("username").textContent = user.fullName;
				if (values.password) signIn();
			});
		};
	});
})();

