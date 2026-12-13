(async function () {
	async function populateUser() {
		try {
			const r = await fetch("/api/auth/me");
			if (!r || r.status === 401) return;
			if (!r.ok) return;
			const j = await r.json();
			const user = j && j.user ? j.user : j;
			const name =
				(user && (user.fullName || user.name || user.username)) || null;
			if (name) {
				const uel = document.getElementById("username");
				if (uel) uel.textContent = name;
				const mnel = document.getElementById("managerName");
				if (mnel) mnel.textContent = name;
				const wnel = document.getElementById("workerName");
				if (wnel) wnel.textContent = name;
				const receiptCashier = document.getElementById("receiptCashier");
				if (receiptCashier) receiptCashier.textContent = name;
			}
		} catch (e) {
			console.warn("worker/header.js error", e);
		}
	}

	function hookLogoutButtons() {
		document.querySelectorAll(".logout-btn").forEach((btn) => {
			btn.addEventListener("click", async (ev) => {
				ev.preventDefault();
				try {
					await fetch("/api/auth/logout", { method: "POST" });
				} catch (e) {}
				window.location.href = "/login.html";
			});
		});
	}

	window.onBakeryChange(["users"], populateUser);
	populateUser();
	hookLogoutButtons();
	try {
		const obs = new MutationObserver((mutList) => {
			mutList.forEach((m) => {
				if (
					Array.from(m.addedNodes || []).some(
						(n) => n.querySelector && n.querySelector(".logout-btn"),
					)
				)
					hookLogoutButtons();
			});
		});
		obs.observe(document.body, { childList: true, subtree: true });
	} catch (e) {}
})();
