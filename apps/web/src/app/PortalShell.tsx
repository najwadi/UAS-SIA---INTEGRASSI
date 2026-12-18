import { CodeSwitch } from "./References";
declare const __ANDIRA_API_ORIGIN__: string;
import { useEffect, useRef, useState } from "react";
import { accessMode, menuFor, pageFor, urlOf } from "./role-pages";
import type { User } from "./workspace-api";
import logoLeaf from "../assets/logo-andira-daun.png";

const paths: Record<string, string> = {
	login: "M14 4h6v16h-6M3 12h12M10 7l5 5-5 5",
	eye: "M2 12s3.4-7 10-7 10 7 10 7-3.4 7-10 7S2 12 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
	pencil: "M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z",
	eyeOff:
		"M3 3l18 18M9.3 5.4A12 12 0 0 1 12 5c6.6 0 10 7 10 7a20 20 0 0 1-3.4 4.3M6.2 6.2A19 19 0 0 0 2 12s3.4 7 10 7a10 10 0 0 0 5.8-1.8M10 10a3 3 0 0 0 4 4",
	route:
		"M7 6h9a3 3 0 0 1 0 6H8a3 3 0 0 0 0 6h9M7 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0m14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
	panel: "M3 4h18v16H3z M9 4v16",
	check: "M5 12l4.5 4.5L19 7",
	chevron: "M9 6l6 6-6 6",
	unit: "M3 21h18M5 21V4h10v17m0-12h4v12M9 8h2m-2 4h2m-2 4h2",
	sort: "M8 19V5M4 9l4-4 4 4m4-4v14m-4-4 4 4 4-4",
	ascending: "M12 20V4m-6 6 6-6 6 6",
	descending: "M12 4v16m-6-6 6 6 6-6",
	candidate:
		"M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2 M12 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M19 6v6 M16 9h6",
	contract: "M5 20h14 M5 16l1-4 10-10 3 3-10 10z M14 4l3 3",
	close: "M5 5l14 14M5 19L19 5",

	medical: "M2 12h5l3-8 4 16 3-8h5",
	truck:
		"M3 17V5h11v12H9m5-9h4l3 5v4h-1m-6 0h2m-7 0a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0m12 0a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0",
	batch: "M3 7l9-4 9 4-9 4-9-4zm0 5 9 4 9-4M3 17l9 4 9-4",
	scale: "M3 8a16 16 0 0 1 18 0l-2 12H5z M9 9h6m-3 0 2-3M8 16h8",
	exchange: "M3 8h17l-4-4M21 16H4l4 4",
	revision: "M7 4 3 8l4 4M3 8h11a6 6 0 0 1 0 12H8",
	checkList: "M5 5h14v16H5z M9 3h6v4H9z M9 14l2 2 4-5",
	dashboard: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
	documents: "M6 3h8l4 4v14H6z M14 3v5h5 M9 12h6 M9 16h6",
	purchase: "M3 4h2l3 11h10l3-8H6 M10 20h.01 M18 20h.01",
	production: "M3 20V9l6 3V8l6 3V4h4l2 16z M7 16h2 M13 16h2",
	hr: "M16 20v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M17 5a3 3 0 0 1 0 6 M18 14a4 4 0 0 1 3 4",
	support: "M12 3l8 3v6c0 5-5 8-8 10-3-2-8-5-8-10V6z M8 12l3 3 5-6",
	sales: "M3 19h18 M5 15l5-5 4 3 6-8 M15 5h5v5",
	payroll: "M4 5h16v15l-3-2-3 2-3-2-3 2-4-2z M8 9h8 M8 13h5",
	finance: "M3 10l9-6 9 6z M5 20h14 M7 12v5 M12 12v5 M17 12v5",
	stock: "M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10",
	masters: "M4 6h16 M4 12h16 M4 18h16 M8 3v6 M16 9v6 M10 15v6",
	ledger: "M3 5h6q3 0 3 2 0-2 3-2h6v14h-6q-3 0-3 2 0-2-3-2H3z M12 7v14",
	periods: "M4 6h16v15H4z M8 3v6 M16 3v6 M4 11h16",
	reports: "M4 20V4 M4 20h17 M8 16v-4 M13 16V8 M18 16V5",
	profile: "M4 4h16v16H4z M8 9l1 1 2-3 M13 9h4 M8 15l1 1 2-3 M13 15h4",
	menu: "M3 6h18 M3 12h18 M3 18h18",
	arrow: "M4 12h15 M13 6l6 6-6 6",
	exit: "M10 4H4v16h6 M10 12h11 M16 7l5 5-5 5",
};
export function Icon({ name }: { name: string }) {
	return (
		<svg
			className="ui-icon"
			aria-hidden="true"
			width="20"
			height="20"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.65"
			strokeLinecap="round"
			strokeLinejoin="round"
		>
			<path d={paths[name]} />
		</svg>
	);
}
export function PortalBrand({
	workspace = false,
	children,
}: {
	workspace?: boolean;
	children?: React.ReactNode;
}) {
	return (
		<a
			className="portal-brand"
			href={workspace || __ANDIRA_API_ORIGIN__ ? "/workspace" : "/"}
			aria-label={
				workspace
					? "Andira Agro, ringkasan ruang kerja"
					: "Andira Agro, beranda"
			}
		>
			<img
				className="brand-mark"
				src={logoLeaf}
				alt=""
				width="44"
				height="26"
			/>
			<span>
				{children ?? (
					<>
						<strong>Andira Agro</strong>
						<small>Enterprise SIA</small>
					</>
				)}
			</span>
		</a>
	);
}
export function Sidebar({
	items,
	active,
	role,
	permissions = [],
}: {
	items: Record<string, string>;
	active: string;
	role: string;
	permissions?: string[];
}) {
	const [expanded, setExpanded] = useState(false);
	const allGroups = menuFor(role, items);
	const [, setPath] = useState(location.href);
	useEffect(() => {
		const sync = () => setPath(location.href);
		window.addEventListener("andira:navigate", sync);
		window.addEventListener("hashchange", sync);
		return () => {
			window.removeEventListener("andira:navigate", sync);
			window.removeEventListener("hashchange", sync);
		};
	}, []);
	const params = new URLSearchParams(location.search);
	const candidates = allGroups
		.flatMap((g) => g.entries)
		.filter((e) => e.view === active);
	const current =
		candidates.find((e) => {
			if (!e.suffix) return false;
			const target = new URL(urlOf(e), location.origin);
			if (target.searchParams.size === 1) return target.hash === location.hash;
			return [...target.searchParams].every(
				([key, v]) => params.get(key) === v,
			);
		}) ??
		candidates.find((e) => !e.suffix) ??
		candidates[0];
	const toggle = useRef<HTMLButtonElement>(null);
	const drawer = useRef<HTMLDialogElement>(null);
	const [compact, setCompact] = useState(() => {
		try {
			return localStorage.getItem("andira.sidebar") === "compact";
		} catch {
			return false;
		}
	});
	useEffect(() => {
		if (!expanded) return;
		const modal = drawer.current;
		modal?.showModal();
		const wide = window.matchMedia("(min-width: 56rem)");
		function closeWide() {
			if (wide.matches) modal?.close();
		}
		wide.addEventListener("change", closeWide);
		return () => wide.removeEventListener("change", closeWide);
	}, [expanded]);
	const nav = (
		<nav id="portal-navigation" aria-label="Ruang kerja">
			{allGroups.map((g) => {
				const visible = g.entries.filter(
					(entry) =>
						entry.view === "home" ||
						entry.view === "dashboard" ||
						items[entry.view],
				);
				if (!visible.length) return null;
				const links = visible.map((entry) => {
					const mode = accessMode(entry, permissions);
					const accessTitle =
						mode === "edit" ? "Dapat input / ubah" : "Hanya lihat";
					return (
						<a
							key={urlOf(entry)}
							title={`${entry.label} · ${accessTitle}`}
							aria-label={`${entry.label} (${accessTitle})`}
							href={urlOf(entry)}
							onClick={(e) => {
								// Hash changes inside the same workspace do not unmount the mobile drawer.
								if (
									!expanded ||
									e.ctrlKey ||
									e.metaKey ||
									e.shiftKey ||
									e.altKey
								)
									return;
								const link = e.currentTarget;
								if (
									link.hash &&
									link.pathname === location.pathname &&
									link.search === location.search
								)
									drawer.current?.close("navigate");
							}}
							aria-current={current === entry ? "page" : undefined}
						>
							<Icon name={entry.icon ?? entry.view} />
							<span className="side-label">{entry.label}</span>
							{entry.view !== "home" && (
								<span
									className={`side-access side-access-${mode}`}
									title={accessTitle}
									aria-hidden="true"
								>
									<Icon name={mode === "edit" ? "pencil" : "eye"} />
								</span>
							)}
						</a>
					);
				});
				if (g.title === "Modul lainnya" && (!compact || expanded))
					return (
						<details
							key={g.title}
							className="side-group side-extra"
							open={!!current && visible.includes(current)}
						>
							<summary>
								<Icon name="panel" />
								<span>{g.title}</span>
								<Icon name="chevron" />
							</summary>
							{links}
						</details>
					);
				return (
					<div key={g.title} className="side-group">
						<p>{g.title}</p>
						{links}
					</div>
				);
			})}
			<div className="side-group">
				<a
					href="https://troverint.github.io/sia-andira/panduan/"
					target="_blank"
					rel="noopener noreferrer"
					title="Panduan pengguna (tab baru)"
					aria-label="Panduan pengguna (tab baru)"
				>
					<Icon name="support" />
					<span>Panduan pengguna</span>
				</a>
				{(!compact || expanded) && <CodeSwitch />}
			</div>
		</nav>
	);
	const accessLegend = (
		<div className="side-legend" aria-label="Keterangan hak akses menu">
			<span>
				<span className="side-access side-access-edit" aria-hidden="true">
					<Icon name="pencil" />
				</span>
				Input / Ubah
			</span>
			<span>
				<span className="side-access side-access-view" aria-hidden="true">
					<Icon name="eye" />
				</span>
				Hanya Lihat
			</span>
		</div>
	);
	const sizeLabel = compact ? "Perluas navigasi" : "Ringkas navigasi";
	return (
		<aside className="portal-sidebar" data-compact={compact}>
			<div className="side-brand">
				<button
					type="button"
					ref={toggle}
					className="menu-toggle"
					aria-label={expanded ? "Navigasi terbuka" : "Menu"}
					aria-expanded={expanded}
					aria-controls="portal-navigation"
					onClick={() => setExpanded(true)}
				>
					<Icon name="menu" />
				</button>
				<PortalBrand workspace />
			</div>
			{expanded ? (
				<dialog
					ref={drawer}
					className="nav-drawer"
					aria-label="Menu navigasi"
					onPointerDown={(e) => {
						if (e.clientX > e.currentTarget.getBoundingClientRect().right)
							e.currentTarget.close();
					}}
					onClose={(e) => {
						setExpanded(false);
						if (e.currentTarget.returnValue === "navigate") {
							requestAnimationFrame(() =>
								document
									.getElementById(location.hash.slice(1))
									?.focus({ preventScroll: true }),
							);
						} else toggle.current?.focus();
					}}
				>
					<div className="drawer-top">
						<PortalBrand workspace />
						<button
							type="button"
							aria-label="Menu"
							aria-description="Tutup menu"
							aria-expanded="true"
							aria-controls="portal-navigation"
							title="Tutup menu"
							onClick={() => drawer.current?.close()}
						>
							<Icon name="close" />
						</button>
					</div>
					{nav}
					{accessLegend}
				</dialog>
			) : (
				nav
			)}
			{!compact && accessLegend}
			<button
				type="button"
				className="side-resize"
				aria-expanded={!compact}
				aria-controls="portal-navigation"
				title={sizeLabel}
				aria-label={sizeLabel}
				onClick={() => {
					setCompact(!compact);
					try {
						localStorage.setItem(
							"andira.sidebar",
							compact ? "full" : "compact",
						);
					} catch {
						/* Storage is optional. */
					}
				}}
			>
				<Icon name="panel" />
				<span>{sizeLabel}</span>
			</button>
		</aside>
	);
}
export function SessionBar({
	user,
	active,
	disabled,
	onChange,
	onExit,
}: {
	user: User;
	active: string;
	disabled: boolean;
	onChange: (value: string) => void;
	onExit: () => void;
}) {
	const [confirming, setConfirming] = useState(false);
	const exitDialog = useRef<HTMLDialogElement>(null);
	const confirmBtn = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		const modal = exitDialog.current;
		if (!modal) return;
		if (confirming && !modal.open) {
			modal.showModal();
			confirmBtn.current?.focus();
		} else if (!confirming && modal.open) {
			modal.close();
		}
	}, [confirming]);
	const roleName = pageFor(user.role).name;
	return (
		<div className="session-bar">
			<div className="crumb">
				<a href="/workspace">Ruang kerja</a>
				<span aria-hidden="true">/</span>
				<strong>{active}</strong>
			</div>
			<div className="session-controls">
				<label className="session-account">
					<Icon name="unit" />
					<select
						aria-label="Peran dan unit"
						disabled={disabled}
						value={user.role + ":" + user.unit}
						onChange={(e) => onChange(e.target.value)}
					>
						{user.assignments.map((g) => (
							<option key={g.role + ":" + g.unit} value={g.role + ":" + g.unit}>
								{["hrd", "hse", "hrga", "qc"].includes(g.role)
									? g.role.toUpperCase()
									: g.role.charAt(0).toUpperCase() + g.role.slice(1)}{" "}
								· {g.unit}
							</option>
						))}
					</select>
				</label>
				<a
					className="user-avatar"
					title={user.name}
					aria-label={"Profil " + user.name}
					href="/workspace?view=profile"
				>
					{user.name.slice(0, 2).toUpperCase()}
				</a>
				<button
					className="exit-button"
					title="Keluar"
					aria-label="Keluar"
					type="button"
					onClick={() => setConfirming(true)}
					disabled={disabled}
				>
					<Icon name="exit" />
				</button>
			</div>
			<dialog
				ref={exitDialog}
				className="exit-dialog"
				aria-labelledby="exit-dialog-title"
				onClose={() => setConfirming(false)}
				onClick={(e) => {
					if (e.target === e.currentTarget) setConfirming(false);
				}}
			>
				<div className="exit-dialog-body">
					<h2 id="exit-dialog-title">Keluar dari SIA Andira?</h2>
					<p>
						Sesi aktif <strong>{user.name}</strong> ({roleName} · {user.unit})
						akan diakhiri. Anda perlu memasukkan kata sandi saat masuk kembali.
					</p>
					<div className="exit-dialog-actions">
						<button
							type="button"
							className="exit-cancel"
							onClick={() => setConfirming(false)}
						>
							Batal
						</button>
						<button
							type="button"
							ref={confirmBtn}
							className="exit-confirm"
							disabled={disabled}
							onClick={() => {
								setConfirming(false);
								onExit();
							}}
						>
							Ya, Keluar
						</button>
					</div>
				</div>
			</dialog>
		</div>
	);
}
