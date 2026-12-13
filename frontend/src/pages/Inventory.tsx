import { ask, notify, useFilter } from "../feedback";
import { useState } from "react";
import {
	api,
	RequestError,
	client,
	day,
	Row,
	useData,
	useRows,
	useActor,
	Table,
	Field,
	Picker,
	Modal,
	Form,
	Metrics,
	money,
} from "../shared";
const expired = (b: Row) => b.expiry_day && b.expiry_day < day();
export function useInventory(location = "") {
	const products = useRows("products"),
		stock = useRows("inventory");
	return products
		.map((p) => {
			const batches = stock.filter(
				(b) =>
					b.product_id === p.id &&
					(!location || String(b.location_id) === location),
			);
			const sum = (items: Row[]) =>
				items.reduce((v, b) => v + Number(b.quantity), 0);
			const fresh = batches.filter((b) => !expired(b) && b.quantity > 0);
			const available = p.status === "Inactive" ? 0 : sum(fresh),
				bad = sum(batches.filter(expired)),
				threshold = Math.max(0, ...batches.map((b) => Number(b.reorder_level)));
			return {
				...p,
				batches,
				available,
				bad,
				threshold,
				next: fresh
					.map((b) => b.expiry_day)
					.filter(Boolean)
					.sort()[0],
				status:
					p.status === "Inactive"
						? "Inactive"
						: !available
							? "Out of stock"
							: available <= threshold
								? "Low stock"
								: "In stock",
			} as Row;
		})
		.filter((p) => p.batches.length);
}
function History() {
	const [month, set] = useState(day().slice(0, 7)),
		[offset, page] = useState(0),
		[product, pick] = useFilter("product", "");
	const data = useData<Row>(
		"stock-movements?month=" +
			month +
			"&offset=" +
			offset +
			"&product=" +
			product,
	).data;
	const waste: Row[] = data?.waste || [];
	return (
		<section className="panel">
			<h3>Stock movements & waste</h3>
			<div className="bar strip">
				<input
					type="month"
					value={month}
					onChange={(e) => {
						set(e.target.value);
						page(0);
					}}
				/>
				<Picker
					label="All products"
					items={useRows("products")}
					value={product}
					onChange={(v) => {
						pick(v);
						page(0);
					}}
				/>
				<button disabled={!offset} onClick={() => page(offset - 30)}>
					Previous
				</button>
				<button disabled={!data?.more} onClick={() => page(offset + 30)}>
					Next
				</button>
			</div>
			{waste.length > 0 && (
				<>
					<h3>
						Waste · {money(waste.reduce((s, w) => s + Number(w.retail), 0))} at
						retail
					</h3>
					<Table
						headers={["Product", "Units", "Today", "Retail"]}
						rows={waste.map((w) => [
							w.product,
							w.units,
							w.today,
							money(w.retail),
						])}
					/>
				</>
			)}
			<Table
				headers={[
					"When",
					"Staff",
					"Product",
					"Batch",
					"Location",
					"Movement",
					"Change",
					"Balance",
					"Reason",
				]}
				rows={(data?.events || []).map((e: Row) => [
					e.stamp,
					e.actor,
					e.product,
					e.batch_id,
					e.location,
					e.kind,
					e.delta,
					e.balance,
					e.reason,
				])}
			/>
		</section>
	);
}
function Disposal({ items, close }: { items: Row[]; close: () => void }) {
	const [selected, set] = useState<number[]>([]);
	const [reason, describe] = useState("");
	const [busy, saving] = useState(false);
	const [error, fail] = useState("");
	const chosen = items.filter((b) => selected.includes(b.id));
	const units = chosen.reduce((sum, b) => sum + b.quantity, 0);
	const value =
		chosen.reduce(
			(sum, b) => sum + Math.round(Number(b.price) * 100) * b.quantity,
			0,
		) / 100;
	const all = items.length > 0 && chosen.length === items.length;
	return (
		<Modal title="Dispose expired stock" id="stockDialog" close={close}>
			<p>
				Only expired batches matching your inventory filters are listed. Select
				whole batches to discard. For partial disposal, use Record movement.
			</p>
			<form
				className="disposal"
				aria-busy={busy}
				data-dirty={!!(reason || chosen.length)}
				onSubmit={async (e) => {
					e.preventDefault();
					if (busy || !chosen.length || !reason.trim()) return;
					const batches = chosen.map(
						({ id, quantity, expiry_day, location_id, product_id }) => ({
							id,
							quantity,
							expiry_day,
							location_id,
							product_id,
						}),
					);
					if (
						!(await ask(
							"Remove " +
								units +
								" expired units from " +
								chosen.length +
								" batch(es) and record " +
								money(value) +
								" in estimated retail waste? This cannot be undone.",
							"Confirm disposal",
						))
					)
						return;
					saving(true);
					fail("");
					try {
						const result = await api("stock-movements/dispose-expired", {
							batches,
							reason: reason.trim(),
						});
						close();
						client.invalidateQueries();
						requestAnimationFrame(() =>
							notify(result.units + " expired units recorded as waste."),
						);
					} catch (err) {
						if (err instanceof RequestError && err.status === 404) {
							fail("Bulk disposal is unavailable on this server. Restart the bakery server and refresh this page.");
						} else {
							fail((err as Error).message);
							if (err instanceof RequestError && err.status === 409) set([]);
						}
						await client.invalidateQueries({ queryKey: ["inventory"] });
					} finally {
						saving(false);
					}
				}}
			>
				<label>
					<input
						type="checkbox"
						checked={all}
						disabled={busy || !items.length}
						onChange={() => set(all ? [] : items.map((b) => b.id))}
					/>{" "}
					Select all ({items.length})
				</label>
				<div className="disposal-list">
					<Table
						headers={[
							"Batch",
							"Product",
							"Location",
							"Expiry",
							"Units",
							"Retail value",
						]}
						empty="No expired stock left in this view."
						rows={items.map((b) => [
							<label>
								<input
									type="checkbox"
									disabled={busy}
									aria-label={"Select " + b.name + " batch " + b.id}
									checked={selected.includes(b.id)}
									onChange={(e) =>
										set(
											e.target.checked
												? [...selected, b.id]
												: selected.filter((id) => id !== b.id),
										)
									}
								/>{" "}
								#{b.id}
							</label>,
							b.name,
							b.location || "Unassigned",
							b.expiry_day,
							b.quantity,
							money(b.price * b.quantity),
						])}
					/>
				</div>
				<p>
					<strong>
						{chosen.length} selected · {units} units · {money(value)} estimated
						retail value
					</strong>
				</p>
				<label>
					Disposal reason
					<input
						required
						maxLength={255}
						disabled={busy}
						value={reason}
						placeholder="e.g. Expired during shelf check"
						onChange={(e) => describe(e.target.value)}
					/>
				</label>
				{error && (
					<p role="alert" className="error">
						{error}
					</p>
				)}
				<div className="form-actions">
					<button disabled={busy || !chosen.length || !reason.trim()}>
						{busy ? "Recording…" : "Review disposal"}
					</button>
				</div>
			</form>
		</Modal>
	);
}
export default function Inventory() {
	const [disposing, showDisposal] = useState(false);
	const stockQuery = useData("inventory");
	const staff = useActor().role !== "worker",
		locations = useRows("locations"),
		products = useRows("products"),
		cats = useRows("categories"),
		suppliers = useRows("suppliers");
	const [q, search] = useFilter("q", ""),
		[loc, pick] = useFilter("loc", ""),
		[cat, select] = useFilter("cat", ""),
		[days, setDays] = useFilter("days", "");
	const [dialog, set] = useState<{ action: string; p: Row; b: Row }>(),
		[kind, choose] = useState("");
	const open = (action: string, p: Row = {}, b: Row = {}) => {
		choose("");
		set({ action, p, b });
	};
	const close = () => set(undefined);
	const { action, p, b } = dialog || { p: {}, b: {}, action: "" };
	const list = useInventory(loc).filter(
		(x) =>
			(!cat || x.category_id == cat) &&
			(!days ||
				(x.next &&
					Date.parse(x.next) <= Date.parse(day()) + Number(days) * 86400000) ||
				(days && x.bad)) &&
			[x.name, x.sku].join(" ").toLowerCase().includes(q.toLowerCase()),
	);
	const expiredBatches = list
		.flatMap((p) =>
			p.batches
				.filter((b: Row) => expired(b) && b.quantity > 0)
				.map((b: Row) => ({ ...b, name: p.name, price: p.price })),
		)
		.sort((a, b) => a.expiry_day.localeCompare(b.expiry_day));
	const place = (
		<Field
			name="location_id"
			label="Location"
			options={locations.map((l) => [l.id, l.name])}
			value={b.location_id}
		/>
	);
	const qty = (
		<Field name="quantity" label="Quantity" type="number" minimum={1} />
	);
	const kinds = [
		...(expired(b) ? ["Expired"] : ["Damaged", "Spoiled", "Unsold"]),
		...(staff ? ["Increase", "Decrease", "Transfer"] : []),
	];
	return (
		<>
			<Metrics
				values={{
					Products: list.length,
					"Low or out of stock": list.filter(
						(x) => x.available <= x.threshold && x.status !== "Inactive",
					).length,
					"Expired units": list.reduce((v, x) => v + x.bad, 0),
				}}
			/>
			<section className="filter-section">
				<input
					type="text"
					placeholder="Search product or SKU"
					value={q}
					onChange={(e) => search(e.target.value)}
				/>
				<Picker
					label="All categories"
					items={cats}
					value={cat}
					onChange={select}
				/>
				<Picker
					label="All locations"
					items={locations}
					value={loc}
					onChange={pick}
				/>
				<input
					type="number"
					placeholder="Expiry days"
					value={days}
					min="0"
					onChange={(e) => setDays(e.target.value)}
				/>
				<button
					disabled={!expiredBatches.length}
					onClick={() => showDisposal(true)}
				>
					Dispose expired stock ({expiredBatches.length})
				</button>
				{staff && (
					<>
						<button onClick={() => open("Create inventory")}>
							+ Create inventory
						</button>
						<button onClick={() => open("Locations")}>Manage locations</button>
					</>
				)}
			</section>
			<section className="panel">
				<h3>Inventory by product</h3>
				<Table
					browse
					loading={stockQuery.isPending}
					key={JSON.stringify([q, loc, cat, days])}
					headers={[
						"Product",
						"Supplier",
						"Available",
						"Expired",
						"Threshold",
						"Next expiry",
						"Status",
						"Actions",
					]}
					rows={list.map((x) => [
						x.name,
						suppliers.find((s) => s.id === x.supplier_id)?.name,
						x.available,
						x.bad,
						x.threshold,
						x.next || "—",
						<span
							className={
								"badge badge-" +
								(x.status === "In stock" ? "success" : "danger")
							}
						>
							{x.status}
						</span>,
						<div className="action-buttons">
							<button onClick={() => open("Stock In", x, x.batches[0])}>
								Stock In
							</button>
							<button onClick={() => open("Batches", x)}>
								Batches ({x.batches.length})
							</button>
						</div>,
					])}
				/>
			</section>
			{disposing && (
				<Disposal items={expiredBatches} close={() => showDisposal(false)} />
			)}
			<History />
			{dialog && (
				<Modal
					id="stockDialog"
					title={action + (p.name ? " · " + p.name : "")}
					close={close}
				>
					{action === "Batches" ? (
						<Table
							headers={[
								"Batch",
								"Location",
								"Expiry",
								"Units",
								"Threshold",
								"Actions",
							]}
							rows={p.batches.map((v: Row) => [
								v.id,
								v.location,
								v.expiry_day || "—",
								v.quantity,
								v.reorder_level,
								<div className="action-buttons">
									<button onClick={() => open("Movement", p, v)}>
										Record movement
									</button>
									{staff && (
										<button onClick={() => open("Threshold", p, v)}>
											Edit
										</button>
									)}
								</div>,
							])}
						/>
					) : action === "Locations" ? (
						<>
							<button onClick={() => open("Add location")}>Add location</button>
							<Table
								headers={["Location", "Actions"]}
								rows={locations.map((l) => [
									l.name,
									<div className="action-buttons">
										<button onClick={() => open("Rename location", l)}>
											Rename
										</button>
										<button onClick={() => open("Delete location", l)}>
											Delete
										</button>
									</div>,
								])}
							/>
						</>
					) : (
						<Form
							key={action}
							conflict={
								action === "Threshold"
									? stockQuery.data?.find((row) => row.id === b.id)
											?.reorder_level !== b.reorder_level
									: action === "Rename location" || action === "Delete location"
										? locations.find((row) => row.id === p.id)?.name !== p.name
										: false
							}
							submit={async (d) => {
								if (action === "Stock In") {
									if (
										suppliers.some(
											(v) => v.id === p.supplier_id && !Number(v.active),
										)
									)
										throw Error("This supplier is inactive.");
									const match = p.batches.find(
										(v: Row) =>
											v.location_id == d.location_id &&
											v.expiry_day === d.expiry_date,
									);
									await api(
										"inventory/" + (match || b).id,
										{
											stock_in: Number(d.quantity),
											location_id: Number(d.location_id),
											expiry_date: d.expiry_date,
										},
										"PUT",
									);
								} else if (action === "Create inventory")
									await api("inventory", {
										...d,
										quantity: +d.quantity,
										reorder_level: +d.reorder_level,
										product_id: +d.product_id,
										location_id: +d.location_id,
									});
								else if (action === "Threshold")
									await api(
										"inventory/" + b.id,
										{ reorder_level: +d.reorder_level },
										"PUT",
									);
								else if (action === "Movement")
									await api("stock-movements", {
										...d,
										batch: b.id,
										quantity: +d.quantity,
										destination: Number(d.destination) || undefined,
									});
								else
									await api(
										"locations" + (p.id ? "/" + p.id : ""),
										action === "Delete location" ? undefined : d,
										action === "Delete location"
											? "DELETE"
											: p.id
												? "PUT"
												: "POST",
									);
								close();
							}}
						>
							{action === "Create inventory" && (
								<Field
									name="product_id"
									label="Product"
									options={products.map((x) => [x.id, x.name])}
								/>
							)}
							{["Stock In", "Create inventory"].includes(action) && (
								<>
									{place}
									{qty}
									<Field
										name="expiry_date"
										type="date"
										label="Expiry date"
										minimum={day()}
										value={expired(b) ? "" : b.expiry_day}
									/>
								</>
							)}
							{["Threshold", "Create inventory"].includes(action) && (
								<Field
									type="number"
									name="reorder_level"
									label="Restock threshold"
									value={b.reorder_level ?? 10}
									minimum={0}
								/>
							)}
							{action === "Movement" && (
								<>
									<p>
										Batch #{b.id} · {b.quantity} units · {b.location}
									</p>
									<select
										aria-label="Movement"
										name="kind"
										value={kind || kinds[0]}
										onChange={(e) => choose(e.target.value)}
									>
										{kinds.map((k) => (
											<option key={k}>{k}</option>
										))}
									</select>
									{qty}
									{kind === "Transfer" && (
										<Field
											name="destination"
											label="Destination"
											options={locations
												.filter((l) => l.id !== b.location_id)
												.map((l) => [l.id, l.name])}
										/>
									)}
									<Field name="reason" label="Reason" />
								</>
							)}
							{["Add location", "Rename location"].includes(action) && (
								<Field name="name" label="Location" value={p.name} />
							)}
							{action === "Delete location" && <p>Delete this location?</p>}
						</Form>
					)}
				</Modal>
			)}
		</>
	);
}
