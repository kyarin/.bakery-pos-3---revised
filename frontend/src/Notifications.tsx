import { useState } from "react";
import { Link } from "react-router-dom";
import { day, Modal, useActor, useData } from "./shared";
import { useInventory } from "./pages/Inventory";
import { offsetDay } from "./pages/Dashboard";

export default function Notifications({ status }: { status: string }) {
	const [open, set] = useState(false);
	const actor = useActor();
	const stock = useData("inventory"),
		products = useData("products");
	const until = offsetDay(day(), 7);
	const alerts = useInventory()
		.map((p) => {
			const issues = [];
			if (p.bad) issues.push(p.bad + " expired");
			if (p.status !== "Inactive") {
				if (p.available <= p.threshold)
					issues.push(
						p.available
							? "Low stock · " + p.available + " left"
							: "Out of stock",
					);
				if (p.next && p.next <= until) issues.push("Expires " + p.next);
			}
			return { id: p.id, name: p.name, issues };
		})
		.filter((p) => p.issues.length);
	const ready = stock.isSuccess && products.isSuccess;
	return (
		<>
			<button
				className="notices"
				title={"Notifications · " + status}
				aria-label="Notifications"
				onClick={() => set(true)}
			>
				<i className={status === "Live" ? "connected" : ""} />
				<span role="status">{status}</span>
				<svg
					width="18"
					height="18"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					strokeWidth="1.8"
					aria-hidden="true"
				>
					<path d="M5 10a7 7 0 0 1 14 0v4l2 4H3l2-4ZM10 21h4" />
				</svg>
				{ready && alerts.length > 0 && <b>{alerts.length}</b>}
			</button>
			{open && (
				<Modal title="Notifications" close={() => set(false)}>
					<p>
						{status === "Live"
							? "Live updates connected."
							: "Live updates paused. Check your connection before making changes."}
					</p>
					<h3>Stock and expiry alerts</h3>
					{!ready ? (
						<p>
							{stock.isError || products.isError
								? "Inventory unavailable."
								: "Checking inventory…"}
						</p>
					) : alerts.length ? (
						alerts.map((p) => (
							<div className="notice-row" key={p.id}>
								<strong>{p.name}</strong>
								<div>{p.issues.join(" · ")}</div>
							</div>
						))
					) : (
						<p>No low stock or expiry alerts in the next seven days.</p>
					)}
					<Link
						className="primary"
						onClick={() => set(false)}
						to={"/" + actor.role + "/inventory_management.html"}
					>
						View inventory
					</Link>
				</Modal>
			)}
		</>
	);
}
