import { Confirmation, Feedback, Password, notify, Skeleton } from "./feedback";
import Notifications from "./Notifications";
import { createRoot } from "react-dom/client";
import { useState, useEffect, useRef } from "react";
import {
	BrowserRouter,
	Link,
	Routes,
	Route,
	Navigate,
	useLocation,
} from "react-router-dom";
import {
	QueryClientProvider,
	useIsFetching,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import {
	Actor,
	Account,
	client,
	api,
	Modal,
	Form,
	Field,
	expire,
} from "./shared";
import { Dashboard, Reports, Audit } from "./pages/Insights";
import Management from "./pages/Management";
import Inventory from "./pages/Inventory";
import POS from "./pages/POS";
import "./app.css";

function Login() {
	const [error, setError] = useState(
		location.search.includes("expired")
			? "Your session ended. Please sign in again."
			: "",
	);
	const [busy, setBusy] = useState(false);
	return (
		<>
			<header className="logo-header">
				<img
					src="/assets/images/bakery-wordmark.png"
					alt="Golden Crumb Bakery"
				/>
			</header>
			<div className="registration-container">
				<div className="illustration">
					<img src="/assets/images/chef-bg.png" alt="Bakery chef" />
				</div>
				<div className="register-box">
					<h2>Staff login</h2>
					<form
						id="loginForm"
						onSubmit={async (e) => {
							e.preventDefault();
							setBusy(true);
							try {
								const { user } = await api(
									"auth/login",
									Object.fromEntries(new FormData(e.currentTarget)),
								);
								location.assign("/" + user.role + "/dashboard.html");
							} catch (err) {
								setError((err as Error).message);
								setBusy(false);
							}
						}}
					>
						<label htmlFor="loginUser">Username</label>
						<input
							id="loginUser"
							name="username"
							autoComplete="username"
							placeholder="Enter username"
							required
						/>
						<label htmlFor="loginPass">Password</label>
						<Password login required id="loginPass" name="password" />
						<button className="register-btn" disabled={busy}>
							Login
						</button>
						<div role="alert" id="loginError">
							{error}
						</div>
					</form>
				</div>
			</div>
		</>
	);
}
function Icon({ name }: { name: string }) {
	return (
		<svg className="glyph" aria-hidden="true">
			<use href={"/assets/images/icons.svg#" + name} />
		</svg>
	);
}
function Clock() {
	const [now, set] = useState(new Date());
	useEffect(() => {
		const t = setInterval(() => set(new Date()), 1000);
		return () => clearInterval(t);
	}, []);
	return (
		<time title="Manila time">
			<Icon name="CalendarDays" />
			<span>
				{now.toLocaleDateString("en-PH", {
					weekday: "short",
					month: "short",
					day: "numeric",
					year: "numeric",
					timeZone: "Asia/Manila",
				})}
			</span>
			<strong>
				{now.toLocaleTimeString("en-PH", {
					timeZone: "Asia/Manila",
					hour12: true,
					hour: "2-digit",
					minute: "2-digit",
					second: "2-digit",
				})}
			</strong>
		</time>
	);
}
const pages = [
	["dashboard", "Dashboard", "LayoutDashboard", "Dashboard", <Dashboard />],
	["POS", "Sales & Point of Sale", "ShoppingBag", "POS", <POS />],
	[
		"product_management",
		"Product Management",
		"Package",
		"Products",
		<Management resource="products" />,
	],
	[
		"supplier_management",
		"Supplier Management",
		"Truck",
		"Suppliers",
		<Management resource="suppliers" />,
	],
	[
		"inventory_management",
		"Inventory Management",
		"Boxes",
		"Inventory",
		<Inventory />,
	],
	[
		"sales_reports",
		"Sales Report & Analytics",
		"ChartColumn",
		"Reports",
		<Reports />,
	],
	[
		"user_management",
		"User Management",
		"Users",
		"Users",
		<Management resource="users" />,
	],
	["audit_log", "Activity Audit Log", "History", "Audit log", <Audit />],
] as const;
let signingOut = false;
function useLive() {
	const [status, setStatus] = useState("Connecting");
	useEffect(() => {
		let last = Date.now(),
			stream: EventSource | undefined,
			previous: Record<string, number> | undefined;
		function connect() {
			stream?.close();
			if (document.hidden) return;
			client.invalidateQueries();
			stream = new EventSource("/api/changes");
			stream.onopen = () => {
				setStatus("Live");
				client.invalidateQueries();
			};
			stream.onerror = () => setStatus("Reconnecting");
			stream.addEventListener("signed-out", () => {
				if (!signingOut) expire();
			});
			stream.onmessage = (event) => {
				const next = JSON.parse(event.data);
				if (previous && Object.keys(next).some((k) => next[k] !== previous![k]))
					client.invalidateQueries();
				previous = next;
			};
		}
		function touch() {
			if (Date.now() - last > 60000) {
				last = Date.now();
				api("auth/activity", {}).catch(() => {});
			}
		}
		connect();
		const timer = setInterval(() => {
			if (Date.now() - last >= 3600000)
				client.invalidateQueries({ queryKey: ["auth/me"] });
		}, 30000);
		const events = ["pointerdown", "keydown", "wheel", "touchstart"];
		events.forEach((k) =>
			document.addEventListener(k, touch, { passive: true }),
		);
		document.addEventListener("visibilitychange", connect);
		return () => {
			clearInterval(timer);
			stream?.close();
			events.forEach((k) => document.removeEventListener(k, touch));
			document.removeEventListener("visibilitychange", connect);
		};
	}, []);
	return status;
}
function QueryWarning() {
	const cache = useQueryClient().getQueryCache();
	const [failed, set] = useState(false);
	useEffect(() => {
		const refresh = () =>
			set(
				cache
					.findAll({ type: "active" })
					.some((q) => q.state.status === "error"),
			);
		refresh();
		return cache.subscribe(refresh);
	}, [cache]);
	return failed ? (
		<div role="alert" className="panel strip">
			Some records could not be loaded. Figures may be incomplete.{" "}
			<button onClick={() => client.invalidateQueries()}>Retry</button>
		</div>
	) : null;
}
function Workspace() {
	const { pathname } = useLocation();
	const [profile, set] = useState(false);
	const query = useQuery({
		queryKey: ["auth/me"],
		queryFn: async () => {
			const { role, user } = await api("auth/me");
			return { ...user, role } as Actor;
		},
	});
	const actor = query.data;
	const initial = useRef<number | null>(null);
	const loading = useIsFetching();
	const status = useLive();
	const allowed = pages.filter(
		([slug], i) =>
			actor?.role === "admin" ||
			(actor?.role === "manager"
				? i < 6
				: ["dashboard", "POS", "inventory_management"].includes(slug)),
	);
	const current = allowed.find(([name]) =>
		pathname.endsWith("/" + name + ".html"),
	);
	useEffect(() => {
		document.title = (current?.[1] || "Dashboard") + " | Golden Crumb Bakery";
		set(false);
	}, [pathname, current]);
	if (!actor)
		return query.isError ? (
			<button onClick={() => query.refetch()}>Retry connection</button>
		) : (
			<Skeleton />
		);
	if (initial.current === null) initial.current = actor.id;
	if (
		initial.current !== actor.id ||
		!pathname.startsWith("/" + actor.role + "/")
	) {
		location.replace("/" + actor.role + "/dashboard.html");
		return null;
	}
	const base = "/" + actor.role + "/";
	return (
		<Account.Provider value={actor}>
			<Confirmation />
			<Feedback />
			<div className="dashboard-container">
				<header className="topbar">
					<div className="masthead">
						<Link className="brand" to={base + "dashboard.html"}>
							<span className="brand-mark">
								<Icon name="Wheat" />
							</span>
							<span>
								Golden Crumb<small>Bakery</small>
							</span>
						</Link>
						<h1>{current?.[1]}</h1>
						<Clock />
						<Notifications status={status} />
						<div className="account">
							<button
								className="profile-btn"
								title="My account"
								onClick={() => set(true)}
							>
								<strong id="username">
									{actor.fullName || actor.username}
								</strong>
								<span>
									{
										{
											admin: "Administrator",
											manager: "Manager",
											worker: "Worker",
										}[actor.role]
									}
								</span>
							</button>
							<button
								className="logout-btn"
								aria-label="Logout"
								onClick={async () => {
									try {
										signingOut = true;
										await api("auth/logout", {});
										location.replace("/login.html");
									} catch {
										signingOut = false;
										notify("Logout failed. Please retry.");
									}
								}}
							>
								<Icon name="LogOut" />
							</button>
						</div>
					</div>
					<nav className="page-tabs" aria-label="Main">
						{allowed.map(([slug, title, icon, label]) => (
							<Link
								key={slug}
								to={base + slug + ".html"}
								title={title}
								aria-current={slug === current?.[0] ? "page" : undefined}
							>
								<Icon name={icon} />
								<span>{label}</span>
							</Link>
						))}
					</nav>
				</header>
				<main key={pathname} className="main-content" aria-busy={!!loading}>
					<QueryWarning />
					<Routes>
						{allowed.map(([slug, , , , page]) => (
							<Route key={slug} path={base + slug + ".html"} element={page} />
						))}
						<Route
							path="*"
							element={<Navigate replace to={base + "dashboard.html"} />}
						/>
					</Routes>
				</main>
			</div>
			{profile && (
				<Modal id="accountModal" title="My account" close={() => set(false)}>
					<Form
						label="Save changes"
						submit={async (data) => {
							if (data.password !== data.repeat)
								throw Error("New passwords do not match.");
							await api("auth/profile", data, "PUT");
							set(false);
							if (data.password) expire();
						}}
					>
						<Field
							id="profileName"
							label="Full name"
							name="fullName"
							value={actor.fullName || actor.username}
						/>
						<Field
							label="Current password"
							name="currentPassword"
							type="password"
						/>
						<Field
							id="profilePassword"
							label="New password (optional)"
							name="password"
							type="password"
							optional
						/>
						<Field
							id="repeatPassword"
							label="Confirm new password"
							name="repeat"
							type="password"
							optional
						/>
						<p>Changing your password signs you out on all devices.</p>
					</Form>
				</Modal>
			)}
		</Account.Provider>
	);
}
const path = location.pathname;
createRoot(document.getElementById("root")!).render(
	path === "/login.html" ? (
		<Login />
	) : path.split("/").length === 2 ? (
		<>
			<img src="/assets/images/bakery-logo.png" alt="Golden Crumb Bakery" />
			<a href="/login.html">Staff login →</a>
		</>
	) : (
		<QueryClientProvider client={client}>
			<BrowserRouter>
				<Workspace />
			</BrowserRouter>
		</QueryClientProvider>
	),
);
