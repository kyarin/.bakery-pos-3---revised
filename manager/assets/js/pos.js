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
	async create(route, body) {
		const res = await fetch(`${this.base}/${route}`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		});
		if (res.status === 401) {
			window.location.href = "/login.html";
			return null;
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
	function getErrorMessage(err) {
		if (!err) return "";
		if (err instanceof Error && err.message) {
			try {
				const p = JSON.parse(err.message);
				return p.error || p.message || err.message;
			} catch (e) {}
			return err.message;
		}
		if (typeof err === "string") return err;
		if (typeof err === "object")
			return err.error || err.message || JSON.stringify(err);
		return String(err);
	}

	window.onBakeryChange(["products", "inventory", "categories", "sales"], loadProducts);

	async function loadProducts() {
		const grid = el(".product-grid");
		if (grid) grid.setAttribute("aria-busy", "true");
		try {
			products = (await apiClient.getAll("products")) || [];
			categories = (await apiClient.getAll("categories")) || [];
			const inv = (await apiClient.getAll("inventory")) || [];
			productStock = {};
			inv.forEach((r) => {
				const pid = String(r.product_id || "");
				productStock[pid] = (productStock[pid] || 0) + Number(r.quantity || 0);
			});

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

	async function refreshInventoryFromServer() {
		try {
			const invRows = (await apiClient.getAll("inventory")) || [];
			productStock = {};
			invRows.forEach((r) => {
				const pid = String(r.product_id || "");
				productStock[pid] = (productStock[pid] || 0) + Number(r.quantity || 0);
			});
			renderProducts(products);
		} catch (e) {
			console.warn("refreshInventory failed", e);
		}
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
			renderCart();
			renderProducts(products);
		}
		if (t.id === "checkoutBtn") {
			if (cart.length === 0) {
				setFormError("checkoutFormError", "Cart is empty");
				return;
			}
			const modal = el("#checkoutModal");
			if (modal) modal.style.display = "flex";
		}
	});

	el("#paymentMethod")?.addEventListener("change", (ev) => {
		const v = ev.target.value;
		el("#cashInputContainer").style.display = v === "cash" ? "block" : "none";
	});
	el("#resetBtn")?.addEventListener("click", () => {
		el("#paymentMethod").value = "";
		el("#cashAmount").value = "";
		setFormError("checkoutFormError", "");
	});

	el("#completeBtn")?.addEventListener("click", async () => {
		const btn = el("#completeBtn");
		try {
			const method = el("#paymentMethod").value;
			if (!method) {
				setFormError("checkoutFormError", "Choose payment method");
				return;
			}
			const total = Number(
				document.getElementById("checkoutTotal").textContent || "0",
			);
			let cash = null;
			if (method === "cash") {
				cash = Number(el("#cashAmount").value || 0);
				if (isNaN(cash) || cash < total) {
					setFormError("checkoutFormError", "Insufficient cash");
					return;
				}
			}

			const items = cart.map((c) => ({
				product_id: c.id,
				quantity: c.qty,
				price: c.price,
				total: Number(c.price || 0) * Number(c.qty || 0),
			}));

			if (btn) {
				btn.disabled = true;
				const spinner = el("#checkoutSpinner");
				if (spinner) spinner.style.display = "inline-block";
				btn.setAttribute("aria-busy", "true");
			}

			const payload = { items, total: total, date: new Date().toISOString() };
			const res = await apiClient.create("sales", payload);

			try {
				const appliedItems =
					res && res.items && Array.isArray(res.items) && res.items.length
						? res.items
						: items;
				appliedItems.forEach((it) => {
					const pid = String(it.product_id || it.productId || it.id || "");
					const qty = Number(it.quantity || it.qty || 0);
					if (!pid) return;
					productStock[pid] = Math.max(0, Number(productStock[pid] || 0) - qty);
				});
				renderProducts(products);
			} catch (e) {
				console.warn("optimistic local decrement failed", e);
			}

			await refreshInventoryFromServer();

			el("#receiptNumber").textContent =
				res && res.sale && res.sale.receipt_no
					? res.sale.receipt_no
					: res.receipt_no || "";
			el("#receiptDate").textContent = new Date().toLocaleString();
			const rtbody = document.querySelector("#receiptItems tbody");
			rtbody.innerHTML = "";
			let rtotal = 0;
			items.forEach((it) => {
				const prod = products.find((p) => p.id === it.product_id) || {};
				const tr = document.createElement("tr");
				tr.innerHTML = `<td>${escapeHtml(prod.name || "")}</td><td>${escapeHtml(prod.sku || "")}</td><td>${it.quantity}</td><td>₱${it.price.toFixed(2)}</td>`;
				rtbody.appendChild(tr);
				rtotal += it.total;
			});
			el("#receiptTotal").textContent = Number(rtotal).toFixed(2);
			
			const methodEl = el("#receiptMethod");
			const paidEl = el("#receiptPaid");
			if (methodEl)
				methodEl.textContent = method ? String(method).toUpperCase() : "";
			if (paidEl)
				paidEl.textContent =
					cash !== null ? Number(cash).toFixed(2) : Number(rtotal).toFixed(2);
			if (cash !== null) {
				el("#receiptChange").textContent = (cash - total).toFixed(2);
				el("#changeInfo").style.display = "block";
			} else {
				el("#changeInfo").style.display = "none";
			}
			
			try {
				const rc = el("#receiptCashier");
				if (rc && (!rc.textContent || rc.textContent.trim() === "")) {
					const r = await fetch("/api/auth/me");
					if (r && r.ok) {
						const j = await r.json();
						const user = j && j.user ? j.user : j;
						const name =
							(user && (user.fullName || user.name || user.username)) || "";
						if (name) rc.textContent = name;
					}
				}
			} catch (e) {}
			cart = [];
			renderCart();
			el("#checkoutModal").style.display = "none";
			el("#receiptModal").style.display = "flex";
		} catch (err) {
			await refreshInventoryFromServer();
			setFormError(
				"checkoutFormError",
				getErrorMessage(err) || "Checkout failed",
			);
		} finally {
			if (btn) {
				btn.disabled = false;
				const spinner = el("#checkoutSpinner");
				if (spinner) spinner.style.display = "none";
				btn.removeAttribute("aria-busy");
			}
		}
	});

	el("#closeCheckout")?.addEventListener("click", () => {
		el("#checkoutModal").style.display = "none";
	});

	el("#closeReceipt")?.addEventListener("click", () => {
		el("#receiptModal").style.display = "none";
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
