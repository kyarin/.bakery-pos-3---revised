import { useFilter } from "../feedback";
import { useState } from "react";
import {
	api,
	Row,
	Table,
	Field,
	Form,
	Modal,
	useRows,
	useData,
	client,
	Metrics,
	money,
	stamp,
} from "../shared";
type Resource = "products" | "suppliers" | "users" | "categories";
const names = {
	products: "product",
	suppliers: "supplier",
	users: "user",
	categories: "category",
};
function Purchases({ id }: { id: number }) {
	const products = useRows("products");
	return (
		<Table
			headers={["Date", "Product", "Quantity", "Price"]}
			rows={useRows("purchases")
				.filter((x) => x.supplier_id === id)
				.map((x) => [
					stamp(x.date),
					products.find((p) => p.id === x.product_id)?.name,
					x.quantity,
					money(x.price),
				])}
		/>
	);
}
export default function Management({ resource: r }: { resource: Resource }) {
	const query = useData(r),
		rows = query.data ?? [],
		[q, search] = useFilter(r),
		[categories, show] = useState(false);
	const [dialog, set] = useState<{ action: string; row: Row }>();
	const open = (action: string, row: Row = {}) => set({ action, row });
	const x = dialog?.row || {},
		action = dialog?.action;
	const products = r === "products",
		users = r === "users",
		suppliers = r === "suppliers";
	const cats = useRows(products ? "categories" : r),
		vendors = useRows(products ? "suppliers" : r);
	const headers = products
		? ["Name", "SKU", "Category", "Supplier", "Price", "Status"]
		: users
			? ["Full name", "Username", "Role", "Status"]
			: suppliers
				? ["Name", "Contact", "Phone", "Email", "Address", "Status"]
				: ["Category"];
	const active = (p: Row) =>
		users
			? !Number(p.locked)
			: suppliers
				? !!Number(p.active)
				: p.status !== "Inactive";
	const fields = (p: Row) =>
		products
			? [
					p.name,
					p.sku,
					cats.find((c) => c.id === p.category_id)?.name,
					vendors.find((s) => s.id === p.supplier_id)?.name,
					money(p.price),
					p.status,
				]
			: users
				? [p.fullName, p.username, p.role, active(p) ? "Active" : "Locked"]
				: suppliers
					? [
							p.name,
							p.contact,
							p.phone,
							p.email,
							p.address,
							active(p) ? "Active" : "Inactive",
						]
					: [p.name];
	return (
		<>
			{r !== "categories" && (
				<Metrics
					values={{
						Total: rows.length,
						Active: rows.filter(active).length,
						[users ? "Locked" : "Inactive"]: rows.filter((p) => !active(p))
							.length,
					}}
				/>
			)}
			<section className="filter-section">
				<input
					type="search"
					placeholder={"Search " + r}
					value={q}
					onChange={(e) => search(e.target.value)}
				/>
				{products && (
					<button onClick={() => show(true)}>Manage categories</button>
				)}
				<button onClick={() => open("Add")}>+ Add {names[r]}</button>
			</section>
			<section className="panel">
				<Table
					browse
					key={q}
					loading={query.isPending}
					headers={[...headers, "Actions"]}
					rows={rows
						.filter((p) =>
							fields(p).join(" ").toLowerCase().includes(q.toLowerCase()),
						)
						.map((p) => [
							...fields(p),
							<div className="action-buttons">
								<button onClick={() => open("Edit", p)}>Edit</button>
								{suppliers && (
									<button onClick={() => open("History", p)}>Purchases</button>
								)}
								{users && (
									<button onClick={() => open("Reset password", p)}>
										Reset password
									</button>
								)}
								{(users || suppliers) && (
									<button
										onClick={() =>
											open(
												users
													? active(p)
														? "Lock"
														: "Unlock"
													: active(p)
														? "Deactivate"
														: "Activate",
												p,
											)
										}
									>
										{users
											? active(p)
												? "Lock"
												: "Unlock"
											: active(p)
												? "Deactivate"
												: "Activate"}
									</button>
								)}
								<button onClick={() => open("Delete", p)}>Delete</button>
							</div>,
						])}
				/>
			</section>
			{categories && (
				<Modal title="Categories" close={() => show(false)} id="stockDialog">
					<Management resource="categories" />
				</Modal>
			)}
			{dialog && (
				<Modal
					title={action + " " + (x.name || x.username || names[r])}
					close={() => set(undefined)}
				>
					{action === "History" ? (
						<Purchases id={x.id} />
					) : (
						<Form
							label={action}
							conflict={
								!!x.id &&
								JSON.stringify(rows.find((row) => row.id === x.id)) !==
									JSON.stringify(x)
							}
							submit={async ({ approval, ...values }) => {
								const body: Row = values;
								if (action === "Lock" || action === "Unlock")
									body.locked = Number(active(x));
								if (action === "Activate" || action === "Deactivate")
									Object.assign(body, x, { active: Number(!active(x)) });
								if (products && action !== "Delete") {
									body.price = Number(body.price);
									body.category_id = Number(body.category_id) || null;
									body.supplier_id = Number(body.supplier_id) || null;
								}
								if (!body.password) delete body.password;
								await api("auth/confirm", {
									scope: r === "categories" ? "products" : r,
									password: approval,
								});
								if (x.id) {
									const latest = await api<Row[]>(r);
									client.setQueryData([r], latest);
									if (
										JSON.stringify(latest.find((row) => row.id === x.id)) !==
										JSON.stringify(x)
									)
										throw Error("Record changed. Reopen it before saving.");
								}
								await api(
									r + (x.id ? "/" + x.id : ""),
									action === "Delete" ? undefined : body,
									action === "Delete" ? "DELETE" : x.id ? "PUT" : "POST",
								);
								set(undefined);
							}}
						>
							{(action === "Add" || action === "Edit") && (
								<>
									{users ? (
										<>
											<Field
												name="fullName"
												label="Full name"
												value={x.fullName}
											/>
											<Field
												name="username"
												label="Username"
												value={x.username}
											/>
											<Field
												name="role"
												label="Role"
												value={x.role || "worker"}
												options={["worker", "manager", "admin"].map((v) => [
													v,
													v,
												])}
											/>
										</>
									) : (
										<Field name="name" label="Name" value={x.name} />
									)}
									{products && (
										<>
											<Field name="sku" label="SKU / barcode" value={x.sku} />
											<Field
												name="price"
												label="Price"
												type="number"
												minimum={0.01}
												value={x.price}
											/>
											<Field
												name="category_id"
												label="Category"
												optional
												options={cats.map((c) => [c.id, c.name])}
												value={x.category_id}
											/>
											<Field
												name="supplier_id"
												label="Supplier"
												optional
												options={vendors.map((c) => [c.id, c.name])}
												value={x.supplier_id}
											/>
											<Field
												name="description"
												label="Description"
												optional
												value={x.description}
											/>
											<Field
												name="status"
												label="Status"
												value={x.status || "Active"}
												options={["Active", "Available", "Inactive"].map(
													(v) => [v, v],
												)}
											/>
										</>
									)}
									{suppliers && (
										<>
											{["contact", "phone", "email", "address"].map((k) => (
												<Field
													key={k}
													label={k}
													name={k}
													optional
													type={k === "email" ? "email" : "text"}
													value={x[k]}
												/>
											))}
											<Field
												name="active"
												label="Status"
												value={x.active ?? 1}
												options={[
													[1, "Active"],
													[0, "Inactive"],
												]}
											/>
										</>
									)}
								</>
							)}
							{users && (action === "Add" || action === "Reset password") && (
								<Field
									name="password"
									label="New password (8+ characters)"
									type="password"
								/>
							)}
							<Field
								name="approval"
								label="Confirm with your current password"
								type="password"
							/>
						</Form>
					)}
				</Modal>
			)}
		</>
	);
}
