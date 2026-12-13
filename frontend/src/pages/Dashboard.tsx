import { Link } from "react-router-dom";
import { Row, day, money, stamp, Table, useData, useActor } from "../shared";

// Manila has no daylight-saving transitions. Anchor offsets to the selected calendar date.
export function offsetDay(today: string, delta: number) {
	return new Date(Date.parse(today) + delta * 86400000)
		.toISOString()
		.slice(0, 10);
}

function AdminChanges() {
	const log = useData("audit-log?q=");
	return (
		<section className="panel">
			<h3>
				Recent administrative changes
				<Link to="/admin/audit_log.html">Audit log →</Link>
			</h3>
			{log.data ? (
				<Table
					headers={["Manila time", "Admin", "Action", "Details"]}
					rows={log.data
						.slice(0, 5)
						.map((e) => [stamp(e.created_at), e.actor, e.action, e.details])}
				/>
			) : (
				<LoadState failed={log.isError} />
			)}
		</section>
	);
}

function LoadState({ failed }: { failed: boolean }) {
	return <p className="strip">{failed ? "Data unavailable." : "Loading…"}</p>;
}

function ManagerPanels({ orders, today }: { orders: Row[]; today: string }) {
	const staff = useData("cashiers");
	const waste = useData<{ waste: Row[] }>(
		"stock-movements?month=" + today.slice(0, 7),
	);
	const totals = new Map<number, { count: number; sales: number }>();
	for (const sale of orders) {
		const row = totals.get(sale.user_id) ?? { count: 0, sales: 0 };
		row.count++;
		row.sales += Number(sale.total);
		totals.set(sale.user_id, row);
	}
	return (
		<div className="overview-panels">
			<section className="panel">
				<h3>
					Cashier performance <small>Today</small>
				</h3>
				{staff.data ? (
					<Table
						headers={["Cashier", "Orders", "Sales"]}
						rows={[...totals]
							.sort((a, b) => b[1].sales - a[1].sales)
							.map(([id, row]) => {
								const person = staff.data.find((p) => p.id === id);
								return [
									person?.fullName || person?.username || "Unassigned",
									row.count,
									money(row.sales),
								];
							})}
					/>
				) : (
					<LoadState failed={staff.isError} />
				)}
			</section>
			<section className="panel">
				<h3>
					Waste & spoilage
					<Link to="/manager/inventory_management.html">Movements →</Link>
				</h3>
				{waste.data ? (
					<dl className="dashboard-summary">
						<div>
							<dt>Units discarded today</dt>
							<dd>
								{waste.data.waste.reduce((n, w) => n + Number(w.today), 0)}
							</dd>
						</div>
						<div>
							<dt>Units this month</dt>
							<dd>
								{waste.data.waste.reduce((n, w) => n + Number(w.units), 0)}
							</dd>
						</div>
						<div>
							<dt>Retail value this month</dt>
							<dd>
								{money(
									waste.data.waste.reduce((n, w) => n + Number(w.retail), 0),
								)}
							</dd>
						</div>
					</dl>
				) : (
					<LoadState failed={waste.isError} />
				)}
			</section>
		</div>
	);
}

function AvailableProducts() {
	const catalog = useData("pos-catalog");
	const available = catalog.data?.filter((p) => Number(p.available) > 0);
	return (
		<section className="panel">
			<h3>
				Available products<Link to="/worker/POS.html">Open POS →</Link>
			</h3>
			{available ? (
				<div className="available-list">
					{available.length
						? available.map((p) => (
								<span key={p.id}>
									{p.name} <strong>{p.available}</strong>
								</span>
							))
						: "No products available."}
				</div>
			) : (
				<LoadState failed={catalog.isError} />
			)}
		</section>
	);
}

export function RolePanels({ sales, today }: { sales: Row[]; today: string }) {
	const { role } = useActor();
	if (role === "worker") return <AvailableProducts />;
	const daily = new Map<string, number>();
	const orders: Row[] = [];
	let monthly = 0;
	for (const s of sales) {
		const date = day(s.date);
		if (date === today) orders.push(s);
		if (date.startsWith(today.slice(0, 7)) && date <= today)
			monthly += Number(s.total);
		daily.set(date, (daily.get(date) || 0) + Number(s.total));
	}
	if (role === "manager")
		return <ManagerPanels orders={orders} today={today} />;
	const days = Array.from({ length: 7 }, (_, i) => offsetDay(today, i - 6));
	const peak = Math.max(1, ...days.map((d) => daily.get(d) || 0));
	const revenue = daily.get(today) || 0;
	const yesterday = daily.get(days[5]) || 0;
	const difference = Math.round((revenue - yesterday) * 100) / 100;
	return (
		<>
			<div className="overview-panels">
				<section className="panel">
					<h3>
						Sales trend <small>Last 7 days · Manila</small>
					</h3>
					<div className="sales-trend">
						{days.map((d) => {
							const value = daily.get(d) || 0;
							const label =
								d === today
									? "Today"
									: new Date(d).toLocaleDateString("en-PH", {
											month: "short",
											day: "numeric",
											timeZone: "UTC",
										});
							return (
								<div key={d}>
									<span>{label}</span>
									<progress
										aria-label={label + " sales"}
										value={value}
										max={peak}
									/>
									<strong>{money(value)}</strong>
								</div>
							);
						})}
					</div>
				</section>
				<section className="panel">
					<h3>
						Revenue <small>Manila time</small>
					</h3>
					<dl className="dashboard-summary">
						<div>
							<dt>Today · {orders.length} orders</dt>
							<dd>{money(revenue)}</dd>
						</div>
						<div>
							<dt>Yesterday</dt>
							<dd>{money(yesterday)}</dd>
						</div>
						<div>
							<dt>Change since yesterday</dt>
							<dd>
								{difference > 0 ? "+" : ""}
								{money(difference)}
							</dd>
						</div>
						<div>
							<dt>Month to date</dt>
							<dd>{money(monthly)}</dd>
						</div>
						<div>
							<dt>Estimated gross profit · 30% of monthly sales</dt>
							<dd>{money(monthly * 0.3)}</dd>
						</div>
					</dl>
				</section>
			</div>
			<AdminChanges />
		</>
	);
}
