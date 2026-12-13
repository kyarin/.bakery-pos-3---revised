import { useFilter, Skeleton } from "../feedback";
import { RolePanels, offsetDay } from "./Dashboard";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
	day,
	stamp,
	Row,
	useData,
	useRows,
	useActor,
	Table,
	Picker,
	Metrics,
	money,
} from "../shared";
import { useInventory } from "./Inventory";
export function Audit() {
	const [q, set] = useFilter("q", "");
	const log = useData("audit-log?q=" + encodeURIComponent(q));
	return (
		<section className="panel">
			<div className="bar strip">
				<h3>Latest 50 admin changes</h3>
				<input
					type="search"
					placeholder="Search audit log"
					value={q}
					onChange={(e) => set(e.target.value)}
				/>
				<button onClick={() => log.refetch()}>Refresh</button>
			</div>
			<Table
				browse
				key={q}
				loading={log.isPending}
				headers={[
					"Timestamp (Manila)",
					"Admin",
					"Action",
					"Details",
					"IP address",
				]}
				rows={(log.data || []).map((r) => [
					stamp(r.created_at),
					r.actor + " (#" + r.actor_id + ")",
					r.action,
					r.details,
					r.ip_address,
				])}
			/>
		</section>
	);
}
function download(data: Row[], format: string) {
	if (!data.length) return;
	const quote = (v: unknown) =>
		JSON.stringify(String(v ?? "").replace(/^[=+@-]/, "'$&")).replaceAll(
			'\\"',
			'""',
		);
	const csv = [Object.keys(data[0]), ...data.map((row) => Object.values(row))]
		.map((r) => r.map(quote).join(","))
		.join("\r\n");
	const link = document.createElement("a");
	link.href = URL.createObjectURL(
		new Blob([format === "csv" ? csv : JSON.stringify(data, null, 2)], {
			type: format === "csv" ? "text/csv" : "application/json",
		}),
	);
	link.download = "sales-" + day() + "." + format;
	link.click();
	setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
export function Dashboard() {
	return <Summary report={false} />;
}
export function Reports() {
	return <Summary report />;
}
function Summary({ report }: { report: boolean }) {
	const [today, setToday] = useState(() => day());
	const [period, setPeriod] = useFilter("period", "1");
	useEffect(() => {
		if (report) return;
		const timer = setInterval(() => setToday(day()), 30000);
		return () => clearInterval(timer);
	}, [report]);
	const [customFrom, start] = useFilter("customFrom", ""),
		[to, end] = useFilter("to", ""),
		[product, pick] = useFilter("product", ""),
		[cat, category] = useFilter("cat", ""),
		[cashier, staff] = useFilter("cashier", "");
	const from = report
		? customFrom
		: period
			? offsetDay(today, 1 - Number(period))
			: "";
	const actor = useActor(),
		base = "/" + actor.role + "/";
	const inventory = useInventory();
	const products = useRows("products"),
		cats = useRows("categories"),
		cashiers = useRows(report ? "cashiers" : "products");
	const salesQuery = useData("sales"),
		linesQuery = useData("sales_items"),
		stockQuery = useData("inventory"),
		productQuery = useData("products");
	const sales = salesQuery.data,
		lines = linesQuery.data;
	if (
		[salesQuery, linesQuery, productQuery, stockQuery].some((q) => q.isPending)
	)
		return <Skeleton />;
	if (!sales || !lines || !productQuery.data || (!report && !stockQuery.data))
		return (
			<p className="panel strip">
				{[salesQuery, linesQuery, productQuery, stockQuery].some(
					(q) => q.isError,
				)
					? "Overview unavailable."
					: "Loading overview…"}
			</p>
		);
	const soon = offsetDay(today, 7);
	const alerts = inventory.filter(
		(x) =>
			x.bad ||
			(x.status !== "Inactive" &&
				(x.available <= x.threshold || (x.next && x.next <= soon))),
	);

	const names = new Map(products.map((p) => [p.id, p]));
	const items = new Map<number, Row[]>();
	for (const line of lines) {
		if (
			(product && line.product_id != product) ||
			(cat && names.get(line.product_id)?.category_id != cat)
		)
			continue;
		if (!items.has(line.sale_id)) items.set(line.sale_id, []);
		items.get(line.sale_id)!.push(line);
	}
	const daily = new Map<string, number>(),
		units = new Map<number, number>();
	const data = sales
		.filter(
			(s) =>
				(!from || day(s.date) >= from) &&
				(report ? !to || day(s.date) <= to : day(s.date) <= today) &&
				(!cashier || s.user_id == cashier) &&
				(!(product || cat) || items.has(s.id)),
		)
		.sort((a, b) => b.id - a.id)
		.map((s) => {
			const list = items.get(s.id) || [];
			for (const l of list)
				units.set(
					l.product_id,
					(units.get(l.product_id) || 0) + Number(l.quantity),
				);
			const total =
				product || cat
					? list.reduce((v, l) => v + l.quantity * l.price, 0)
					: Number(s.total);
			daily.set(day(s.date), (daily.get(day(s.date)) || 0) + total);
			return {
				receipt: s.receipt_no || s.id,
				date: stamp(s.date),
				cashier: report
					? cashiers.find((c) => c.id === s.user_id)?.fullName || s.user_id
					: s.user_id,
				total,
			};
		});
	const total = data.reduce((v, s) => v + s.total, 0),
		ranking = [...units].sort((a, b) => b[1] - a[1]);
	return (
		<>
			{report ? (
				<section className="filter-section">
					<label>
						From{" "}
						<input
							type="date"
							value={from}
							onChange={(e) => start(e.target.value)}
						/>
					</label>
					<label>
						To{" "}
						<input
							type="date"
							value={to}
							onChange={(e) => end(e.target.value)}
						/>
					</label>
					<Picker
						label="All products"
						items={products}
						value={product}
						onChange={pick}
					/>
					<Picker
						label="All categories"
						items={cats}
						value={cat}
						onChange={category}
					/>
					<Picker
						label="All cashiers"
						items={cashiers}
						value={cashier}
						onChange={staff}
					/>
					<button disabled={!data.length} onClick={() => download(data, "csv")}>
						CSV
					</button>
					<button
						disabled={!data.length}
						onClick={() => download(data, "json")}
					>
						JSON
					</button>
					<button onClick={() => window.print()}>Print</button>
				</section>
			) : (
				<div className="overview-tools">
					<h2>
						{
							{
								worker: "My sales",
								admin: "Sales overview",
								manager: "Store operations",
							}[actor.role]
						}
					</h2>
					<select
						value={period}
						aria-label="Period"
						onChange={(e) => setPeriod(e.target.value)}
					>
						<option value="">All time</option>
						<option value="1">Today</option>
						<option value="7">Last 7 days</option>
						<option value="30">Last 30 days</option>
					</select>
					<Link className="primary" to={base + "POS.html"}>
						+ New sale
					</Link>
				</div>
			)}
			<Metrics
				values={{
					[product || cat ? "Sales before discounts" : "Total sales"]:
						money(total),
					[actor.role === "worker" ? "My transactions" : "Orders"]: data.length,
					"Units sold": [...units.values()].reduce((a, b) => a + b, 0),
					...(report
						? { "Estimated profit (30%)": money(total * 0.3) }
						: { "Average order": money(total / (data.length || 1)) }),
				}}
			/>
			{!report && <RolePanels today={today} sales={sales} />}
			<div className="overview-panels">
				<section className="panel">
					<h3>{report ? "Sales by day" : "Recent sales"}</h3>
					{report ? (
						<Table
							browse
							headers={["Day", "Sales", "Trend"]}
							rows={[...daily].map(([d, n]) => [
								d,
								money(n),
								<progress value={n} max={Math.max(...daily.values(), 1)} />,
							])}
						/>
					) : (
						<Table
							id="recent"
							headers={["Receipt", "Manila time", "Total"]}
							rows={data
								.slice(0, 5)
								.map((s) => [s.receipt, s.date, money(s.total)])}
						/>
					)}
				</section>
				<section className="panel">
					<h3>
						Top products <small>Units sold</small>
					</h3>
					<div id="ranking">
						{!ranking.length && "No sales yet."}
						{ranking.slice(0, report ? undefined : 5).map(([id, n]) => (
							<div key={id}>
								<strong>{names.get(id)?.name || id}</strong>
								<span>{n}</span>
								<progress value={n} max={ranking[0][1]} />
							</div>
						))}
					</div>
				</section>
			</div>
			{report ? (
				<section className="panel">
					<h3>Transactions</h3>
					<Table
						browse
						headers={["Receipt", "Manila time", "Cashier", "Sales"]}
						rows={data.map((s) => [
							s.receipt,
							s.date,
							s.cashier,
							money(s.total),
						])}
					/>
				</section>
			) : (
				<section className="panel">
					<h3>
						Stock alerts · 7-day expiry window
						<Link to={base + "inventory_management.html"}>
							View inventory →
						</Link>
					</h3>
					<Table
						browse
						headers={[
							"Product",
							"Available",
							"Expired units",
							"Next expiry",
							"Status",
						]}
						rows={alerts.map((x) => [
							x.name,
							x.available,
							x.bad,
							x.next || "—",
							<div className="bar">
								<span
									className={
										"badge badge-" +
										(x.status === "In stock" ? "success" : "warning")
									}
								>
									{x.status}
								</span>
								{x.bad > 0 && (
									<span className="badge badge-danger">Expired stock</span>
								)}
								{x.next && x.next <= soon && (
									<span className="badge badge-warning">
										{x.next === today ? "Expires today" : "Expires soon"}
									</span>
								)}
							</div>,
						])}
					/>
				</section>
			)}
		</>
	);
}
