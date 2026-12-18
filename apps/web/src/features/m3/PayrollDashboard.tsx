import { ErrorHelp } from "../../app/ErrorHelp";
import { DonutChart, TrendBarChart } from "../../app/Charts";
import { Reference } from "../../app/References";
import { focusSection } from "../../app/destinations";
import { Flow, CashSummary } from "../../app/UnitOverview";
import { to, support } from "../../app/dashboard-model";
import { createPortal } from "react-dom";
import { Loading } from "../../app/Loading";
import { useEffect, useState } from "react";
import { Icon } from "../../app/PortalShell";
import { api, money, type User } from "../../app/workspace-api";
import { workflows } from "../../../../../shared/hr-workflows";
import "./payroll-dashboard.css";

type Period = {
	id: number;
	month_key: string;
	kind: string;
	state: string;
	created_by: number;
	employees: number;
	gross: string;
	net: string;
	withholding: string;
	outstanding: string;
	allocated: string;
	complete_coverage: number;
};
type Day = { day: string; total: number; present: number };
type Summary = {
	runs: Period[];
	hr?: {
		new_placements: number;
		active: number;
		leave_pending: number;
		expiring: number;
	};
	attendance?: Day[];
};
type Task = { href: string; reference: string; label: string };
type Inbox = {
	operations: Task[];
	pending: { id: number; kind: string; reference: string }[];
};
const periodName = (r: Period) =>
	new Intl.DateTimeFormat("id-ID", {
		month: "long",
		year: "numeric",
		timeZone: "UTC",
	}).format(new Date(r.month_key + "-15T00:00:00Z")) +
	" · " +
	(r.kind === "thr" ? "THR" : "Reguler");
const runUrl = (r: Period) => "/workspace?view=payroll&runId=" + r.id;
const paymentUrl = (r: Period) => "/workspace?view=finance&payrollId=" + r.id;
const stages = [
	"Perhitungan HRD",
	"Verifikasi Finance",
	"Persetujuan manajemen",
	"Posting",
	"Pembayaran",
];
const stateNames: Record<string, string> = {
	draft: "Draf",
	returned: "Perlu revisi",
	verified: "Menunggu persetujuan",
	approved: "Siap diposting",
	posted: "Terposting",
};
const ready = (r: Period, user: User) =>
	r.state === "draft" &&
	r.created_by !== user.id &&
	Number(r.employees) > 0 &&
	Boolean(Number(r.complete_coverage));
const payable = (r: Period) =>
	r.state === "posted" && Number(r.outstanding) > 0;
