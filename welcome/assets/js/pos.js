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
			const active = el(".category-btn.active")?.dataset.categoryId;
			renderCategoryButtons();
			const button = active && Array.from(qAll(".category-btn")).find(b => b.dataset.categoryId === active);
			if (button) button.click();
			else renderProducts(products);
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

	function renderCategoryButtons() {
		const container = el(".product-controls");
		if (!container) return;
		container.innerHTML = "";
		const allBtn = document.createElement("button");
		allBtn.className = "category-btn active";
		allBtn.textContent = "All";
		allBtn.addEventListener("click", () => {
			qAll(".category-btn").forEach((b) => b.classList.remove("active"));
			allBtn.classList.add("active");
			renderProducts(products);
		});
		container.appendChild(allBtn);
		categories.forEach((c) => {
			const b = document.createElement("button");
			b.className = "category-btn";
			b.dataset.categoryId = c.id;
			b.textContent = c.name || String(c);
			b.dataset.cid = c.id || c.name;
			b.addEventListener("click", () => {
				qAll(".category-btn").forEach((bb) => bb.classList.remove("active"));
				b.classList.add("active");
				const filtered = products.filter(
					(p) =>
						String(p.category_id) === String(c.id) ||
						String(p.category) === String(c.name),
				);
				renderProducts(filtered);
			});
			container.appendChild(b);
		});
	}

	function renderProducts(list) {
		const grid = el(".product-grid");
		if (!grid) return;
		grid.innerHTML = "";

		const sorted = Array.isArray(list)
			? list.slice().sort((a, b) => {
					const an = a && a.name ? String(a.name).toLowerCase() : "";
					const bn = b && b.name ? String(b.name).toLowerCase() : "";
					return an.localeCompare(bn);
				})
			: [];
		sorted.forEach((p) => {
			const card = document.createElement("div");
			card.className = "product-card";
			const avail = Number(productStock[String(p.id)] || 0);
			const availHtml =
				avail <= 0
					? '<span class="oos">(Out of stock)</span>'
					: `<span class="avail">(${avail} available)</span>`;
			card.innerHTML = `<h3>${escapeHtml(p.name)}</h3><p>₱${Number(p.price || 0).toFixed(2)} <span style="margin-left:8px">${availHtml}</span></p><button class="add-btn">Add to Cart</button>`;
			const btn = card.querySelector(".add-btn");
			if (avail <= 0) btn.disabled = true;
			btn.addEventListener("click", () =>
				addToCart({
					id: p.id,
					name: p.name,
					price: Number(p.price || 0),
					qty: 1,
				}),
			);
			grid.appendChild(card);
		});
	}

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
		renderProducts(products);
	}

	document.addEventListener("click", (e) => {
		const t = e.target;
		if (t.matches(".qty-btn.add")) {
			const i = Number(t.dataset.i);
			const pid = String(cart[i].id);
			const avail = Number(productStock[pid] || 0);
			if (avail <= 0) {
				setFormError("checkoutFormError", "No more stock available");
				return;
			}
			cart[i].qty = Number(cart[i].qty || 0) + 1;
			productStock[pid] = Math.max(0, avail - 1);
			renderCart();
			renderProducts(products);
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
			renderProducts(products);
		}
		if (t.matches(".qty-btn.remove")) {
			const i = Number(t.dataset.i);
			const pid = String(cart[i].id);
			productStock[pid] =
				Number(productStock[pid] || 0) + Number(cart[i].qty || 0);
			cart.splice(i, 1);
			renderCart();
			renderProducts(products);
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
			renderProducts(products);
		}
		if (t.id === "checkoutBtn") {
			if (cart.length === 0) {
				setFormError("checkoutFormError", "Cart is empty");
				return;
			}
			const modal = el("#checkoutModal");
			finalTotal();
			if (modal) modal.style.display = "flex";
		}
	});

	el("#paymentMethod")?.addEventListener("change", (ev) => {
		const v = ev.target.value;
		el("#cashInputContainer").style.display = v === "cash" ? "block" : "none";
	});
	let submitting = false;
	let checkoutId;

	function finalTotal() {
		const gross = cart.reduce((sum, item) => sum + Math.round(item.price * 100) * item.qty, 0);
		const discounted = (el("#discountType")?.value || "none") !== "none";
		const amount = (gross - (discounted ? Math.round(gross / 5) : 0)) / 100;
		if (el("#discountType")) {
			el("#discountIdContainer").style.display = discounted ? "block" : "none";
			el("#checkoutFinalTotalContainer").style.display = discounted ? "block" : "none";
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

	function showReceipt({ sale, items }) {
		const money = value => Number(value).toFixed(2);
		el("#receiptNumber").textContent = sale.receipt_no;
		el("#receiptDate").textContent = new Date(sale.date).toLocaleString();
		el("#receiptCashier").textContent = el("#username")?.textContent || "";
		const body = el("#receiptItems tbody");
		body.replaceChildren();
		for (const item of items) {
			const product = products.find(p => p.id === item.product_id);
			const entry = cart.find(c => c.id === item.product_id);
			const row = body.insertRow();
			const values = [entry?.name || product?.name, product?.sku || "", item.quantity, "₱" + money(item.price)];
			if (el("#receiptSubtotal")) values.push("₱" + money(item.total));
			for (const value of values) row.insertCell().textContent = value;
		}
		el("#receiptTotal").textContent = money(sale.total);
		el("#receiptMethod").textContent = sale.payment_method.toUpperCase();
		el("#receiptPaid").textContent = money(sale.amount_paid);
		el("#receiptChange").textContent = money(sale.change_due);
		el("#changeInfo").style.display = sale.payment_method === "cash" ? "block" : "none";
		if (el("#receiptSubtotal")) {
			const net = Math.round(Number(sale.total) * 100 / 1.12) / 100;
			el("#receiptSubtotal").textContent = money(net);
			el("#receiptVAT").textContent = money(sale.total - net);
			el("#receiptDiscount").textContent = money(sale.discount_amount);
			const id = el("#discountId").value.trim();
			el("#receiptDiscountId").textContent = id;
			el("#receiptDiscountIdContainer").style.display = sale.discount_type !== "none" && id ? "block" : "none";
		}
		el("#checkoutModal").style.display = "none";
		el("#receiptModal").style.display = "flex";
	}

	el("#discountType")?.addEventListener("change", finalTotal);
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
