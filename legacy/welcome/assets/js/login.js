const apiClient = {
	base: "/api",
	async create(resource, obj) {
		const r = await fetch(`${this.base}/${resource}`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(obj),
		});
		if (!r.ok) throw new Error(await r.text());
		return r.json();
	},
};

window.apiClient = apiClient;

document.addEventListener("DOMContentLoaded", () => {
	const f = document.getElementById("loginForm");
	if (!f) return;

	const errEl = document.getElementById("loginError");

	if (errEl && new URLSearchParams(location.search).has("expired")) {
		errEl.textContent = "Your session ended. Please sign in again.";
		errEl.style.display = "block";
	}
	f.addEventListener("submit", async (e) => {
		e.preventDefault();

		if (errEl) {
			errEl.style.display = "none";
			errEl.textContent = "";
		}
		const data = {
			username: document.getElementById("loginUser").value,
			password: document.getElementById("loginPass").value,
		};

		try {
			const res = await fetch("/api/auth/login", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
				},
				body: JSON.stringify(data),
			});

			if (!res.ok) {
				const json = await res.json().catch(() => ({ error: "Login failed" }));
				if (errEl) {
					errEl.textContent = json.error || "Login failed";
					errEl.style.display = "block";
				} else {
					console.warn("Login failed", json);
				}
				return;
			}
			const j = await res.json();
			const role = j.user?.role || j.role || "worker";
			if (role === "admin") window.location.href = "/admin/dashboard.html";
			else if (role === "manager")
				window.location.href = "/manager/dashboard.html";
			else window.location.href = "/worker/dashboard.html";
		} catch (err) {
			if (errEl) {
				errEl.textContent = String(err);
				errEl.style.display = "block";
			} else {
				console.warn("Login error", err);
			}
		}
	});
});
