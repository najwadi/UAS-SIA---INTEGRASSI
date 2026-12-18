import { Reference } from "./References";
import { DonutChart, HorizontalBarChart, TrendBarChart } from "./Charts";
import { focusSection } from "./destinations";
import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./PortalShell";
import { Loading } from "./Loading";
import { type User, type CellRow } from "./workspace-api";
import {
	type Route,
	type Panel,
	type Board,
	type Metric,
	read,
	stat,
	to,
	rupiah,
	tasks,
	taskPanel,
	weight,
	today,
	date,
} from "./dashboard-model";
import { people, system } from "./dashboard-people";
import { books, management, treasury } from "./dashboard-finance";
import { buying, factory, revenue } from "./dashboard-operations";

async function boardFor(user: User): Promise<Board> {
	switch (user.role) {
		case "admin":
			return system();
		case "hrga":
		case "hse":
			return people(user.role === "hse", await tasks());
		case "pengadaan":
			return buying(false);
		case "gudang": {
			const [board, queue] = await Promise.all([buying(true), tasks()]);
			if (queue.length) board.panels.unshift(taskPanel(queue));
			return board;
		}
		case "produksi":
		case "qc":
			return factory(user.role === "qc");
		case "sales":
			return revenue();
		case "treasury":
			return treasury();
		case "manajer":
			return management(user, await tasks());
		case "akuntansi":
		case "auditor":
			return books(user);
		default:
			return {
				action: ["Buka tugas", to("profile")],
				metrics: [],
				flow: [],
				panels: [taskPanel(await tasks())],
			};
	}
}
function useRead<T>(load: () => Promise<T>) {
	const [data, setData] = useState<T>();
	const [failure, fail] = useState(false);
	const [attempt, retry] = useState(0);
	// biome-ignore lint/correctness/useExhaustiveDependencies: parent keyed by assignment, only a manual retry repeats the read
	useEffect(() => {
		let active = true;
		load()
			.then((value) => {
				if (active) setData(value);
			})
			.catch(() => {
				if (active) fail(true);
			});
		return () => {
			active = false;
		};
	}, [attempt]);
	return {
		data,
		error: failure ? (
			<div className="dash-failure" role="alert">
				Ringkasan belum dapat dimuat. Tetap di akun ini, cek koneksi dan unit di Dasbor, lalu coba lagi. Jika masih gagal, beri tahu Admin.{" "}
				<button
					type="button"
					onClick={() => {
						fail(false);
						retry((n) => n + 1);
					}}
				>
					Coba lagi
				</button>
			</div>
		) : null,
	};
}

