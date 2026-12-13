import { useFilter, ask, notify, Skeleton } from "../feedback";
import { Fragment, useState, useEffect, useRef } from "react";
import {
	RequestError,
	api,
	client,
	Row,
	stamp,
	useActor,
	useData,
	useRows,
	Modal,
	Field,
	Form,
	Table,
	money,
} from "../shared";
type Line = { id: number; name: string; price: number; qty: number };
type Held = { date: string; items: Line[] };
function read<T>(store: Storage, key: string, fallback: T): T {
	try {
		return JSON.parse(store.getItem(key) || "null") ?? fallback;
	} catch {
		return fallback;
	}
}
const token = () =>
	Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
		n.toString(16).padStart(2, "0"),
	).join("");
const discounts: Record<string, number> = {
	none: 0,
	senior: 20,
	pwd: 20,
	promo5: 5,
	promo10: 10,
	promo15: 15,
};
function History({ receipt }: { receipt: (data: Row) => void }) {
	const [q, search] = useFilter("receipt-search", ""),
		[offset, page] = useState(0),
		[sale, pick] = useState<Row>();
	const data = useData<Row>(
		"transactions?q=" + encodeURIComponent(q) + "&offset=" + offset,
	).data;
	return (
		<>
			<div className="tool-row">
				<input
					placeholder="Search receipts"
					value={q}
					onChange={(e) => {
						search(e.target.value);
						page(0);
					}}
				/>
				<button disabled={!offset} onClick={() => page(offset - 20)}>
					Previous
				</button>
				<button disabled={!data?.more} onClick={() => page(offset + 20)}>
					Next
				</button>
			</div>
			<Table
				headers={["Receipt", "Date", "Cashier", "Amount", "Actions"]}
				rows={(data?.sales || []).map((s: Row) => [
					s.receipt_no,
					stamp(s.date),
					s.cashier,
					money(s.total),
					<div className="action-buttons">
						<button
							onClick={async () => {
								try {
									receipt(await api("transactions/" + s.id));
								} catch (e) {
									notify((e as Error).message);
								}
							}}
						>
							Reprint
						</button>
						{s.kind || <button onClick={() => pick(s)}>Refund / void</button>}
					</div>,
				])}
			/>
			{sale && (
				<Modal
					title={"Manager approval · " + sale.receipt_no}
					close={() => pick(undefined)}
				>
					<Form
						label="Confirm correction"
						submit={async (d) => {
							await api("transactions/" + sale.id + "/correct", d);
							pick(undefined);
						}}
					>
						<Field
							name="kind"
							label="Correction"
							options={
								sale.tracked
									? [
											["refund", "Refund without restocking"],
											["void", "Void and return stock"],
										]
									: [["refund", "Refund without restocking"]]
							}
						/>
						<Field name="reason" label="Reason" />
						<Field name="username" label="Manager username" />
						<Field name="password" label="Manager password" type="password" />
					</Form>
				</Modal>
			)}
		</>
	);
}
function Receipt({ data, products }: { data: Row; products: Row[] }) {
	const { sale: s, items } = data;
	const actor = useActor();
	return (
		<section className="receipt">
			<h2>Golden Crumb Bakery</h2>
			<p>
				{s.receipt_no} · {stamp(s.date)} · {s.cashier || actor.fullName}
			</p>
			<strong>
				{s.kind} {s.reason}
			</strong>
			<Table
				headers={["Product", "Qty", "Price", "Amount"]}
				rows={items.map((l: Row) => [
					l.name ||
						products.find((p) => p.id === l.product_id)?.name ||
						l.product_id,
					l.quantity,
					money(l.price),
					money(l.price * l.quantity),
				])}
			/>
			<p>
				Discount · {s.discount_type} {money(s.discount_amount || 0)}
			</p>
			<h3>Total {money(s.total)}</h3>
			<p>VAT included {money(s.total - s.total / 1.12)}</p>
			<p>
				{s.payment_method} · Paid {money(s.amount_paid ?? s.total)} · Change{" "}
				{money(s.change_due || 0)}
			</p>
			<button onClick={() => window.print()}>Print receipt</button>
		</section>
	);
}
async function photo(id: number, file?: File) {
	let photo = "";
	if (file) {
		const img = await createImageBitmap(file);
		const c = document.createElement("canvas");
		c.width = 320;
		c.height = 180;
		const scale = Math.max(320 / img.width, 180 / img.height),
			w = img.width * scale,
			h = img.height * scale;
		c.getContext("2d")!.drawImage(img, (320 - w) / 2, (180 - h) / 2, w, h);
		img.close();
		photo = c.toDataURL("image/jpeg", 0.8);
	}
	await api("product-photo/" + id, { photo }, "PUT");
	await client.invalidateQueries({ queryKey: ["pos-catalog"] });
}
function ProductPhotos({ products }: { products: Row[] }) {
	const [query, search] = useState(""),
		[saving, setSaving] = useState(false),
		[message, setMessage] = useState("");
	async function save(product: Row, file?: File) {
		setSaving(true);
		try {
			await photo(product.id, file);
			setMessage(product.name + (file ? " photo saved." : " photo removed."));
		} catch (error) {
			setMessage((error as Error).message);
		} finally {
			setSaving(false);
		}
	}
	const matches = products.filter((p) =>
		[p.name, p.sku]
			.join(" ")
			.toLowerCase()
			.includes(query.trim().toLowerCase()),
	);
	return (
		<>
			<input
				type="search"
				placeholder="Search by product or SKU"
				aria-label="Search product photos"
				value={query}
				onChange={(e) => search(e.target.value)}
			/>
			<div role="status">{saving ? "Saving…" : message}</div>
			{!matches.length && <p>No matching products.</p>}
			{matches.map((p) => (
				<div className="photo-row" key={p.id}>
					<div className="pos-photo">
						{p.photo ? <img src={p.photo} alt={p.name} /> : p.name[0]}
					</div>
					<div>
						<strong>{p.name}</strong>
						<br />
						<small>{p.sku}</small>
					</div>
					<input
						type="file"
						disabled={saving}
						aria-label={"Photo for " + p.name}
						accept="image/jpeg,image/png,image/webp"
						onChange={(e) => {
							const file = e.target.files?.[0];
							e.target.value = "";
							if (file) save(p, file);
						}}
					/>
					{p.photo && (
						<button
							disabled={saving}
							onClick={async () => {
								if (
									await ask(
										"Remove the photo for " + p.name + "?",
										"Remove photo",
									)
								)
									save(p);
							}}
						>
							Remove
						</button>
					)}
				</div>
			))}
		</>
	);
}
export default function POS() {
	const actor = useActor(),
		catalog = useData("pos-catalog"),
		products = catalog.data ?? [],
		cats = useRows("categories");
	const key = "bakery:cart:" + actor.id,
		store = "bakery:held:" + actor.id;
	const [cart, set] = useState<Line[]>(() => read(sessionStorage, key, [])),
		[held, save] = useState<Held[]>(() => read(localStorage, store, []));
	const [q, search] = useFilter("q", ""),
		[cat, filter] = useFilter("cat", "All"),
		[modal, show] = useState(""),
		[receipt, print] = useState<Row>();
	const [method, pay] = useState("cash"),
		[cash, tender] = useState(""),
		[discount, apply] = useState("none");
	const input = useRef<HTMLInputElement>(null),
		busy = useRef(false);
	const gross = cart.reduce((v, l) => v + Math.round(l.price * 100) * l.qty, 0);
	const total = (gross - Math.round((gross * discounts[discount]) / 100)) / 100;
	function update(lines: Line[]) {
		sessionStorage.setItem(key, JSON.stringify(lines));
		sessionStorage.removeItem(key + ":token");
		set(lines);
	}
	function keep(list: Held[]) {
		localStorage.setItem(store, JSON.stringify(list));
		save(list);
	}
	function add(p: Row, n = 1) {
		if (sessionStorage.getItem(key + ":token"))
			return notify("Check transactions before changing a submitted order.");
		const rest = cart.filter((l) => l.id !== p.id),
			qty = (cart.find((l) => l.id === p.id)?.qty || 0) + n;
		if (n > 0 && qty > Number(p.available))
			return notify("Insufficient stock.");
		const line = { id: p.id, name: p.name, qty, price: Number(p.price) };
		update(
			qty <= 0
				? rest
				: rest.length === cart.length
					? [...cart, line]
					: cart.map((l) => (l.id === p.id ? line : l)),
		);
	}
	function hold() {
		if (sessionStorage.getItem(key + ":token"))
			return notify("Check transactions before changing a submitted order.");
		if (cart.length) {
			keep([...held, { date: new Date().toISOString(), items: cart }]);
			update([]);
		}
	}
	function resume(h: Held) {
		if (cart.length) return notify("Hold or clear your current order first.");
		const items = h.items.map((l) => ({
			...l,
			price: Number(products.find((p) => p.id === l.id)?.price),
		}));
		if (
			items.some(
				(l) => !products.some((p) => p.id === l.id && p.available >= l.qty),
			)
		)
			return notify("One or more items are unavailable.");
		update(items);
		keep(held.filter((v) => v !== h));
		show("");
	}
	function checkout() {
		if (cart.length) {
			tender("");
			apply("none");
			pay("cash");
			show("Checkout");
		}
	}
	useEffect(() => {
		function shortcut(e: KeyboardEvent) {
			if (document.querySelector("dialog[open]")) return;
			const shortcuts: Record<string, () => void> = {
				F2: () => input.current?.focus(),
				F4: hold,
				F6: () => show("Held orders"),
				F8: checkout,
			};
			if (shortcuts[e.key]) {
				e.preventDefault();
				shortcuts[e.key]();
			}
		}
		window.addEventListener("keydown", shortcut);
		return () => window.removeEventListener("keydown", shortcut);
	});
	let list = products.filter(
		(p) =>
			(cat === "All" || cat === "Frequent" || p.category_id == cat) &&
			[p.name, p.sku].join(" ").toLowerCase().includes(q.toLowerCase()),
	);
	if (cat === "Frequent")
		list = list
			.filter((p) => p.frequency > 0)
			.sort((a, b) => b.frequency - a.frequency)
			.slice(0, 12);
	const groups = new Map<string, { title: string; items: Row[] }>();
	if (cat === "Frequent") {
		groups.set(cat, { title: "Frequently bought", items: list });
	} else {
		for (const c of cats)
			groups.set(String(c.id), { title: c.name, items: [] });
		const other = { title: "Uncategorized", items: [] as Row[] };
		groups.set("other", other);
		for (const p of list)
			(groups.get(String(p.category_id)) ?? other).items.push(p);
	}
	const display = (data: Row) => {
		print(data);
		show("Receipt");
	};
	return (
		<div className="pos-container">
			<div className="pos-tools">
				<input
					ref={input}
					type="search"
					placeholder="Search or scan SKU · F2"
					value={q}
					onChange={(e) => search(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Enter") {
							const p = products.find(
								(x) => x.sku && x.sku.toLowerCase() === q.trim().toLowerCase(),
							);
							if (p) {
								add(p);
								search("");
							} else notify("SKU not found.");
						}
					}}
				/>
				<button onClick={() => show("Held orders")}>
					Held orders ({held.length}) · F6
				</button>
				<button onClick={() => show("Transactions")}>Transactions</button>
				{actor.role !== "worker" && (
					<button onClick={() => show("Product photos")}>Product photos</button>
				)}
			</div>
			<div className="product-controls">
				{[
					{ id: "All", name: "All" },
					{ id: "Frequent", name: "Frequently bought" },
					...cats,
				].map((c) => (
					<button
						className={
							cat === String(c.id) ? "category-btn active" : "category-btn"
						}
						key={c.id}
						aria-pressed={cat === String(c.id)}
						onClick={() => filter(String(c.id))}
					>
						{c.name}
					</button>
				))}
			</div>
			<div className="pos-flex">
				<section className="product-grid">
					{catalog.isPending ? (
						<Skeleton />
					) : (
						!list.length && <p>No matching products.</p>
					)}
					{Array.from(
						groups,
						([id, group]) =>
							group.items.length > 0 && (
								<Fragment key={id}>
									<h2 className="category-heading">
										{group.title}
										<span>{group.items.length}</span>
									</h2>
									{group.items.map((p) => (
										<article className="product-card" key={p.id}>
											<div className="pos-photo">
												{p.photo ? (
													<img alt={p.name} src={p.photo} />
												) : (
													p.name[0]
												)}
											</div>
											<h3>{p.name}</h3>
											<small>
												{p.sku} · {p.available} available
											</small>
											<p>{money(p.price)}</p>
											<button
												className="add-btn"
												disabled={p.available <= 0}
												onClick={() => add(p)}
											>
												+ Add
											</button>
										</article>
									))}
								</Fragment>
							),
					)}
				</section>
				<aside className="cart-panel">
					<h2>Current order</h2>
					<div className="cart-table">
						<Table
							empty="Add a product or scan its SKU to start an order."
							headers={["Product", "Quantity", "Amount"]}
							rows={cart.map((l) => [
								l.name,
								<div className="tool-row">
									<button onClick={() => add(l, -1)}>−</button>
									{l.qty}
									<button
										onClick={() =>
											add(
												products.find((p) => p.id === l.id) || {
													...l,
													available: 0,
												},
											)
										}
									>
										+
									</button>
								</div>,
								money(l.qty * l.price),
							])}
						/>
					</div>
					<div className="cart-total">Total {money(gross / 100)}</div>
					<div className="cart-actions">
						<button
							disabled={!cart.length}
							onClick={async () => {
								if (
									await ask(
										sessionStorage.getItem(key + ":token")
											? "A payment was attempted. Check transactions first. Clear this cart?"
											: "Clear all products from this order?",
										"Clear order",
									)
								)
									update([]);
							}}
						>
							Clear
						</button>
						<button disabled={!cart.length} onClick={hold}>
							Hold · F4
						</button>
						<button
							className="checkout-btn"
							disabled={!cart.length}
							onClick={checkout}
						>
							Checkout · F8
						</button>
					</div>
				</aside>
			</div>
			{modal && (
				<Modal
					id={
						modal === "Receipt"
							? "receiptModal"
							: modal === "Transactions" || modal === "Product photos"
								? "posTools"
								: "orderDialog"
					}
					title={modal}
					close={() => {
						if (!busy.current) show("");
					}}
				>
					{modal === "Product photos" && actor.role !== "worker" && (
						<ProductPhotos products={products} />
					)}
					{modal === "Transactions" && <History receipt={display} />}
					{modal === "Receipt" && receipt && (
						<Receipt data={receipt} products={products} />
					)}
					{modal === "Held orders" && (
						<Table
							headers={["Held", "Items", "Actions"]}
							rows={held.map((h) => [
								stamp(h.date),
								h.items.map((l) => l.qty + " × " + l.name).join(", "),
								<div className="action-buttons">
									<button onClick={() => resume(h)}>Resume</button>
									<button
										onClick={async () => {
											if (await ask("Remove this held order?", "Discard order"))
												keep(held.filter((v) => v !== h));
										}}
									>
										Discard
									</button>
								</div>,
							])}
						/>
					)}
					{modal === "Checkout" && (
						<Form
							label="Complete sale"
							submit={async () => {
								if (method === "cash" && Number(cash) < total)
									throw Error("Insufficient cash.");
								busy.current = true;
								try {
									const checkout_id =
										sessionStorage.getItem(key + ":token") || token();
									sessionStorage.setItem(key + ":token", checkout_id);
									const data = await api("sales", {
										checkout_id,
										payment_method: method,
										cash_received: method === "cash" ? Number(cash) : null,
										discount_type: discount,
										total,
										items: cart.map((l) => ({
											product_id: l.id,
											quantity: l.qty,
											price: l.price,
										})),
									});
									update([]);
									display(data);
								} catch (error) {
									if (error instanceof RequestError && error.status === 400)
										sessionStorage.removeItem(key + ":token");
									throw error;
								} finally {
									busy.current = false;
								}
							}}
						>
							<Table
								headers={["Item", "Qty", "Amount"]}
								rows={cart.map((l) => [l.name, l.qty, money(l.price * l.qty)])}
							/>
							{actor.role !== "worker" && (
								<label className="form-group">
									Discount
									<select
										value={discount}
										onChange={(e) => apply(e.target.value)}
									>
										{Object.entries(discounts).map(([k, n]) => (
											<option key={k} value={k}>
												{k} · {n}%
											</option>
										))}
									</select>
								</label>
							)}
							<h3>Due {money(total)}</h3>
							<label className="form-group">
								Payment method
								<select value={method} onChange={(e) => pay(e.target.value)}>
									{["Cash", "Card", "GCash", "Maya", "Other"].map((v) => (
										<option value={v.toLowerCase()} key={v}>
											{v}
										</option>
									))}
								</select>
							</label>
							{method === "cash" && (
								<>
									<label className="form-group">
										Cash received
										<input
											type="number"
											step=".01"
											min={total}
											required
											value={cash}
											onChange={(e) => tender(e.target.value)}
										/>
									</label>
									<div id="quickCash">
										<button type="button" onClick={() => tender(String(total))}>
											Exact
										</button>
										{[20, 50, 100, 200, 500, 1000].map((v) => (
											<button
												key={v}
												type="button"
												onClick={() => tender(String(v))}
											>
												{v}
											</button>
										))}
									</div>
									<p>Change {money(Math.max(0, Number(cash) - total))}</p>
								</>
							)}
						</Form>
					)}
				</Modal>
			)}
		</div>
	);
}
