import {
	useState,
	useContext,
	createContext,
	useEffect,
	useRef,
	ReactNode,
} from "react";
import { QueryClient, useQuery } from "@tanstack/react-query";
import { ask, notify, Password, Skeleton } from "./feedback";
export type Row = Record<string, any>;
export type Actor = {
	id: number;
	username: string;
	fullName: string;
	role: "admin" | "manager" | "worker";
};
export const Account = createContext<Actor>(null!);
export const useActor = () => useContext(Account);
export const client = new QueryClient({
	defaultOptions: { queries: { retry: false, staleTime: 15000 } },
});
export const expire = () => location.replace("/login.html?expired=1");
export class RequestError extends Error {
	constructor(
		message: string,
		public status: number,
	) {
		super(message);
	}
}
export async function api<T = Row>(
	path: string,
	body?: unknown,
	method = body === undefined ? "GET" : "POST",
): Promise<T> {
	const res = await fetch("/api/" + path, {
		method,
		headers: { "Content-Type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
		signal: AbortSignal.timeout(30000),
	});
	if (res.status === 401 && path !== "auth/login" && !path.endsWith("/correct"))
		expire();
	const data = res.status === 204 ? {} : await res.json().catch(() => null);
	if (!res.ok || !data)
		throw new RequestError(
			data?.error || "Request failed. Please try again.",
			res.status,
		);
	return data;
}
export function useData<T = Row[]>(path: string) {
	return useQuery({ queryKey: [path], queryFn: () => api<T>(path) });
}
export function useRows(path: string) {
	return useData(path).data ?? [];
}
export const money = (v: number | string) =>
	"₱" +
	Number(v).toLocaleString("en-PH", {
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	});
export const day = (value: Date | string = new Date()) =>
	new Date(value).toLocaleDateString("sv-SE", { timeZone: "Asia/Manila" });
export const stamp = (v: string) =>
	new Date(v).toLocaleString("en-PH", {
		timeZone: "Asia/Manila",
		dateStyle: "medium",
		timeStyle: "short",
	});
export function Table({
	headers,
	rows,
	id,
	browse = false,
	loading = false,
	empty = "No matching records. Try changing the filters.",
}: {
	headers: string[];
	rows: ReactNode[][];
	id?: string;
	browse?: boolean;
	loading?: boolean;
	empty?: string;
}) {
	const [sort, order] = useState({ index: -1, direction: 1 });
	const [page, go] = useState(0);
	const size = 10;
	const current = Math.min(
		page,
		Math.max(0, Math.ceil(rows.length / size) - 1),
	);
	const value = (cell: ReactNode) => {
		const text = String(cell ?? "");
		if (text.startsWith("₱")) return Number(text.slice(1).replaceAll(",", ""));
		if (/^[A-Z][a-z]{2} \d{1,2}, \d{4}/.test(text)) return Date.parse(text);
		return cell;
	};
	const ordered =
		sort.index < 0
			? rows
			: [...rows].sort((a, b) => {
					const x = value(a[sort.index]),
						y = value(b[sort.index]);
					return (
						sort.direction *
						(typeof x === "number" && typeof y === "number"
							? x - y
							: String(x ?? "").localeCompare(String(y ?? ""), "en", {
									numeric: true,
									sensitivity: "base",
								}))
					);
				});
	if (loading) return <Skeleton />;
	return (
		<div className="table-wrap">
			<table className="stackable">
				<thead>
					<tr>
						{headers.map((h, i) => (
							<th
								key={h}
								aria-sort={
									sort.index === i
										? sort.direction === 1
											? "ascending"
											: "descending"
										: undefined
								}
							>
								{browse &&
								rows.length > 1 &&
								rows.every(
									(row) => typeof row[i] !== "object" || row[i] === null,
								) ? (
									<button
										type="button"
										className="sort-head"
										onClick={() => {
											order({
												index: i,
												direction: sort.index === i ? -sort.direction : 1,
											});
											go(0);
										}}
									>
										{h}{" "}
										<span aria-hidden="true">
											{sort.index !== i
												? "↕"
												: sort.direction === 1
													? "↑"
													: "↓"}
										</span>
									</button>
								) : (
									h
								)}
							</th>
						))}
					</tr>
				</thead>
				<tbody id={id}>
					{rows.length ? (
						ordered.map((r, i) => (
							<tr
								key={i}
								className={
									browse && Math.floor(i / size) !== current
										? "off-page"
										: undefined
								}
							>
								{r.map((cell, j) => (
									<td key={j} data-label={headers[j]}>
										{cell}
									</td>
								))}
							</tr>
						))
					) : (
						<tr>
							<td colSpan={headers.length} className="empty">
								{empty}
							</td>
						</tr>
					)}
				</tbody>
			</table>
			{browse && rows.length > size && (
				<div className="pager">
					<button
						type="button"
						disabled={!current}
						onClick={() => go(current - 1)}
					>
						Previous
					</button>
					<span aria-live="polite">
						{current * size + 1}–{Math.min(rows.length, (current + 1) * size)}{" "}
						of {rows.length}
					</span>
					<button
						type="button"
						disabled={(current + 1) * size >= rows.length}
						onClick={() => go(current + 1)}
					>
						Next
					</button>
				</div>
			)}
		</div>
	);
}
export function Metrics({ values }: { values: Record<string, ReactNode> }) {
	return (
		<section className="metrics">
			{Object.entries(values).map(([k, v]) => (
				<div key={k}>
					<span>{k}</span>
					<strong>{v}</strong>
				</div>
			))}
		</section>
	);
}
export function Modal({
	title,
	close,
	children,
	id,
}: {
	title: string;
	close: () => void;
	children: ReactNode;
	id?: string;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	async function dismiss() {
		if (ref.current?.querySelector("form[aria-busy=true]")) return;
		if (
			ref.current?.querySelector("form[data-dirty=true]") &&
			!(await ask("Your edits will be lost.", "Discard changes"))
		)
			return;
		close();
	}
	useEffect(() => {
		const dialog = ref.current!;
		dialog.showModal();
		return () => dialog.close();
	}, []);
	return (
		<dialog
			id={id}
			className="modal active"
			ref={ref}
			aria-label={title}
			onCancel={(e) => {
				e.preventDefault();
				dismiss();
			}}
			onClick={(e) => {
				if (e.target === ref.current) dismiss();
			}}
		>
			<div
				className={
					id === "receiptModal" ? "modal-content receipt" : "modal-content"
				}
			>
				<div className="modal-header">
					<h2>{title}</h2>
					<button
						type="button"
						aria-label="Close"
						className="close-btn"
						onClick={dismiss}
					>
						×
					</button>
				</div>
				{children}
			</div>
		</dialog>
	);
}
export function Form({
	submit,
	children,
	label = "Save",
	id,
	conflict = false,
}: {
	submit: (data: Record<string, string>) => Promise<unknown>;
	children: ReactNode;
	label?: string;
	id?: string;
	conflict?: boolean;
}) {
	const [dirty, mark] = useState(false);
	useEffect(() => {
		if (!dirty) return;
		const warn = (event: BeforeUnloadEvent) => {
			event.preventDefault();
			event.returnValue = true;
		};
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [dirty]);
	const [busy, setBusy] = useState(false),
		[error, setError] = useState("");
	return (
		<form
			id={id}
			data-dirty={dirty}
			aria-busy={busy}
			onChange={() => mark(true)}
			onSubmit={async (e) => {
				e.preventDefault();
				if (busy || conflict) return;
				const values = Object.fromEntries(
					new FormData(e.currentTarget),
				) as Record<string, string>;
				setBusy(true);
				setError("");
				try {
					await submit(values);
					mark(false);
					requestAnimationFrame(() => notify("Changes saved."));
					client.invalidateQueries();
				} catch (err) {
					setError((err as Error).message);
				} finally {
					setBusy(false);
				}
			}}
		>
			{children}
			{conflict && (
				<p role="alert" className="error">
					This record changed or was removed while you were editing. Close and
					reopen it to review the latest version.
				</p>
			)}
			{error && (
				<p role="alert" className="error">
					{error}
				</p>
			)}
			<div className="form-actions">
				<button
					disabled={busy || conflict}
					type="submit"
					className="btn-primary"
				>
					{busy ? "Saving…" : label}
				</button>
			</div>
		</form>
	);
}
export function Field({
	name,
	label,
	type = "text",
	value,
	optional = false,
	options,
	id,
	minimum,
}: {
	name: string;
	label: string;
	type?: string;
	value?: string | number;
	optional?: boolean;
	options?: [string | number, string][];
	id?: string;
	minimum?: number | string;
}) {
	const attrs = {
		id: id || name,
		name,
		required: !optional,
		defaultValue: value ?? "",
	};
	return (
		<label className="form-group">
			{label}
			{options ? (
				<select {...attrs}>
					{optional && <option value="">None</option>}
					{options.map(([k, v]) => (
						<option key={k} value={k}>
							{v}
						</option>
					))}
				</select>
			) : type === "password" ? (
				<Password id={attrs.id} name={name} required={!optional} />
			) : (
				<input
					{...attrs}
					type={type}
					min={minimum}
					step={name === "price" ? "0.01" : undefined}
					autoComplete={type === "password" ? "off" : undefined}
				/>
			)}
		</label>
	);
}
export function Picker({
	label,
	items,
	value,
	onChange,
}: {
	label: string;
	items: Row[];
	value: string;
	onChange: (value: string) => void;
}) {
	return (
		<select
			aria-label={label}
			value={value}
			onChange={(e) => onChange(e.target.value)}
		>
			<option value="">{label}</option>
			{items.map((i) => (
				<option key={i.id} value={i.id}>
					{i.name || i.fullName || i.username}
				</option>
			))}
		</select>
	);
}
