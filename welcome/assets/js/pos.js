const apiClient = {
	base: "/api",
	async getAll(route) {
		const res = await fetch(`${this.base}/${route}`);
		if (res.status === 401) {
			window.location.href = "/login.html";
			return [];
		}
		if (!res.ok) throw new Error(await res.text());
		return res.json();
	},
};
window.apiClient = apiClient;

(function () {
	let products = [];
	let categories = [];
	let productStock = {};
	let cart = [];

	function el(s) {
		return document.querySelector(s);
	}
	function qAll(s) {
		return Array.from(document.querySelectorAll(s));
	}
	function escapeHtml(s) {
		if (!s) return "";
		return String(s)
			.replaceAll("&", "&amp;")
			.replaceAll("<", "&lt;")
			.replaceAll(">", "&gt;");
	}
	function setFormError(id, msg) {
		const e = document.getElementById(id);
		if (!e) return;
		if (!msg) {
			e.textContent = "";
			e.classList.remove("active");
			return;
		}
		e.textContent = msg && msg.error ? msg.error : String(msg);
		e.classList.add("active");
	}
	window.onBakeryChange(["products", "inventory", "categories", "sales"], loadProducts);

	async function loadProducts() {
		const grid = el(".product-grid");
		if (grid) grid.setAttribute("aria-busy", "true");
		try {
			const [catalog, groups] = await Promise.all([
				apiClient.getAll("pos-catalog"), apiClient.getAll("categories"),
			]);
			products = catalog;
			categories = groups;
			productStock = Object.fromEntries(products.map(p => [p.id, Number(p.available)]));

			if ((!categories || categories.length === 0) && products.length) {
				const map = {};
				products.forEach((p) => {
					const id = p.category_id || p.category || "uncat";
					if (!map[id])
						map[id] = { id: id, name: p.category || "Category " + id };
				});
				categories = Object.values(map);
			}

			// Server stock still includes items reserved in this unsaved cart.
			for (const item of cart) {
				productStock[item.id] = (productStock[item.id] || 0) - Number(item.qty);
			}
			renderCategoryButtons();
			renderProducts();
			if (!products || products.length === 0) {
				if (grid)
					grid.innerHTML = '<div class="empty">No products available</div>';
			}
		} catch (err) {
			console.warn("loadProducts error", err);
			if (grid)
				grid.innerHTML = '<div class="empty">Could not load products</div>';
		} finally {
			if (grid) grid.setAttribute("aria-busy", "false");
		}
	}

	let category = "";
	const search = el("#posSearch");
	const status = message => el("#posStatus").textContent = message;
	const staff = !location.pathname.startsWith("/worker/");
	function button(label, click, className = "") {
		const b = document.createElement("button");
		b.textContent = label;
		b.className = className;
		b.onclick = click;
		return b;
	}
	function renderCategoryButtons() {
		const controls = el(".product-controls");
		const groups = [{ id: "", name: "All" }, { id: "popular", name: "Frequently bought" }, ...categories];
		if (!groups.some(g => String(g.id) === category)) category = "";
		controls.replaceChildren(...groups.map(g => {
			const id = String(g.id);
			const b = button(g.name, () => {
				category = id;
				search.value = "";
				renderCategoryButtons();
				renderProducts();
			}, "category-btn");
			b.classList.toggle("active", category === id);
			b.setAttribute("aria-pressed", String(category === id));
			return b;
		}));
	}
	function addProduct(p) {
		if (!(productStock[p.id] > 0)) return status("No more sellable stock for " + p.name);
		status("");
		addToCart({ id: p.id, name: p.name, price: Number(p.price), qty: 1 });
	}
	function renderProducts() {
		const grid = el(".product-grid");
		grid.replaceChildren();
		const term = search.value.trim().toLowerCase();
		const group = categories.find(g => String(g.id) === category);
		let list = products.filter(p => term
			? [p.name, p.sku].some(value => String(value || "").toLowerCase().includes(term))
			: !group || String(p.category_id) === category || p.category === group.name);
		list.sort((a,b) => a.name.localeCompare(b.name));
		if (!term && category === "popular") {
			list = list.filter(p => Number(p.frequency)).sort((a,b) => b.frequency - a.frequency).slice(0, 12);
		}
		if (!list.length) grid.textContent = term ? "No matching products." : "No products in this section yet.";
		for (const p of list) {
			const card = document.createElement("article");
			card.className = "product-card";
			const available = Math.max(0, productStock[p.id]);
			const image = document.createElement("div");
			image.className = "pos-photo";
			if (p.photo) {
				const img = new Image();
				img.alt = "";
				img.src = p.photo;
				image.append(img);
			} else {
				image.textContent = p.name.slice(0, 1).toUpperCase();
			}
			const heading = document.createElement("h3");
			heading.textContent = p.name;
			const price = document.createElement("p");
			price.textContent = "₱" + Number(p.price).toFixed(2);
			const stock = document.createElement("small");
			stock.textContent = [p.sku, available ? available + " available" : "Out of stock"].filter(Boolean).join(" · ");
			const add = button("Add to cart", () => addProduct(p), "add-btn");
			add.disabled = !available;
			card.append(image, heading, price, stock, add);
			grid.append(card);
		}
	}
	search.oninput = () => {
		if (category) { category = ""; renderCategoryButtons(); }
		renderProducts();
	};
	search.onkeydown = e => {
		if (e.key !== "Enter" || e.repeat) return;
		e.preventDefault();
		const key = search.value.trim().toLowerCase();
		if (!key) return;
		const matches = products.filter(p => String(p.sku || "").toLowerCase() === key);
		if (matches.length !== 1) return status("Enter an exact, unique SKU or use Add to cart.");
		search.value = "";
		renderProducts();
		addProduct(matches[0]);
	};

	function renderCart() {
		const tbody = document.querySelector(".cart-list");
		const totalEl = document.getElementById("checkoutTotal");
		if (!tbody || !totalEl) return;
		tbody.innerHTML = "";
		let total = 0;
		cart.forEach((it, idx) => {
			total += it.price * it.qty;
			const tr = document.createElement("tr");
			tr.innerHTML = `<td>${escapeHtml(it.name)}</td><td>${it.qty}</td><td>₱${(it.price * it.qty).toFixed(2)}</td><td><button class="qty-btn add" data-i="${idx}">+</button><button class="qty-btn minus" data-i="${idx}">−</button><button class="qty-btn remove" data-i="${idx}">x</button></td>`;
			tbody.appendChild(tr);
		});
		totalEl.textContent = Number(total || 0).toFixed(2);
		const modalTotal = document.getElementById("checkoutTotalModal");
		if (modalTotal) modalTotal.textContent = Number(total || 0).toFixed(2);
		updateCartButtons();
	}

	function updateCartButtons() {
		const clearBtn = document.getElementById("clearCartBtn");
		const checkoutBtn = document.getElementById("checkoutBtn");
		const hasItems = Array.isArray(cart) && cart.length > 0;
		el("#hold").disabled = !hasItems;
		if (clearBtn) clearBtn.disabled = !hasItems;
		if (checkoutBtn) checkoutBtn.disabled = !hasItems;
	}

	function addToCart(item) {
		const pid = String(item.id);
		const avail = Number(productStock[pid] || 0);
		if (avail <= 0) {
			setFormError("checkoutFormError", "Product out of stock");
			return;
		}
		productStock[pid] = Math.max(0, avail - (item.qty || 1));
		const found = cart.find((c) => String(c.id) === String(item.id));
		if (found) found.qty += item.qty || 1;
		else cart.push(Object.assign({}, item));
		renderCart();
		renderProducts();
	}

	document.addEventListener("click", (e) => {
		const t = e.target;
		if (t.matches(".qty-btn.add")) {
			const i = Number(t.dataset.i);
			const pid = String(cart[i].id);
			const avail = Number(productStock[pid] || 0);
			if (avail <= 0) {
				status("No more stock available.");
				return;
			}
			cart[i].qty = Number(cart[i].qty || 0) + 1;
			productStock[pid] = Math.max(0, avail - 1);
			renderCart();
			renderProducts();
		}
		if (t.matches(".qty-btn.minus")) {
			const i = Number(t.dataset.i);
			const pid = String(cart[i].id);
			cart[i].qty = Math.max(0, Number(cart[i].qty || 0) - 1);
			if (cart[i].qty === 0) {
				productStock[pid] = Number(productStock[pid] || 0) + 1;
				cart.splice(i, 1);
			} else {
				productStock[pid] = Number(productStock[pid] || 0) + 1;
			}
			renderCart();
			renderProducts();
		}
		if (t.matches(".qty-btn.remove")) {
			const i = Number(t.dataset.i);
			const pid = String(cart[i].id);
			productStock[pid] =
				Number(productStock[pid] || 0) + Number(cart[i].qty || 0);
			cart.splice(i, 1);
			renderCart();
			renderProducts();
		}
		if (t.id === "clearCartBtn") {
			cart.forEach((item) => {
				const pid = String(item.id);
				productStock[pid] =
					Number(productStock[pid] || 0) + Number(item.qty || 0);
			});
			cart = [];
			checkoutId = null;
			resetPayment();
			renderCart();
			renderProducts();
		}
		if (t.id === "checkoutBtn") {
			if (cart.length === 0) {
				setFormError("checkoutFormError", "Cart is empty");
				return;
			}
			const modal = el("#checkoutModal");
			el("#reviewOrder").textContent = cart.map(c => c.qty + " × " + c.name).join(", ");
			updateChange();
			if (modal) modal.style.display = "flex";
		}
	});

	el("#paymentMethod")?.addEventListener("change", (ev) => {
		const v = ev.target.value;
		el("#cashInputContainer").style.display = v === "cash" ? "block" : "none";
	});
	let submitting = false;
	let checkoutId;
	const dialog = el("#posTools");
	const panel = el("#toolBody");
	function openTools(title) {
		el("#toolTitle").textContent = title;
		panel.replaceChildren();
		dialog.style.display = "flex";
	}
	function closeTools() { dialog.style.display = "none"; panel.replaceChildren(); }
	el("#closeTools").onclick = closeTools;
	function row(text) {
		const box = document.createElement("div");
		box.className = "tool-row";
		const label = document.createElement("span");
		label.textContent = text;
		box.append(label);
		panel.append(box);
		return box;
	}
	async function api(path, data, method = "POST") {
		const response = await fetch("/api/" + path, data ? {
			method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
		} : {});
		const result = await response.json();
		if (!response.ok) throw Error(result.error || "Please try again.");
		return result;
	}
	let heldKey;
	const held = () => JSON.parse(localStorage.getItem(heldKey) || "[]");
	function saveHeld(orders) {
		localStorage.setItem(heldKey, JSON.stringify(orders));
		el("#held").textContent = "Held (" + orders.length + ") · F6";
	}
	api("auth/me").then(({user}) => {
		heldKey = "bakery:held:" + user.id;
		el("#held").textContent = "Held (" + held().length + ") · F6";
	}).catch(() => status("Could not access held orders."));
	el("#hold").onclick = () => {
		if (!heldKey || !cart.length || checkoutId) return status("Hold an unpaid cart before submitting payment.");
		try {
			saveHeld([...held(), { date: new Date().toLocaleString(), items: cart }]);
			el("#clearCartBtn").click();
			status("Order held on this device. Stock is not reserved.");
		} catch { status("Unable to store this order. Cart retained."); }
	};
	el("#held").onclick = () => {
		if (!heldKey) return;
		openTools("Held orders");
		const orders = held();
		if (!orders.length) panel.textContent = "No held orders on this device.";
		orders.forEach((order,i) => {
			const box = row(order.date + " · " + order.items.map(it => it.qty + " × " + it.name).join(", "));
			const remove = () => { orders.splice(i,1); saveHeld(orders); };
			box.append(button("Resume", async () => {
				if (cart.length) return alert("Hold or clear the current cart first.");
				const fresh = await api("pos-catalog").catch(() => null);
				if (!box.isConnected || dialog.style.display !== "flex") return;
				if (!fresh || cart.length) return alert("Could not refresh stock. Try again.");
				const next = order.items.map(it => {
					const p = fresh.find(p => p.id === it.id);
					return p && { id:p.id, name:p.name, qty:it.qty, price:Number(p.price) };
				});
				if (next.includes(undefined)) return alert("A product is no longer available.");
				const blocked = next.filter(it => it.qty > Number(fresh.find(p => p.id === it.id).available));
				if (blocked.length && !confirm("Insufficient stock for " + blocked.map(it => it.name).join(", ") + ". Resume to adjust quantities?")) return;
				remove();
				cart = next;
				closeTools();
				renderCart();
				await loadProducts();
				status("Resumed at current prices. Check quantities before payment.");
			}), button("Discard", () => {
				if (confirm("Discard this held order?")) { remove(); el("#held").click(); }
			}));
		});
	};

	el("#photos").hidden = !staff;
	el("#photos").onclick = () => {
		openTools("Product photos");
		for (const p of products) {
			const box = row(p.name);
			const file = document.createElement("input");
			file.type = "file";
			file.accept = "image/png,image/jpeg,image/webp";
			file.setAttribute("aria-label", "Photo for " + p.name);
			async function save(photo) {
				await api("product-photo/" + p.id, { photo }, "PUT");
				closeTools();
				await loadProducts();
			}
			file.onchange = async () => {
				if (!file.files.length) return;
				try {
					const img = await createImageBitmap(file.files[0]);
					const canvas = document.createElement("canvas");
					canvas.width = 320;
					canvas.height = 180;
					const scale = Math.max(320/img.width,180/img.height);
					canvas.getContext("2d").drawImage(img,(320-img.width*scale)/2,(180-img.height*scale)/2,img.width*scale,img.height*scale);
					img.close();
					await save(canvas.toDataURL("image/jpeg",0.8));
				} catch (err) { alert(err.message); }
			};
			box.append(file);
			if (p.photo) box.append(button("Remove", () => save("").catch(err => alert(err.message))));
		}
	};

	function correction(sale, kind) {
		openTools(kind === "void" ? "Void sale" : "Refund sale");
		row(sale.receipt_no + " · ₱" + sale.total);
		const form = document.createElement("form");
		form.innerHTML = `<p>${kind === "void" ? "Only void an unfulfilled sale. Stock returns to the original batches." : "Record a full refund. Returned goods stay out of inventory."} Handle any money transfer separately.</p>
			<label>Reason<input required name="reason" maxlength="255"></label>
			<label>Manager or admin username<input required name="username" autocomplete="off"></label>
			<label>Approval password<input required name="password" type="password" autocomplete="off"></label>
			<p role="alert" class="error"></p><button>Approve ${kind}</button>`;
		panel.append(form);
		form.onsubmit = async e => {
			e.preventDefault();
			const submit = form.querySelector("button");
			submit.disabled = true;
			try {
				await api("transactions/" + sale.id + "/correct", { kind, ...Object.fromEntries(new FormData(form)) });
				closeTools();
				status("Recorded " + kind + " for " + sale.receipt_no);
				await loadProducts();
			} catch (err) {
				form.querySelector(".error").textContent = err.message;
				form.elements.password.value = "";
			} finally { submit.disabled = false; }
		};
	}
	async function historyPage(q = "", offset = 0) {
		openTools("Transaction history");
		const form = document.createElement("form");
		form.className = "pos-tools";
		form.innerHTML = '<input type="search" aria-label="Receipt number" placeholder="Receipt number"><button>Search</button>';
		const input = form.querySelector("input");
		input.value = q;
		form.onsubmit = event => { event.preventDefault(); historyPage(input.value); };
		panel.append(form);
		try {
			const result = await api("transactions?" + new URLSearchParams({ q, offset }));
			if (!form.isConnected) return;
			if (!result.sales.length) row("No matching receipts.");
			for (const sale of result.sales) {
				const box = row([sale.receipt_no, new Date(sale.date).toLocaleString(), sale.cashier,
					"₱" + sale.total, sale.payment_method, sale.kind?.toUpperCase(), sale.reason].filter(Boolean).join(" · "));
				box.append(button("Receipt", async () => {
					try {
						const result = await api("transactions/" + sale.id);
						closeTools();
						showReceipt(result, true);
					} catch(err) { alert(err.message); }
				}));
				if (!sale.kind) {
					box.append(button("Refund", () => correction(sale, "refund")));
					if (sale.tracked) box.append(button("Void", () => correction(sale, "void")));
				}
			}
			if (offset) panel.append(button("Newer", () => historyPage(q,offset-20)));
			if (result.more) panel.append(button("Older", () => historyPage(q,offset+20)));
		} catch (err) { row(err.message); }
	}
	el("#history").onclick = () => historyPage();
	document.addEventListener("keydown", e => {
		if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
		if (e.key === "Escape" && dialog.style.display === "flex") return closeTools();
		if (qAll(".modal").some(m => m.getClientRects().length)) return;
		const action = { F2: () => search.focus(), F4: () => el("#hold").click(),
			F6: () => el("#held").click(), F8: () => el("#checkoutBtn").click() }[e.key];
		if (action) { e.preventDefault(); action(); }
	});

	const cashInput = el("#cashAmount");
	function updateChange() {
		const due = Math.round(finalTotal() * 100);
		const difference = Math.round(Number(cashInput.value) * 100) - due;
		el("#liveChange").textContent = (difference < 0 ? "Still due" : "Change") + " · ₱" + (Math.abs(difference)/100).toFixed(2);
	}
	cashInput.oninput = updateChange;
	el("#paymentMethod").addEventListener("change", updateChange);
	el("#discountType").addEventListener("change", updateChange);
	for (const amount of [0,20,50,100,200,500,1000]) {
		el("#quickCash").append(button(amount ? "₱" + amount : "Exact", () => {
			cashInput.value = (amount || finalTotal()).toFixed(2);
			updateChange();
		}));
	}
	el("#discountType").closest(".discount-fields").hidden = !staff;


	function finalTotal() {
		const gross = cart.reduce((sum, item) => sum + Math.round(item.price * 100) * item.qty, 0);
		const type = el("#discountType").value;
		const rate = { none: 0, senior: 20, pwd: 20, promo5: 5, promo10: 10, promo15: 15 }[type];
		const amount = (gross - Math.round(gross * rate / 100)) / 100;
		if (el("#discountType")) {
			el("#discountIdContainer").style.display = ["senior", "pwd"].includes(type) ? "block" : "none";
			el("#checkoutFinalTotalContainer").style.display = rate ? "block" : "none";
			el("#checkoutFinalTotal").textContent = amount.toFixed(2);
		}
		return amount;
	}

	function resetPayment() {
		el("#paymentMethod").value = "";
		el("#cashAmount").value = "";
		el("#cashInputContainer").style.display = "none";
		if (el("#discountType")) {
			el("#discountType").value = "none";
			el("#discountId").value = "";
		}
		finalTotal();
		setFormError("checkoutFormError", "");
	}

	function showReceipt({ sale, items }, copy = false) {
		el("#receiptHeading").textContent = [copy ? "Receipt copy" : "Receipt", sale.kind?.toUpperCase()].filter(Boolean).join(" · ");
		const money = value => value == null ? "—" : Number(value).toFixed(2);
		el("#receiptNumber").textContent = sale.receipt_no;
		el("#receiptDate").textContent = new Date(sale.date).toLocaleString();
		el("#receiptCashier").textContent = sale.cashier || el("#username")?.textContent || "";
		const body = el("#receiptItems tbody");
		body.replaceChildren();
		for (const item of items) {
			const product = products.find(p => p.id === item.product_id);
			const entry = cart.find(c => c.id === item.product_id);
			const row = body.insertRow();
			const values = [item.name || product?.name || entry?.name || "Product #" + item.product_id, item.sku ?? product?.sku ?? "", item.quantity, "₱" + money(item.price)];
			if (el("#receiptSubtotal")) values.push("₱" + money(item.total));
			for (const value of values) row.insertCell().textContent = value;
		}
		el("#receiptTotal").textContent = money(sale.total);
		el("#receiptMethod").textContent = sale.payment_method?.toUpperCase() || "Not recorded";
		el("#receiptPaid").textContent = money(sale.amount_paid);
		el("#receiptChange").textContent = money(sale.change_due);
		el("#changeInfo").style.display = sale.payment_method === "cash" ? "block" : "none";
		if (el("#receiptSubtotal")) {
			const net = Math.round(Number(sale.total) * 100 / 1.12) / 100;
			el("#receiptSubtotal").textContent = money(net);
			el("#receiptVAT").textContent = money(sale.total - net);
			el("#receiptDiscount").textContent = money(sale.discount_amount);
			const id = copy ? "" : el("#discountId").value.trim();
			el("#receiptDiscountId").textContent = id;
			el("#receiptDiscountIdContainer").style.display = !copy && ["senior", "pwd"].includes(sale.discount_type) && id ? "block" : "none";
		}
		el("#checkoutModal").style.display = "none";
		el("#receiptModal").style.display = "flex";
	}


	el("#resetBtn")?.addEventListener("click", resetPayment);
	el("#completeBtn")?.addEventListener("click", async () => {
		if (submitting || !cart.length) return;
		const method = el("#paymentMethod").value;
		if (!method) return setFormError("checkoutFormError", "Choose a payment method.");
		const total = finalTotal();
		const cash = el("#cashAmount").value;
		if (method === "cash" && (!cash || Number(cash) < total)) {
			return setFormError("checkoutFormError", "Insufficient cash.");
		}

		// Keep this ID on an uncertain network result so a retry returns the same receipt.
		checkoutId ??= Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, "0")).join("");
		const payload = {
			checkout_id: checkoutId, payment_method: method,
			cash_received: method === "cash" ? cash : null,
			discount_type: el("#discountType")?.value || "none", total,
			items: cart.map(c => ({ product_id: c.id, quantity: c.qty, price: c.price })),
		};
		submitting = true;
		const controls = qAll("#checkoutModal button, #checkoutModal select, #checkoutModal input");
		controls.forEach(control => control.disabled = true);
		el("#completeBtn").setAttribute("aria-busy", "true");
		el("#checkoutSpinner").style.display = "inline-block";
		setFormError("checkoutFormError", "");
		try {
			const response = await fetch("/api/sales", {
				method: "POST", headers: { "Content-Type": "application/json" },
				signal: AbortSignal.timeout(30000),
				body: JSON.stringify(payload),
			});
			if (response.status === 401) return setFormError("checkoutFormError", "Session expired. Sign in again.");
			const result = await response.json();
			if (!response.ok) {
				if (response.status === 400 || response.status === 409) checkoutId = null;
				setFormError("checkoutFormError", result.error || "Checkout failed. Retry the same order.");
				return;
			}
			showReceipt(result);
			checkoutId = null;
			cart = [];
			renderCart();
			resetPayment();
		} catch (err) {
			setFormError("checkoutFormError", "Could not confirm payment. Retry the same order to retrieve its receipt.");
		} finally {
			submitting = false;
			controls.forEach(control => control.disabled = false);
			el("#completeBtn").setAttribute("aria-busy", "false");
			el("#checkoutSpinner").style.display = "none";
			loadProducts();
		}
	});

	el("#closeCheckout")?.addEventListener("click", () => {
		if (!submitting) el("#checkoutModal").style.display = "none";
	});

	el("#closeReceipt")?.addEventListener("click", () => {
		el("#receiptModal").style.display = "none";
	});
	// Print receipt function
	el("#printReceiptBtn")?.addEventListener("click", () => {
		// Hide modal close button before printing
		const closeBtn = el("#closeReceipt");
		if (closeBtn) closeBtn.style.display = "none";

		window.print();

		// Show close button again after printing
		if (closeBtn) closeBtn.style.display = "inline";
	});


	document.addEventListener("keydown", (ev) => {
		if (ev.key === "Escape") {
			const rm = el("#receiptModal");
			if (rm && rm.style.display === "flex") rm.style.display = "none";
		}
	});

	document.addEventListener("DOMContentLoaded", () => {
		loadProducts()
			.then(() => renderCart())
			.catch(() => {});
	});
})();
