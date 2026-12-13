(() => {
	const [, role, page] = location.pathname.split("/");
	const roles = { admin: "Administrator", manager: "Manager", worker: "Worker" };
	const pages = [
		["dashboard.html", "Dashboard", "LayoutDashboard", "Dashboard"],
		["POS.html", "Sales & Point of Sale", "ShoppingBag", "POS"],
		["product_management.html", "Product Management", "Package", "Products"],
		["supplier_management.html", "Supplier Management", "Truck", "Suppliers"],
		["inventory_management.html", "Inventory Management", "Boxes", "Inventory"],
		["sales_reports.html", "Sales Report & Analytics", "ChartColumn", "Reports"],
		["user_management.html", "User Management", "Users", "Users"],
		["audit_log.html", "Activity Audit Log", "History", "Audit log"],
	];
	const allowed = {
		admin: pages,
		manager: pages.slice(0, 6),
		worker: pages.filter(([href]) => ["dashboard.html", "POS.html", "inventory_management.html"].includes(href)),
	};

	const shell = document.querySelector(".dashboard-container");
	const main = shell.querySelector("main");
	const categories = main.querySelector(".product-controls");
	categories?.addEventListener("click", (event) => {
		if (!event.target.closest(".category-btn") || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		main.querySelector(".product-grid").animate(
			[{ opacity: 0.4, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }],
			{ duration: 160, easing: "ease-out" },
		);
	});

	function icon(name) {
		return `<svg class="glyph" aria-hidden="true"><use href="/assets/images/icons.svg#${name}"></use></svg>`;
	}

	shell.insertAdjacentHTML("afterbegin", `
		<header class="topbar">
			<div class="masthead">
				<a class="brand" href="dashboard.html" aria-label="Golden Crumb Bakery">
					<span class="brand-mark">${icon("Wheat")}</span>
					<span>Golden Crumb<small>Bakery</small></span>
				</a>
				<h1></h1>
				<time title="Manila time">${icon("CalendarDays")}<span></span><strong></strong></time>
				<div class="account">
					<button class="profile-btn" title="My account" aria-label="My account"><strong id="username"></strong><span>${roles[role]}</span></button>
					<button class="logout-btn" title="Logout" aria-label="Logout">${icon("LogOut")}</button>
				</div>
			</div>
			<nav id="navigation" class="page-tabs" aria-label="Main"></nav>
		</header>`);

	const clock = shell.querySelector(".masthead time");
	const dateLabel = clock.querySelector("span");
	const timeLabel = clock.querySelector("strong");
	const dateFormat = new Intl.DateTimeFormat("en-PH", {
		weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila",
	});
	const timeFormat = new Intl.DateTimeFormat("en-PH", {
		hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true, timeZone: "Asia/Manila",
	});
	let clockTimer;
	function updateClock() {
		clearTimeout(clockTimer);
		const now = new Date();
		const date = dateFormat.format(now);
		if (dateLabel.textContent !== date) dateLabel.textContent = date;
		timeLabel.textContent = timeFormat.format(now);
		clock.dateTime = now.toISOString();
		if (!document.hidden) clockTimer = setTimeout(updateClock, 1000 - now.getMilliseconds());
	}
	updateClock();
	document.addEventListener("visibilitychange", updateClock);
	window.addEventListener("pageshow", updateClock);

	const nav = shell.querySelector("nav");
	// Keep column names beside their values when a table stacks on phones.
	for (const table of main.querySelectorAll("table:not(.cart-table)")) {
		if (!table.tHead || !table.tBodies.length) continue;
		const labels = Array.from(table.tHead.rows[0].cells, (cell) => cell.textContent.trim());
		const body = table.tBodies[0];
		function labelRows() {
			for (const row of body.rows) {
				for (const cell of row.cells) {
					if (cell.colSpan === 1) cell.dataset.label = labels[cell.cellIndex];
				}
			}
		}
		table.classList.add("stackable");
		labelRows();
		new MutationObserver(labelRows).observe(body, { childList: true });
	}
	for (const [href, title, symbol, label] of allowed[role]) {
		const current = href.toLowerCase() === page.toLowerCase();
		if (current) {
			shell.querySelector("h1").textContent = title;
			document.title = title + " | Golden Crumb Bakery";
		}
		nav.insertAdjacentHTML("beforeend", `<a href="${href}" title="${title}"
			${current ? 'aria-current="page"' : ""}>${icon(symbol)}<span>${label}</span></a>`);
	}

	// Keep the current page (and any open cart) intact on a repeated tab click.
	nav.querySelector("[aria-current]")?.addEventListener("click", event => {
		if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) event.preventDefault();
	});
})();

// Keep one stream per visible workspace. Reconnect snapshots cover background tabs.
(() => {
	let stream;
	let previous = document.hidden ? {} : null;
	const listeners = [];
	const dirty = new Set();
	let busy = false;
	let timer;

	function schedule() {
		if (!dirty.size || busy) return;
		clearTimeout(timer);
		timer = setTimeout(refresh, 100);
	}

	async function refresh() {
		if (document.hidden || document.querySelector("dialog[open]") ||
			[...document.querySelectorAll(".modal")].some(el => el.getClientRects().length)) return;
		busy = true;
		const changed = new Set(dirty);
		dirty.clear();
		try {
			await Promise.all(listeners.map(async ({ topics, reload }) => {
				if (topics.some(topic => changed.has(topic))) {
					try { await reload(changed); }
					catch (error) { console.warn("Live refresh failed", error); }
				}
			}));
		} finally {
			busy = false;
			schedule();
		}
	}

	window.onBakeryChange = (topics, reload) => listeners.push({ topics, reload });
	const observer = new MutationObserver(schedule);
	document.querySelectorAll(".modal, dialog").forEach(el => observer.observe(el, {
		attributes: true, attributeFilter: ["class", "style", "hidden", "open"],
	}));

	function disconnect() {
		stream?.close();
		stream = null;
		previous ??= {};
	}

	function connect() {
		if (document.hidden) return disconnect();
		if (stream || !window.EventSource) return;
		stream = new EventSource("/api/changes");
		stream.addEventListener("signed-out", () => {
			disconnect();
			window.dispatchEvent(new Event("session-ended"));
		});
		stream.onmessage = event => {
			const next = JSON.parse(event.data);
			if (previous) {
				for (const topic of Object.keys(next)) {
					if (previous[topic] !== next[topic]) dirty.add(topic);
				}
			}
			previous = next;
			schedule();
		};
	}

	document.addEventListener("visibilitychange", connect);
	document.querySelector(".logout-btn").addEventListener("click", disconnect);
	window.addEventListener("pagehide", disconnect);
	window.addEventListener("pageshow", connect);
	connect();
})();
