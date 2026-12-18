import { api, decimal, money, type CellRow as Row } from "./workspace-api";
import { workflows } from "../../../../shared/hr-workflows";

export type Report = Record<string, Row[]>;
export type Route = [string, string];
export type Metric = {
	label: string;
	value: string;
	hint: string;
	icon: string;
	href?: string;
};
export type Line = {
	title: string;
	detail: string;
	value: string;
	href?: string;
	attention?: boolean;
};
export type Segment = {
	label: string;
	value: string;
	size: number;
	color?: string;
	note?: string;
};
export type DashboardChart = {
	variant: "bars" | "donut" | "trend";
	subtitle?: string;
	centerLabel?: string;
	centerValue?: string;
	max?: number;
	showPercent?: boolean;
	segments: Segment[];
};
export type Panel = {
	id?: string;
	title: string;
	link?: Route;
	lines: Line[];
	empty?: string;
	breakdown?: { label: string; segments: Segment[] };
	chart?: DashboardChart;
	limit?: number;
};
export type Board = {
	action: Route;
	metrics: Metric[];
	flow: Route[];
	panels: Panel[];
};
export const to = (target: string) => "/workspace?view=" + target;
export const support = (kind: string) => to("support&kind=" + kind);
export const browse = (name: string, href: string): Route => [name, to(href)];
export const stat = (
	label: string,
	value: string | number,
	hint: string,
	icon: string,
	href?: string,
): Metric => ({
	label,
	value: typeof value === "number" ? decimal(value) : value,
	hint,
	icon,
	href,
});
export const line = (
	title: unknown,
	detail: string,
	value: unknown,
	href?: string,
	attention = false,
): Line => ({
	title: String(title),
	detail,
	value: String(value),
	href,
	attention,
});
export const amount = (n: unknown) => money(String(n)).replace(/,00$/, "");
export const qty = (n: Row[string]) =>
	decimal(n)
		.replace(/(,\d*?)0+$/, "$1")
		.replace(/,$/, "");
export const kg = (n: Row[string]) => qty(n) + " kg";
export const date = (v: unknown, full = false) =>
	v
		? new Date(
				String(v).length === 10 ? v + "T00:00:00+07:00" : String(v),
			).toLocaleDateString("id-ID", {
				day: "numeric",
				month: "short",
				year: full ? "numeric" : undefined,
				timeZone: "Asia/Jakarta",
			})
		: "—";
export const today = () =>
	new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });
export const states: Record<string, string> = {
	draft: "Draf",
	posted: "Terposting",
	submitted: "Diajukan",
	returned: "Perlu revisi",
	sent: "Dikirim",
	approved: "Disetujui",
	recorded: "Tercatat",
	verified: "Diverifikasi",
	processed: "Diolah",
	final: "Final",
	release: "Rilis",
	downgrade: "Turun mutu",
	scrap: "Afkir",
	rework: "Olah ulang",
	hold: "Ditahan",
	paid: "Dibayar",
};
export const status = (r: Row) => states[String(r.state)] ?? String(r.state);
// Accumulate DECIMAL as signed fixed-point values, including fractional kilograms.
export function units(value: Row[string], places = 2) {
	const raw = String(value ?? 0);
	const [whole, fraction = ""] = raw.replace(/^-/, "").split(".");
	return (
		(raw.startsWith("-") ? -1n : 1n) *
		BigInt(whole + fraction.padEnd(places, "0").slice(0, places))
	);
}
export function fixed(value: bigint, places = 2) {
	const digits = (value < 0n ? -value : value)
		.toString()
		.padStart(places + 1, "0");
	return (
		(value < 0n ? "-" : "") +
		digits.slice(0, -places) +
		"." +
		digits.slice(-places)
	);
}
export const sum = (rows: Row[], key: string, places = 2) =>
	rows.reduce((s, r) => s + units(r[key], places), 0n);
export const rupiah = (rows: Row[], key: string) =>
	amount(fixed(sum(rows, key)));
export const weight = (rows: Row[], key: string) =>
	kg(fixed(sum(rows, key, 3), 3));
export const part = (label: string, n: bigint): Segment => ({
	label,
	value: amount(fixed(n)),
	size: Number(n),
});
export const read = (path: string) => api<Report>(path);
export const rows = (path: string) => api<Row[]>(path);
export const unique = (rs: Row[], key: string) =>
	new Set(rs.map((r) => r[key])).size;
export const priorities = (rs: Line[]) =>
	rs.sort((a, b) => Number(!!b.attention) - Number(!!a.attention));

export async function tasks() {
	const { pending, operations } = await api<{
		pending: Row[];
		operations: Row[];
	}>("profile");
	return [
		...pending.map((r) =>
			line(
				workflows[String(r.kind)].label,
				String(r.reference),
				r.state,
				support(String(r.kind)) + "&record=" + r.id,
				true,
			),
		),
		...operations.map((r) =>
			line(
				r.label,
				String(r.reference),
				"Tinjau",
				String(r.href) + (String(r.href).includes("outputId=") ? "#mutu" : ""),
				true,
			),
		),
	];
}
export const taskPanel = (queue: Line[]): Panel => ({
	title: "Perlu tindakan",
	lines: queue,
	limit: 4,
	link: browse("Semua tugas", "profile"),
	empty: "Tidak ada tugas tertunda di unit ini.",
});
export const register = (target: string) => browse("Lihat semua", target);
export const budgetPanel = (budgets: Row[]): Panel => {
	const latest = budgets.reduce(
		(last, b) => (String(b.month_key) > last ? String(b.month_key) : last),
		"",
	);
	const selected = budgets.filter((b) => b.month_key === latest);
	const used = sum(selected, "realized"),
		committed = sum(selected, "committed"),
		left = sum(selected, "available");
	return {
		title: "Anggaran pembelian",
		link: register("purchase#anggaran"),
		breakdown: selected.length
			? {
					label: latest + " · Pagu " + rupiah(selected, "ceiling"),
					segments: [
						part("Realisasi", used),
						part("Komitmen", committed),
						part("Tersedia", left),
					],
				}
			: undefined,
		lines: [],
		empty: "Belum ada anggaran pembelian.",
	};
};
