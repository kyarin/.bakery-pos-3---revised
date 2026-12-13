(() => {
	const [, role, page] = location.pathname.split("/");
	const roles = { admin: "Administrator", manager: "Manager", worker: "Worker" };
	const groups = [
		["Overview", [
			["dashboard.html", "Dashboard", "LayoutDashboard"],
			["POS.html", "Sales & Point of Sale", "ShoppingBag"],
		]],
		["Management", [
			["product_management.html", "Product Management", "Package"],
			["supplier_management.html", "Supplier Management", "Truck"],
			["inventory_management.html", "Inventory Management", "Boxes"],
			["sales_reports.html", "Sales Report & Analytics", "ChartColumn"],
		]],
		["System", [
			["user_management.html", "User Management", "Users"],
			["audit_log.html", "Activity Audit Log", "History"],
		]],
	];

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
		<aside id="navigation" class="sidebar">
			<a class="brand" href="dashboard.html" aria-label="Golden Crumb Bakery">
				<span class="brand-mark">${icon("Wheat")}</span>
				<span>Golden Crumb<small>Bakery</small></span>
			</a>
			<nav aria-label="Main"></nav>
			<div class="account">
				<div><strong id="username"></strong><span>${roles[role]}</span></div>
				<button class="logout-btn" title="Logout" aria-label="Logout">${icon("LogOut")}</button>
			</div>
		</aside>
		<button class="shade" aria-label="Close menu" tabindex="-1"></button>
		<header class="topbar">
			<button class="menu-toggle" aria-controls="navigation" aria-label="Toggle menu"></button>
			<h1></h1>
			<time>${icon("CalendarDays")} ${new Date().toLocaleDateString("en-PH", {
				weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Manila",
			})}</time>
		</header>`);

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
	for (const [group, links] of groups) {
		if (group === "System" && role !== "admin") continue;
		nav.insertAdjacentHTML("beforeend", `<h2>${group}</h2>`);
		for (const [href, title, symbol] of links) {
			if (role === "worker" && group === "Management" && href !== "inventory_management.html") continue;
			const current = href === page;
			if (current) {
				shell.querySelector("h1").textContent = title;
				document.title = title + " | Golden Crumb Bakery";
			}
			nav.insertAdjacentHTML("beforeend", `<a href="${href}" title="${title}"
				${current ? 'aria-current="page"' : ""}>${icon(symbol)}<span>${title}</span></a>`);
		}
	}

	const toggle = shell.querySelector(".menu-toggle");
	const sidebar = shell.querySelector(".sidebar");
	const narrow = matchMedia("(max-width: 860px)");
	function setMenu(open) {
		shell.classList.toggle("drawer-open", narrow.matches && open);
		shell.classList.toggle("compact", !narrow.matches && !open);
		toggle.setAttribute("aria-expanded", String(open));
		toggle.innerHTML = icon(narrow.matches ? "Menu" : "PanelLeft");
		sidebar.inert = narrow.matches && !open;
		main.inert = narrow.matches && open;
		if (narrow.matches && open) sidebar.querySelector("[aria-current]").focus();
	}
	function resetMenu() {
		setMenu(!narrow.matches && sessionStorage.getItem("compactNav") !== "yes");
	}
	resetMenu();
	narrow.addEventListener("change", resetMenu);
	toggle.onclick = () => {
		const open = toggle.getAttribute("aria-expanded") !== "true";
		setMenu(open);
		if (!narrow.matches) sessionStorage.setItem("compactNav", open ? "no" : "yes");
	};
	shell.querySelector(".shade").onclick = () => setMenu(false);
	document.addEventListener("keydown", (event) => {
		if (event.key === "Escape" && shell.classList.contains("drawer-open")) {
			setMenu(false);
			toggle.focus();
		}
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
	window.addEventListener("pagehide", disconnect);
	window.addEventListener("pageshow", connect);
	connect();
})();