function action(r: Period, user: User): [string, string] {
	if (
		user.role === "hrd" &&
		r.created_by === user.id &&
		["draft", "returned"].includes(r.state)
	)
		return [
			runUrl(r),
			r.state === "returned" ? "Revisi payroll" : "Buka perhitungan",
		];
	if (user.role === "finance") {
		if (ready(r, user)) return [runUrl(r), "Verifikasi payroll"];
		if (r.state === "approved") return [runUrl(r), "Tinjau untuk posting"];
		if (payable(r)) return [paymentUrl(r), "Proses pembayaran gaji"];
	}
	return [runUrl(r), "Lihat rincian payroll"];
}
function StageTrack({
	currentStage,
	returned,
}: {
	currentStage: number;
	returned: boolean;
}) {
	return (
		<ol
			className="pay-stages"
			aria-label="Tahapan payroll"
			data-returned={returned}
		>
			{stages.map((s, i) => (
				<li
					key={s}
					data-step={
						i < currentStage ? "done" : i === currentStage ? "current" : "later"
					}
					aria-current={i === currentStage ? "step" : undefined}
				>
					<b aria-hidden="true">
						{i < currentStage ? <Icon name="check" /> : i + 1}
					</b>
					<span>
						<span className="sr-only">
							{i < currentStage
								? "Selesai, "
								: i === currentStage
									? "Saat ini, "
									: "Belum dimulai, "}
						</span>
						{s}
					</span>
				</li>
			))}
		</ol>
	);
}
function formatDay(day: string) {
	return new Date(day + "T00:00:00").toLocaleDateString("id-ID", {
		day: "numeric",
		month: "short",
		year: "numeric",
	});
}
function Metric({
	href,
	label,
	value,
	hint,
	icon,
}: {
	href: string;
	label: string;
	value: string | number;
	hint: string;
	icon: string;
}) {
	return (
		<a
			className="pay-metric"
			data-attention={
				["contract", "periods"].includes(icon) && Number(value) > 0
			}
			href={href}
		>
			<span>
				<Icon name={icon} />
				{label}
			</span>
			<strong>{value}</strong>
			<small>{hint}</small>
		</a>
	);
}
function statusText(x: Period) {
	return x.state === "posted" && !payable(x)
		? "Lunas"
		: (stateNames[x.state] ?? x.state);
}
function PayrollStatus({ period }: { period: Period }) {
	return (
		<span
			className="state-pill"
			data-state={
				period.state === "posted" && !payable(period) ? "paid" : period.state
			}
		>
			{statusText(period)}
		</span>
	);
}
function Attendance({ days }: { days: Day[] }) {
	const items = days.slice(0, 7).map((d) => {
		const total = Number(d.total);
		const present = Number(d.present);
		const pct = total > 0 ? Math.round((present / total) * 100) : 0;
		return {
			label: new Date(d.day + "T00:00:00").toLocaleDateString("id-ID", {
				day: "numeric",
				month: "short",
			}),
			value: `${present}/${total} hadir (${pct}%)`,
			size: pct,
			note: `${pct}%`,
			color: pct >= 90 ? "#176b4a" : pct >= 75 ? "#c78524" : "#b83b3b",
		};
	});
	return (
		<section className="pay-panel attendance">
			<div className="panel-top">
				<h2>Riwayat kehadiran</h2>
				<a href="/workspace?view=hr">
					Presensi <Icon name="chevron" />
				</a>
			</div>
			{days.length ? (
				<TrendBarChart
					subtitle="Rasio kehadiran harian terhadap total karyawan tercatat (%)"
					items={items}
					max={100}
				/>
			) : (
				<p className="quiet">Belum ada catatan presensi.</p>
			)}
		</section>
	);
}
function PayInbox({ rows, hr }: { rows: Task[]; hr: boolean }) {
	return (
		<section className="pay-panel inbox">
			<div className="panel-top">
				<h2>{hr ? "Tugas HRD" : "Tugas Finance"}</h2>
				<span>{rows.length} tugas</span>
			</div>
			{rows.length ? (
				<ul className="worklist">
					{rows.map((t) => (
						<li key={t.href + t.label + t.reference}>
							<a href={t.href}>
								<span>
									<strong>{t.label}</strong>
									<small>
										<Reference value={t.reference} />
									</small>
								</span>
								<Icon name="chevron" />
							</a>
						</li>
					))}
				</ul>
			) : (
				<p className="quiet">Tidak ada tugas tertunda.</p>
			)}
		</section>
	);
}
export function PayrollDashboard({ user }: { user: User }) {
	const [data, setData] = useState<Summary>(),
		[tasks, setTasks] = useState<Task[]>([]),
		[error, setError] = useState(""),
		[retry, setRetry] = useState(0),
		[picked, setPicked] = useState(
			new URLSearchParams(location.search).get("period") ?? "",
		),
		[queue] = useState(
			new URLSearchParams(location.search).get("queue") ?? "all",
		);
	// biome-ignore lint/correctness/useExhaustiveDependencies: Retry repeats the two reads after a failed request.
	useEffect(() => {
		let live = true;
		Promise.all([api<Summary>("payroll/dashboard"), api<Inbox>("profile")])
			.then(([summary, inbox]) => {
				if (!live) return;
				setData(summary);
				setTasks([
					...inbox.pending.map((x) => ({
						reference: x.reference,
						label: workflows[x.kind]?.label ?? x.kind,
						href: "/workspace?view=support&kind=" + x.kind + "&record=" + x.id,
					})),
					...inbox.operations.filter(
						(t) => !["Verifikasi payroll", "Posting payroll"].includes(t.label),
					),
				]);
			})
			.catch((e) => {
				if (live) setError(e.message);
			});
		return () => {
			live = false;
		};
	}, [retry]);
	useEffect(() => {
		if (data && location.hash === "#periode-payroll")
			focusSection(document.getElementById("periode-payroll"));
	}, [data]);
	if (error)
		return (
			<div role="alert">
				<ErrorHelp message={error} />{" "}
				<button
					type="button"
					onClick={() => {
						setError("");
						setRetry((n) => n + 1);
					}}
				>
					Coba lagi
				</button>
			</div>
		);
	if (!data)
		return <Loading dashboard label={"Memuat ringkasan unit " + user.unit} />;
	const hr = user.role === "hrd",
		runs = data.runs,
		r =
			runs.find((x) => String(x.id) === picked) ??
			runs.find(
				(x) =>
					x.month_key ===
					new Date()
						.toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" })
						.slice(0, 7),
			) ??
			runs[0];
	const verify = runs.filter((x) => ready(x, user)),
		payments = runs.filter(payable);
	const queueRows =
		!hr && queue === "verify"
			? verify
			: !hr && queue === "payment"
				? payments
				: runs;
	const taskRows = [
		...runs
			.filter((x) =>
				hr
					? x.created_by === user.id &&
						(x.state === "returned" ||
							(x.state === "draft" &&
								!(x.employees > 0 && Number(x.complete_coverage))))
					: ready(x, user) || payable(x) || x.state === "approved",
			)
			.map((x) => ({
				href: action(x, user)[0],
				label: action(x, user)[1],
				reference: periodName(x),
			})),
		...tasks,
	];
	const currentStage = !r
		? -1
		: r.state === "posted"
			? payable(r)
				? 4
				: 5
			: r.state === "approved"
				? 3
				: r.state === "verified"
					? 2
					: r.state === "draft" &&
							r.employees > 0 &&
							Number(r.complete_coverage)
						? 1
						: 0;
	const lastDay = data.attendance?.[0];

	const host = document.getElementById("period-control");
	const stageNote =
		r?.state === "returned"
			? "Dikembalikan untuk revisi HRD"
			: currentStage === 1
				? "Perhitungan lengkap, siap diverifikasi Finance"
				: currentStage === 5
					? "Terposting, tidak ada sisa utang gaji"
					: currentStage === 4
						? "Sisa utang gaji " + money(String(r?.outstanding))
						: currentStage === 2
							? "Menunggu persetujuan manajemen"
							: currentStage === 3
								? "Disetujui, siap diposting"
								: "Perhitungan HRD belum lengkap";
	const days = data.attendance ?? [];
	const urlForQueue = (mode: string) =>
		"/workspace?view=dashboard&queue=" +
		mode +
		(r ? "&period=" + r.id : "") +
		"#periode-payroll";
	const workforce = data.hr;
	return (
		<div className={hr ? "pay-dash people" : "pay-dash funds"}>
			{r &&
				host &&
				createPortal(
					<label className="period-select">
						<Icon name="periods" />
						<select
							aria-label="Periode payroll"
							value={r.id}
							onChange={(e) => {
								const value = e.target.value;
								const url = new URL(location.href);
								url.searchParams.set("period", value);
								history.replaceState(history.state, "", url);
								setPicked(value);
							}}
						>
							{runs.map((x) => (
								<option key={x.id} value={x.id}>
									{periodName(x)}
								</option>
							))}
						</select>
					</label>,
					host,
				)}
			{hr && workforce && (
				<div className="workforce">
					<Metric
						label="Karyawan aktif"
						value={workforce.active}
						hint={workforce.new_placements + " baru dalam 12 bulan"}
						href="/workspace?view=hr"
						icon="hr"
					/>
					<Metric
						label="Kehadiran terakhir"
						value={lastDay ? lastDay.present + " / " + lastDay.total : "—"}
						hint={lastDay ? formatDay(lastDay.day) : "Belum ada presensi"}
						href="/workspace?view=hr"
						icon="profile"
					/>
					<Metric
						label="Cuti dan izin"
						value={workforce.leave_pending}
						hint="Menunggu keputusan"
						href="/workspace?view=support&kind=leave"
						icon="periods"
					/>
					<Metric
						label="Kontrak berakhir"
						value={workforce.expiring}
						hint="Dalam 35 hari ke depan"
						href="/workspace?view=support&kind=contract"
						icon="contract"
					/>
				</div>
			)}
			{!hr && <CashSummary />}
			<Flow
				label={hr ? "Alur SDM" : "Alur Finance"}
				steps={
					hr
						? [
								["Rekrutmen", support("candidate")],
								["Presensi", to("hr")],
								["Penilaian", support("performance")],
								["Penggajian", to("payroll")],
							]
						: [
								["Payroll", "#periode-payroll"],
								["Invoice", to("sales&area=invoice")],
								["Pembayaran", to("finance")],
								["Mutasi bank", to("finance#rekonsiliasi")],
							]
				}
			/>
			<div className="pay-layout">
				<div className="pay-column">
					<section className="pay-panel pay-feature">
						{r ? (
							<>
								<div className="panel-top">
									<h2>
										{hr ? "Payroll" : "Rincian penggajian"}{" "}
										<span>· {r.employees} slip</span>
									</h2>
									<PayrollStatus period={r} />
								</div>
								<div className="pay-totals">
									<div className="net">
										<span>Gaji bersih</span>
										<strong>{money(String(r.net))}</strong>
									</div>
									{!hr && (
										<dl className="pay-breakdown">
											<dt>Gaji bruto</dt>
											<dd>{money(String(r.gross))}</dd>
											<dt>Potongan</dt>
											<dd>{money(String(r.withholding))}</dd>
											<dt>Alokasi biaya</dt>
											<dd>{money(String(r.allocated))}</dd>
										</dl>
									)}
								</div>
								<div className="workflow">
									<p>
										<strong>{stageNote}</strong>
									</p>
									<StageTrack
										currentStage={currentStage}
										returned={r.state === "returned"}
									/>
								</div>
								<div className="pay-actions">
									<a className="pay-primary" href={action(r, user)[0]}>
										{action(r, user)[1]} <Icon name="arrow" />
									</a>
									{!hr && r.employees > 0 && (
										<a
											className="pay-allocation"
											href={runUrl(r) + "#alokasi-payroll"}
										>
											Lihat alokasi biaya
										</a>
									)}
								</div>
							</>
						) : (
							<>
								<h2>Belum ada periode payroll</h2>
								<p>
									{hr
										? "Tutup presensi unit untuk memulai perhitungan."
										: "Periode muncul setelah HRD membuat payroll untuk unit ini."}
								</p>
								<a
									className="pay-primary"
									href={hr ? "/workspace?view=hr" : "/workspace?view=finance"}
								>
									{hr ? "Periksa presensi" : "Buka kas dan bank"}{" "}
									<Icon name="arrow" />
								</a>
							</>
						)}
					</section>
					<section
						className="pay-panel pay-history"
						id="periode-payroll"
						tabIndex={-1}
					>
						<div className="panel-top">
							<h2>Periode payroll</h2>
							{!hr && (
								<label className="pay-filter">
									Tampilkan{" "}
									<select
										aria-label="Tampilkan periode"
										value={queue}
										onChange={(e) => {
											const value = e.target.value;
											const url = new URL(location.href);
											url.searchParams.set("view", "dashboard");
											if (value === "all") url.searchParams.delete("queue");
											else url.searchParams.set("queue", value);
											url.hash = "periode-payroll";
											location.assign(url);
										}}
									>
										<option value="all">Semua periode</option>
										<option value="verify">Siap diverifikasi</option>
										<option value="payment">Menunggu pembayaran</option>
									</select>
								</label>
							)}
						</div>
						{queueRows.length && !hr ? (
							<div className="finance-register">
								<div className="finance-head" aria-hidden="true">
									<span>Periode</span>
									<span>Status</span>
									<span>Gaji bersih</span>
									<span>Sisa utang gaji</span>
									<span>Tindakan</span>
								</div>
								{queueRows.map((x) => (
									<a key={x.id} href={action(x, user)[0]}>
										<strong>{periodName(x)}</strong>
										<PayrollStatus period={x} />
										<span>
											<small>Gaji bersih</small>
											{money(String(x.net))}
										</span>
										<span>
											<small>Sisa utang gaji</small>
											{x.state === "posted"
												? money(String(x.outstanding))
												: "Belum diposting"}
										</span>
										<span>
											{action(x, user)[1]} <Icon name="chevron" />
										</span>
									</a>
								))}
							</div>
						) : queueRows.length ? (
							<ul className="worklist">
								{queueRows.map((x) => (
									<li key={x.id}>
										<a href={action(x, user)[0]}>
											<span>
												<strong>{periodName(x)}</strong>
												<small>{x.employees} slip</small>
											</span>
											<PayrollStatus period={x} />
											<strong>{money(String(x.net))}</strong>
											<Icon name="chevron" />
										</a>
									</li>
								))}
							</ul>
						) : (
							<p className="quiet">
								{queue === "payment"
									? "Tidak ada gaji yang menunggu pembayaran."
									: queue === "verify"
										? "Tidak ada draf yang siap diverifikasi."
										: "Belum ada periode payroll."}
							</p>
						)}
					</section>
				</div>
				<div className="pay-column">
					{!hr && (
						<section className="pay-panel pay-queue">
							<div className="panel-top">
								<h2>Antrean payroll</h2>
								<span>Semua periode</span>
							</div>
							<a href={urlForQueue("verify")}>
								Siap diverifikasi <strong>{verify.length}</strong>
								<Icon name="chevron" />
							</a>
							<div>
								Menunggu persetujuan{" "}
								<strong>
									{runs.filter((x) => x.state === "verified").length}
								</strong>
							</div>
							<a href={urlForQueue("payment")}>
								Menunggu pembayaran <strong>{payments.length}</strong>
								<Icon name="chevron" />
							</a>
						</section>
					)}
					<PayInbox rows={taskRows} hr={hr} />
					{r && Number(r.gross) > 0 && (
						<section className="pay-panel pay-composition">
							<div className="panel-top">
								<h2>Komposisi payroll aktif</h2>
								<span>{periodName(r)}</span>
							</div>
							<DonutChart
								subtitle="Proporsi gaji bersih, potongan, dan sisa utang gaji terhadap bruto"
								centerLabel="Total bruto"
								centerValue={money(String(r.gross)).replace(/,00$/, "")}
								segments={
									r.state === "posted"
										? [
												{
													label: "Gaji dibayar",
													value: money(
														String(Math.max(0, Number(r.net) - Number(r.outstanding))),
													).replace(/,00$/, ""),
													size: Math.max(0, Number(r.net) - Number(r.outstanding)),
													color: "#176b4a",
												},
												{
													label: "Sisa utang gaji",
													value: money(String(r.outstanding)).replace(/,00$/, ""),
													size: Math.max(0, Number(r.outstanding)),
													color: "#c78524",
												},
												{
													label: "Potongan",
													value: money(String(r.withholding)).replace(/,00$/, ""),
													size: Math.max(0, Number(r.withholding)),
													color: "#3b6ea5",
												},
											]
										: [
												{
													label: "Gaji bersih",
													value: money(String(r.net)).replace(/,00$/, ""),
													size: Math.max(0, Number(r.net)),
													color: "#176b4a",
												},
												{
													label: "Potongan",
													value: money(String(r.withholding)).replace(/,00$/, ""),
													size: Math.max(0, Number(r.withholding)),
													color: "#3b6ea5",
												},
											]
								}
							/>
						</section>
					)}
					{hr ? (
						<Attendance days={days} />
					) : (
						runs.length > 0 && (
							<section className="pay-panel pay-trend">
								<div className="panel-top">
									<h2>Gaji bersih per periode</h2>
									<span>{Math.min(5, runs.length)} periode</span>
								</div>
								<TrendBarChart
									subtitle="Perbandingan total gaji bersih (take-home pay) antar periode"
									items={runs
										.slice(0, 5)
										.reverse()
										.map((x) => {
											const netNum = Math.max(0, Number(x.net));
											const shortVal =
												netNum >= 1_000_000
													? `Rp${(netNum / 1_000_000).toFixed(1).replace(".", ",")} jt`
													: money(String(x.net)).replace(/,00$/, "");
											return {
												label: `${x.month_key} ${x.kind === "thr" ? "THR" : "Reg"}`,
												value: money(String(x.net)).replace(/,00$/, ""),
												size: netNum,
												note: shortVal,
												color: x.id === r?.id ? "#176b4a" : "#6c8578",
											};
										})}
								/>
							</section>
						)
					)}
				</div>
			</div>
		</div>
	);
}
