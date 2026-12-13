import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// Keep filters only for the lifetime of this signed-in workspace.
const filters = new Map<string, string>();
export function useFilter(name: string, initial = "") {
	const key = location.pathname + "/" + name;
	const [value, set] = useState(() => filters.get(key) ?? initial);
	return [
		value,
		(next: string) => {
			filters.set(key, next);
			set(next);
		},
	] as const;
}

export function notify(message: string) {
	window.dispatchEvent(new CustomEvent("bakery-notice", { detail: message }));
}
export function Feedback() {
	const [notice, set] = useState<{ message: string; host: Element } | null>(
		null,
	);
	useEffect(() => {
		function receive(event: Event) {
			const dialogs = document.querySelectorAll("dialog[open]");
			set({
				message: (event as CustomEvent<string>).detail,
				host: dialogs[dialogs.length - 1] || document.body,
			});
		}
		window.addEventListener("bakery-notice", receive);
		return () => window.removeEventListener("bakery-notice", receive);
	}, []);
	useEffect(() => {
		if (!notice) return;
		const timer = setTimeout(() => set(null), 4500);
		return () => clearTimeout(timer);
	}, [notice]);
	return notice
		? createPortal(
				<div role="status" className="toast">
					{notice.message}
					<button aria-label="Dismiss message" onClick={() => set(null)}>
						×
					</button>
				</div>,
				notice.host,
			)
		: null;
}

export function ask(message: string, action: string) {
	return new Promise<boolean>((resolve) => {
		window.dispatchEvent(
			new CustomEvent("bakery-question", {
				detail: { message, action, resolve },
			}),
		);
	});
}
export function Confirmation() {
	const [question, set] = useState<{
		message: string;
		action: string;
		resolve: (yes: boolean) => void;
	}>();
	const ref = useRef<HTMLDialogElement>(null);
	useEffect(() => {
		function receive(e: Event) {
			set((e as CustomEvent).detail);
		}
		window.addEventListener("bakery-question", receive);
		return () => window.removeEventListener("bakery-question", receive);
	}, []);
	useEffect(() => {
		if (question) ref.current?.showModal();
	}, [question]);
	function finish(yes: boolean) {
		ref.current?.close();
		question?.resolve(yes);
		set(undefined);
	}
	return question ? (
		<dialog
			ref={ref}
			className="modal active"
			aria-label={question.action}
			onCancel={(e) => {
				e.preventDefault();
				finish(false);
			}}
			onClick={(e) => {
				if (e.target === ref.current) finish(false);
			}}
		>
			<div className="modal-content">
				<h2>{question.action}</h2>
				<p>{question.message}</p>
				<div className="form-actions">
					<button onClick={() => finish(false)}>Cancel</button>
					<button onClick={() => finish(true)}>{question.action}</button>
				</div>
			</div>
		</dialog>
	) : null;
}
export function Skeleton() {
	return (
		<div role="status" aria-label="Loading records" className="skeleton">
			<i />
			<i />
			<i />
		</div>
	);
}
export function Password({
	id,
	name,
	required,
	login = false,
}: {
	id: string;
	name: string;
	required: boolean;
	login?: boolean;
}) {
	const [shown, set] = useState(false);
	return (
		<span className="password-wrap">
			<input
				type={shown ? "text" : "password"}
				id={id}
				name={name}
				required={required}
				autoComplete={login ? "current-password" : "off"}
				placeholder={login ? "Enter password" : undefined}
			/>
			<button
				type="button"
				aria-controls={id}
				aria-label={shown ? "Hide password" : "Show password"}
				onClick={() => set(!shown)}
			>
				{shown ? "Hide" : "Show"}
			</button>
		</span>
	);
}
