(() => {
	const day = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Manila" });
	const today = () => day.format(new Date());
	const byId = id => document.getElementById(id);
	const money = n => "₱" + Number(n).toFixed(2);
	const staff = !location.pathname.startsWith("/worker/");
	const dateLabel = date => date ? new Date(date + "T00:00:00").toLocaleDateString("en-US", {
		month: "short", day: "numeric", year: "numeric",
	}) : "Undated";

	window.stockGroups = function (rows, products) {
		const groups = new Map();
		const current = today();
		const catalog = new Map(products.map(p => [p.id, p]));
		for (const batch of rows) {
			const key = batch.product_id ?? "missing-" + batch.id;
			if (!groups.has(key)) groups.set(key, { product: catalog.get(key), batches: [], available: 0,
				expired: 0, threshold: Number(batch.reorder_level ?? 10) });
			const group = groups.get(key);
			const expired = !!batch.expiry_day && batch.expiry_day < current;
			group[expired ? "expired" : "available"] += Number(batch.quantity);
			group.batches.push({ ...batch, expired });
		}
		for (const g of groups.values()) {
			g.batches.sort((a,b) => (a.expiry_day || "z").localeCompare(b.expiry_day || "z") || a.id-b.id);
			const usable = g.batches.filter(b => !b.expired && b.quantity > 0);
			g.next = usable[0]?.expiry_day;
			g.base = usable[0] || g.batches.find(b => !b.expired) || g.batches.at(-1);
			g.name = g.product?.name || "Unlinked batch #" + g.base.id;
			g.disabled = !["active","available"].includes(g.product?.status?.toLowerCase());
			if (g.disabled) g.available = 0;
			g.status = g.disabled ? "Inactive" : !g.available ? "Out of Stock" :
				g.available < g.threshold ? "Low Stock" : "In Stock";
		}
		return [...groups.values()];
	};
	const section = document.querySelector(".inventory-table-section");
	if (!section) return;
	const tbody = section.querySelector("tbody");
	const alerts = document.querySelector(".alerts-section");
	let locations = [];
	let generation = 0;
	const node = (tag, text = "", cls = "") => {
		const n = document.createElement(tag);
		n.className = cls;
		n.textContent = text;
		return n;
	};
	function button(text, handler, cls = "") {
		const b = node("button", text, cls);
		b.type = "button";
		b.onclick = handler;
		return b;
	}
	const modal = node("div", "", "modal");
	modal.id = "stockDialog";
	modal.setAttribute("role","dialog");
	modal.setAttribute("aria-labelledby","stockTitle");
	const content = node("div", "", "modal-content");
	modal.append(content);
	document.body.append(modal);
	const close = () => { modal.style.display = "none"; content.replaceChildren(); };
	function open(title) {
		const header = node("div", "", "modal-header");
		const heading = node("h2", title);
		heading.id = "stockTitle";
		const exit = button("×", close, "close-btn");
		exit.setAttribute("aria-label","Close");
		header.append(heading, exit);
		content.replaceChildren(header);
		modal.style.display = "flex";
		content.scrollTop = 0;
		exit.focus();
	}
	document.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
	function detail(title, info) {
		const box = node("div", "", "batch-detail");
		const text = node("div");
		text.append(node("strong",title),node("div",info));
		box.append(text);
		content.append(box);
		return box;
	}
	function openDelivery(g, supplier, inactive) {
		const box = byId("addStockModal");
		const expiry = byId("addStockExpiry");
		const place = byId("addStockLocation");
		box.querySelector("form").reset();
		byId("addStockProductNameDisplay").textContent = g.name;
		byId("addStockSupplierDisplay").textContent = supplier || "Unassigned";
		byId("addStockQtyError").textContent = "";
		byId("addStockFormError").textContent = inactive ? "This supplier is inactive." : "";
		byId("addStockSubmit").disabled = inactive;
		place.replaceChildren(new Option("Same location", ""));
		for (const loc of locations) place.add(new Option(loc.name, loc.id));
		place.value = g.base.location_id || "";
		expiry.min = today();
		expiry.required = !!g.base.expiry_day;
		expiry.value = "";
		function matchBatch() {
			const location = Number(place.value) || g.base.location_id;
			const batch = g.batches.find(b => b.location_id === location && (b.expiry_day || "") === expiry.value);
			box.dataset.invId = batch?.id || g.base.id;
		}
		place.onchange = expiry.onchange = matchBatch;
		matchBatch();
		box.style.display = "flex";
		byId("addStockQty").focus();
	}

	function batches(g) {
		open(g.name);
		content.append(node("p", g.available + " available · " + g.expired + " expired · " + g.batches.length + " batches"));
		for (const b of g.batches) {
			const state = !b.quantity ? "Empty" : b.expired ? "Expired" : g.disabled ? "Inactive" : "Available";
			const box = detail("Batch #" + b.id + " · " + (b.location || "Unassigned"),
				dateLabel(b.expiry_day) + " · " + b.quantity + " units · " + state);
			if (b.expired && b.quantity) box.classList.add("expired-batch");
			if (b.quantity || staff) box.append(button(staff ? "Manage" : "Record waste", () => movement(g,b)));
		}
		if (g.product) content.append(button("Movement history", () => history(g)));
	}
	function movement(g,b) {
		open(g.name + " · Batch #" + b.id);
		content.append(node("p", b.quantity + " on hand · " + (b.location || "Unassigned") + " · " + dateLabel(b.expiry_day)));
		const form = node("form");
		form.innerHTML = `<label>Movement<select name="kind"></select></label>
			<label>Quantity<input type="number" min="1" step="1" required name="quantity"></label>
			<label id="destinationLabel">Destination<select name="destination"></select></label>
			<label>Reason<input name="reason" required maxlength="255" placeholder="Explain this stock change"></label>
			<p role="alert" class="error"></p><div class="modal-actions"><button type="submit">Save movement</button></div>`;
		const { kind, destination, quantity } = form.elements;
		const options = b.expired ? ["Expired"] : ["Damaged","Spoiled","Unsold"];
		if (staff) options.push("Transfer","Increase","Decrease");
		for (const value of options) kind.add(new Option(value,value));
		for (const loc of locations) if (loc.id !== b.location_id) destination.add(new Option(loc.name,loc.id));
		kind.onchange = () => {
			destination.parentElement.style.display = kind.value === "Transfer" ? "block" : "none";
			destination.required = kind.value === "Transfer";
			quantity.max = kind.value === "Increase" ? "2147483647" : String(b.quantity);
		};
		kind.onchange();
		form.querySelector(".modal-actions").prepend(button("Back", () => batches(g)));
		form.onsubmit = async e => {
			e.preventDefault();
			const save = form.querySelector("[type=submit]");
			if (save.disabled) return;
			save.disabled = true;
			try {
				const response = await fetch("/api/stock-movements", {
					method: "POST", headers: { "Content-Type":"application/json" },
					body: JSON.stringify({ batch:b.id, kind:kind.value, quantity:Number(quantity.value),
						reason:form.elements.reason.value, destination:Number(destination.value) }),
				});
				if (!response.ok) throw Error((await response.json()).error);
				if (form.isConnected) close();
				await render();
			} catch(err) { form.querySelector(".error").textContent = err.message; }
			finally { save.disabled = false; }
		};
		content.append(form);
	}
	async function history(g, month = today().slice(0,7), offset = 0) {
		open(g ? g.name + " · Movements" : "Stock movements & waste");
		const filter = node("input");
		filter.type = "month";
		filter.value = month;
		filter.setAttribute("aria-label","Movement month");
		filter.onchange = () => { if (filter.value) history(g,filter.value); };
		content.append(filter);
		try {
			const query = new URLSearchParams({ month, offset });
			if (g) query.set("product",g.product.id);
			const result = await apiClient.getAll("stock-movements?" + query);
			if (!filter.isConnected) return;
			const sum = key => result.waste.reduce((n,r) => n + Number(r[key]),0);
			const summary = node("details");
			summary.append(node("summary", "Waste · " + sum("units") + (sum("units") === 1 ? " unit" : " units") + " this month · " + money(sum("retail")) + " retail value"));
			if (month === today().slice(0,7)) summary.append(node("p", sum("today") + " units wasted today"));
			for (const r of result.waste) summary.append(node("div",r.product + " · " + r.units + " units · " + money(r.retail)));
			content.append(summary);
			if (!result.events.length) content.append(node("p","No movements recorded this month."));
			for (const r of result.events) detail(r.stamp + " · " + r.kind + " · " + (r.delta > 0 ? "+" : "") + r.delta + " → " + r.balance,
				[r.product, "Batch #" + r.batch_id, r.location, r.actor, r.reason].filter(Boolean).join(" · "));
			if (offset) content.append(button("Newer", () => history(g,month,offset-30)));
			if (result.more) content.append(button("Older", () => history(g,month,offset+30)));
		} catch { if (filter.isConnected) content.append(node("p","Could not load history.")); }
	}
	section.querySelector(".table-header").append(button("Movements & waste", () => history()));
	async function render() {
		const token = ++generation;
		try {
			const [items, products, suppliers, categories, places] = await Promise.all(
				["inventory","products","suppliers","categories","locations"].map(path => apiClient.getAll(path)));
			if (token !== generation) return;
			locations = places;
			const term = byId("inventorySearchInput").value.trim().toLowerCase();
			const cat = byId("filterCategory").value;
			const loc = byId("filterLocation").value;
			const days = byId("filterExpiryDays").value;
			const groups = window.stockGroups(items.filter(b => !loc || loc === "all" || String(b.location_id) === loc), products);
			alerts.replaceChildren(node("h3","Low-Stock Alerts"));
			tbody.replaceChildren();
			let total = 0, low = 0, inStock = 0;
			for (const g of groups) {
				const p = g.product || {};
				const supplier = suppliers.find(s => s.id === p.supplier_id)?.name || p.supplier || "";
				const category = categories.find(c => c.id === p.category_id)?.name || p.category || "";
				if (cat && cat !== "all" && cat !== String(p.category_id) && cat !== category) continue;
				if (![g.name, supplier, category, p.sku, ...g.batches.map(b => b.location)].join(" ").toLowerCase().includes(term)) continue;
				if (days !== "" && (!g.next || (Date.parse(g.next)-Date.parse(today()))/86400000 > Number(days))) continue;
				total++;
				if (g.status === "In Stock") inStock++;
				const tr = tbody.insertRow();
				tr.dataset.id = g.base.id;
				function cell(field, value) {
					const td = tr.insertCell();
					td.dataset.field = field;
					td.textContent = value;
					return td;
				}
				cell("product",g.name);
				cell("category",category);
				cell("supplier",supplier);
				cell("quantity",g.available);
				cell("expired",g.expired).classList.toggle("expired-count",g.expired > 0);
				cell("reorder",g.threshold);
				cell("expiry",g.next ? dateLabel(g.next) : "—");
				cell("status","").append(node("span",g.status,"badge " + (g.status === "In Stock" ? "badge-success" : g.available ? "badge-warning" : "badge-danger")));
				const actions = node("div","","action-buttons");
				const add = button("Stock In",null,"btn stock-in");
				add.disabled = !g.product;
				add.onclick = () => openDelivery(g, supplier, suppliers.find(s => s.id === p.supplier_id)?.active === 0);
				actions.append(add,button("View Batches (" + g.batches.length + ")",() => batches(g)));
				if (staff) actions.append(button("Edit",null,"btn edit-row"));
				tr.insertCell().append(actions);
				if (!g.disabled && g.status !== "In Stock") {
					low++;
					const alert = node("div","","alert-item");
					const text = node("div");
					text.append(node("strong",g.name), node("div",g.available + " available · Restock threshold " + g.threshold));
					alert.append(text,button("+ Add Stock",() => add.click()));
					alerts.append(alert);
				}
			}
			if (!low) alerts.append(node("p","No low-stock products."));
			if (!total) {
				const empty = tbody.insertRow().insertCell();
				empty.colSpan = 9;
				empty.textContent = "No matching products.";
			}
			for (const [id,count] of Object.entries({statTotal:total,statLow:low,statIn:inStock})) {
				if (byId(id)) byId(id).textContent = count;
			}
		} catch(err) { alerts.textContent = "Could not load inventory. Please retry."; console.error(err); }
	}
	window.renderStockGroups = render;
	for (const id of ["filterLocation","filterCategory","filterExpiryDays"]) byId(id).addEventListener("change",render);
})();

