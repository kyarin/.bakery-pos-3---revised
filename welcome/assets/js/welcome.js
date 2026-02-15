const apiClient = {
	base: "/api",
	async getAll(r) {
		const res = await fetch(`${this.base}/${r}`);
		if (res.status === 401) {
			return null;
		}

		if (!res.ok) throw new Error(await r.text());

		return res.json();
	},
};

window.apiClient = apiClient;

(async () => {
	try {
		const a = document.querySelector('a[href="/admin/dashboard.html"]');
		const me = await apiClient.getAll("auth/me");

		if (!me && a) a.style.display = "none";
	} catch (e) {}
})();
