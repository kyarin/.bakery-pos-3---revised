const search = document.getElementById("search");
const entries = document.getElementById("entries");
const statusText = document.getElementById("status");
const timestamp = new Intl.DateTimeFormat("en-PH", {
	timeZone: "Asia/Manila",
	dateStyle: "medium",
	timeStyle: "medium",
});
let pending;
let timer;

async function loadActivity() {
	clearTimeout(timer);
	pending?.abort();
	pending = new AbortController();
	const { signal } = pending;
	statusText.textContent = "Loading activity…";
	try {
		const params = new URLSearchParams({ q: search.value.trim() });
		const response = await fetch("/api/audit-log?" + params, { signal });
		if (response.status === 403) {
			window.location.replace("/login.html");
			return;
		}
		if (!response.ok) throw new Error("Could not load activity");
		const rows = await response.json();
		if (signal.aborted) return;
		entries.replaceChildren();
		for (const item of rows) {
			const row = entries.insertRow();
			row.insertCell().textContent = timestamp.format(new Date(item.created_at));
			row.insertCell().textContent = item.actor + " (#" + item.actor_id + ")";
			const badge = document.createElement("span");
			badge.textContent = item.action;
			row.insertCell().append(badge);
			row.insertCell().textContent = item.details;
			row.insertCell().textContent = item.ip_address;
		}
		statusText.textContent = rows.length ? "" : "No matching activity.";
	} catch (error) {
		if (signal.aborted) return;
		entries.replaceChildren();
		statusText.textContent = "Could not load activity. Select Refresh to try again.";
	}
}

search.addEventListener("input", () => {
	clearTimeout(timer);
	pending?.abort();
	timer = setTimeout(loadActivity, 200);
});
document.getElementById("refresh").addEventListener("click", loadActivity);
window.onBakeryChange(["users", "products", "categories", "suppliers", "inventory", "locations", "purchases"], () => loadActivity());
loadActivity();