function Indicators({ items }: { items: Metric[] }) {
	return (
		<div className="workforce dash-indicators">
			{items.map(({ label, value, hint, icon, href }) => {
				const content = (
					<>
						<span>
							<Icon name={icon} />
							{label}
						</span>
						<strong data-long={value.length > 12}>{value}</strong>
						<small>{hint}</small>
					</>
				);
				return href ? (
					<a key={label} className="pay-metric" href={href}>
						{content}
					</a>
				) : (
					<div className="pay-metric" key={label}>
						{content}
					</div>
				);
			})}
		</div>
	);
}
export function Flow({ steps, label }: { steps: Route[]; label: string }) {
	return (
		<nav className="dash-flow" aria-label={label}>
			{steps.map(([name, url], index) => (
				<a key={url} href={url}>
					<span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
					{name}
					<Icon name="chevron" />
				</a>
			))}
		</nav>
	);
}
function Card({ panel }: { panel: Panel }) {
	const [expanded, expand] = useState(false);
	const { title, link, lines, empty, breakdown, chart, limit = 5 } = panel;
	const over = lines.length - limit;
	const uniqueTitle = link?.[0] === "Lihat semua";
	return (
		<section
			className="dash-card"
			id={panel.id}
			ref={panel.id ? focusSection : undefined}
			tabIndex={panel.id ? -1 : undefined}
		>
			<div className="panel-top">
				<h2>{title}</h2>
				{link && (
					<a href={link[1]}>
						{link[0]}
						{uniqueTitle && <span className="sr-only"> · {title}</span>}
						<Icon name="chevron" />
					</a>
				)}
			</div>
			{chart && (
				<div className="dash-chart-box">
					{chart.variant === "donut" ? (
						<DonutChart
							subtitle={chart.subtitle}
							centerLabel={chart.centerLabel}
							centerValue={chart.centerValue}
							segments={chart.segments}
						/>
					) : chart.variant === "trend" ? (
						<TrendBarChart
							subtitle={chart.subtitle}
							items={chart.segments}
							max={chart.max}
						/>
					) : (
						<HorizontalBarChart
							subtitle={chart.subtitle}
							items={chart.segments}
							max={chart.max}
							showPercent={chart.showPercent ?? true}
						/>
					)}
				</div>
			)}
			{!chart && breakdown && (
				<div className="dash-chart-box">
					<HorizontalBarChart
						subtitle={breakdown.label}
						items={breakdown.segments}
						showPercent
					/>
				</div>
			)}
			{!chart && !breakdown && !lines.length && (
				<p className="dash-empty">
					{empty ?? "Belum ada catatan di unit ini."}
				</p>
			)}
			{lines.slice(0, expanded ? lines.length : limit).map((r, i) => {
				const body = (
					<>
						<div>
							<strong>
								<Reference value={r.title} />
							</strong>
							<small>
								<Reference value={r.detail} />
							</small>
						</div>
						<span data-attention={r.attention}>
							<Reference value={r.value} />
						</span>
						{r.href && <Icon name="chevron" />}
					</>
				);
				const key = [r.href, r.title, r.detail, i].join("/");
				return r.href ? (
					<a key={key} className="dash-line" href={r.href}>
						{body}
					</a>
				) : (
					<div className="dash-line" key={key}>
						{body}
					</div>
				);
			})}
			{over > 0 && (
				<button
					className="dash-expand"
					type="button"
					aria-expanded={expanded}
					onClick={() => expand(!expanded)}
				>
					{expanded ? "Ringkas" : "Tampilkan " + over + " lainnya"}
				</button>
			)}
		</section>
	);
}
export function UnitOverview({ user }: { user: User }) {
	const { data, error } = useRead(() => boardFor(user));
	if (error) return error;
	if (!data) return <Loading dashboard label="Memuat dashboard unit" />;
	// Keep related panels together without leaving a gap beneath shorter lists.
	const [first, second, third, ...more] = data.panels;
	const primary = more.length ? [first, third] : [first];
	const secondary = more.length ? [second, ...more] : [second, third];
	const target = document.getElementById("period-control");
	return (
		<div className="unit-overview" data-account-view={user.role}>
			{target &&
				createPortal(
					<a className="dashboard-action" href={data.action[1]}>
						{data.action[0]}
						<Icon name="arrow" />
					</a>,
					target,
				)}
			<Indicators items={data.metrics} />
			{!!data.flow.length && <Flow label="Alur kerja" steps={data.flow} />}
			<div className="dash-grid">
				{[primary, secondary].map(
					(group) =>
						group[0] && (
							<div className="dash-stack" key={group[0].title}>
								{group.map(
									(panel) => panel && <Card key={panel.title} panel={panel} />,
								)}
							</div>
						),
				)}
			</div>
		</div>
	);
}

export function FieldSummary({
	rows,
	employees,
}: {
	rows: CellRow[];
	employees: number;
}) {
	const day = today();
	const valid = rows.filter(
		(r) => r.kind === "fieldwork" && r.state !== "Dibatalkan",
	);
	const daily = valid.filter((r) => r.day === day);
	return (
		<div className="unit-overview">
			<Indicators
				items={[
					stat("Karyawan unit", employees, "Terdaftar di unit", "hr"),
					stat("Presensi hari ini", daily.length, date(day, true), "periods"),
					stat(
						"Panen hari ini",
						weight(daily, "harvest"),
						"Dari catatan regu",
						"production",
					),
					stat(
						"Perlu revisi",
						valid.filter((r) => r.state === "Dikembalikan").length,
						"Semua tanggal",
						"profile",
						to("profile"),
					),
				]}
			/>
			<Flow
				label="Alur lapangan"
				steps={[
					["Catat panen", "#regu"],
					["Rekap regu", to("reports&report=fieldwork")],
					["Tugas saya", to("profile")],
				]}
			/>
		</div>
	);
}
export function CashSummary() {
	const { data, error } = useRead(() => read("finance"));
	if (error) return error;
	if (!data) return <Loading compact label="Memuat ringkasan kas" />;
	return (
		<Indicators
			items={[
				stat(
					"Dana tersedia",
					rupiah(data.banks, "available"),
					data.banks.length + " rekening",
					"finance",
					to("finance#rekening"),
				),
				stat(
					"Dana direservasi",
					rupiah(data.banks, "reserved"),
					"Untuk pembayaran",
					"contract",
					to("finance#voucher"),
				),
				stat(
					"Sisa kewajiban",
					rupiah(data.liabilities, "outstanding_amount"),
					"Tagihan dan utang terbuka",
					"ledger",
					to("finance#kewajiban"),
				),
				stat(
					"Mutasi terbuka",
					data.statements.filter((r) => Number(r.clearing) !== 0).length,
					"Belum dialokasikan penuh",
					"documents",
					to("finance#rekonsiliasi"),
				),
			]}
		/>
	);
}
