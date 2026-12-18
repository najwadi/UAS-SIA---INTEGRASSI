import { RoleSteps } from "./RoleSteps";
import {NoteSelect,documentNumber} from "./AssistedFields";
import {ErrorHelp} from "./ErrorHelp";
import { ReferenceProvider, Reference } from "./References";
import { Loading } from "./Loading";
import { UnitOverview } from "./UnitOverview";
import { pageFor } from "./role-pages";
import { focusSection, journalLink } from "./destinations";
import { TransactionTable } from "./TransactionTable";
import { ListScope, clearListState } from "./list-state";
import {
	useEffect,
	useState,
	useId,
	cloneElement,
	type FormEvent,
	type ReactElement,
} from "react";
import {
	api,
	ApiError,
	formValues,
	labels,
	linkDoc,
	money,
	decimal,
	type CellRow,
	type Detail,
	type DocumentRow,
	type Master,
	type User,
} from "./workspace-api";
import "./workspace.css";
import "./portal.css";
import "./transactions.css";
import { Login } from "./Login";
import { Sidebar, SessionBar } from "./PortalShell";
import { Support } from "../features/hr/Support";
import { Profile } from "../features/profile/Profile";
import { PayrollDashboard } from "../features/m3/PayrollDashboard";
import { Reports } from "../features/reporting/Reports";
import { workflows, canRead } from "../../../../shared/hr-workflows";
import { Sales } from "../features/sales/Sales";
import { Production } from "../features/production/Production";
import { M3Operations } from "../features/m3/Operations";
import { PurchaseWorkspace } from "../features/purchase/PurchaseWorkspace";
import "./enterprise.css";
import "./overview.css";
type Run = (task: () => Promise<void>, success?: string) => void;
function Reason({label,context}:{label:string;context:string}){
 const id=useId();
 return <div className="purchase-field"><label htmlFor={id}>{label}</label><NoteSelect id={id} name="reason" context={context}/></div>
}
function Field({
	label,
	children,
	emptyHelp,
}: {
	label: string;
	emptyHelp?: string;
	children: ReactElement<{ id?: string; "aria-describedby"?: string }>;
}) {
	const id = useId();
	return (
		<label htmlFor={id}>
			{label}
			{cloneElement(children, {
				id,
				...(emptyHelp ? { "aria-describedby": id + "-help" } : {}),
			})}
			{emptyHelp && (
				<span className="choice-help" id={id + "-help"}>
					{emptyHelp}
				</span>
			)}
		</label>
	);
}
function Grid({
	title,
	rows,
	columns,
}: {
	title: string;
	rows: CellRow[];
	columns: [string, string][];
}) {
	return (
		<TransactionTable
			title={title}
			rows={rows}
			columns={columns}
			display={(r, key) => {
				if (key === "document_id")
					return String(r.document_number ?? `SA-${r[key]}`);
				if (key === "created_at" && r[key])
					return new Intl.DateTimeFormat("id-ID", {
						timeZone: "Asia/Jakarta",
						dateStyle: "medium",
						timeStyle: "medium",
					}).format(new Date(String(r[key])));
				if (key === "action") return String(labels[String(r[key])] ?? r[key]);
				return String(r[key] ?? "—");
			}}
			cell={(r, key, value) =>
				key === "document_id" ? <a href={journalLink(r)}>{value}</a> : undefined
			}
		/>
	);
}
const tabs: Record<string, string> = {
	hr: "SDM",
	payroll: "Payroll",
	finance: "Finance",
	production: "Produksi",
	sales: "Penjualan",
	support: "SDM dan K3",
	reports: "Laporan dan ekspor",
	profile: "Profil dan tugas",
	purchase: "Pengadaan",
	documents: "Dokumen",
	masters: "Master data",
	stock: "Stok",
	ledger: "Buku besar",
	periods: "Periode",
};
function DocForm({
	masters,
	detail,
	run,
}: {
	masters: Master[];
	detail?: Detail;
	run: Run;
}) {
	const [initialLot]=useState(()=>documentNumber("SALDO"));
const available = (kind: string, code?: string) =>
		masters.filter(
			(m) => m.active && m.kind === kind && (!code || m.code === code),
		);
	const blocked =
		!available("item").length ||
		!available("location").length ||
		!available("account", "1101").length ||
		!available("account", "3101").length;
	const select = (
		kind: string,
		key: "itemId" | "locationId" | "debitId" | "creditId",
		label: string,
		code?: string,
	) => {
		const choices = available(kind, code);
		return (
			<Field
				label={label}
				emptyHelp={
					choices.length
						? undefined
						: "Minta Admin mengaktifkan " +
							(code ? "akun " + code : label.toLowerCase()) +
							" di Master data."
				}
			>
				<select
					name={key}
					defaultValue={detail?.[key]}
					required
					disabled={!choices.length}
					data-empty={!choices.length || undefined}
				>
					{!choices.length && <option value="">Belum ada pilihan</option>}
					{choices.map((x) => (
						<option key={x.id} value={x.id}>
							{x.code} · {x.name}
							{x.uom ? ` (${x.uom})` : ""}
						</option>
					))}
				</select>
			</Field>
		);
	};
	function save(e: FormEvent<HTMLFormElement>) {
		e.preventDefault();
		if (blocked) return;
		const values = formValues(e.currentTarget);
		run(async () => {
			const result = await api<{ id: number }>(
				detail ? `documents/${detail.id}` : "documents",
				detail ? "PATCH" : "POST",
				values,
				detail?.version,
			);
			window.location.assign(linkDoc(detail?.id ?? result.id));
		});
	}
	return (
		<form onSubmit={save}>
			<div className="fields">
				{select("item", "itemId", "Barang")}
				{select("location", "locationId", "Lokasi stok")}
				<Field label="Nomor lot" emptyHelp="Sudah dibuat. Jika stok memiliki kode lot fisik, gunakan kode pada kemasan.">
					<input
						name="lot"
						maxLength={60}
						defaultValue={detail?.lot??initialLot}
						required
					/>
				</Field>
				<Field label="Tanggal saldo">
					<input name="date" type="date" defaultValue={detail?.date??new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Jakarta"})} required />
				</Field>
				<Field label="Kuantitas (satuan barang)">
					<input
						type="number"
						step=".001"
						min=".001"
						name="qty"
						defaultValue={detail?.qty}
						required
					/>
				</Field>
				<Field label="Nilai persediaan (Rp)">
					<input
						type="number"
						step=".01"
						min=".01"
						name="amount"
						defaultValue={detail?.amount}
						required
					/>
				</Field>
				{select("account", "debitId", "Akun debit", "1101")}
				{select("account", "creditId", "Akun kredit", "3101")}
			</div>
			<button type="submit" disabled={blocked}>
				Simpan draf
			</button>
		</form>
	);
}
import {JobRates} from "./JobRates";
import {ItemRates} from "./ItemRates";
function MasterForm({ masters, run }: { masters: Master[]; run: Run }) {
	const needsUnit = !masters.some((m) => m.kind === "uom" && m.active);
	const [kind, setKind] = useState("item"),
		[edit, setEdit] = useState<Master>();
	return (
		<>
			<h2>{edit ? "Ubah master" : "Tambah master"}</h2>
			<form
				key={edit?.id ?? "new"}
				onSubmit={(e) => {
					e.preventDefault();
					const form = e.currentTarget,
						v = formValues(form);
					run(async () => {
						if (edit)
							await api(
								`masters/${edit.id}`,
								"PATCH",
								{ name: v.name, active: v.active === "1" },
								edit.version,
							);
						else await api("masters", "POST", v);
						form.reset();
						setKind("item");
						setEdit(undefined);
					}, "Master tersimpan.");
				}}
			>
				<div className="fields">
					{!edit && (
						<>
							<Field label="Jenis">
								<select
									name="kind"
									value={kind}
									onChange={(e) => setKind(e.target.value)}
								>
									{[
										"item",
										"uom",
										"location",
										"account",
										"cost_center",
										"party",
									].map((x) => (
										<option key={x} value={x}>
											{labels[x]}
										</option>
									))}
								</select>
							</Field>
							<Field label="Kode">
								<input name="code" maxLength={32} required />
							</Field>
							{kind === "item" && (
								<Field
									label="Satuan"
									emptyHelp={
										needsUnit
											? "Pilih jenis Satuan dan simpan satuan aktif sebelum membuat barang."
											: undefined
									}
								>
									<select
										name="uom"
										required
										disabled={needsUnit}
										data-empty={needsUnit || undefined}
									>
										{needsUnit && <option value="">Belum ada pilihan</option>}
										{masters
											.filter((m) => m.kind === "uom" && m.active)
											.map((m) => (
												<option key={m.id}>{m.code}</option>
											))}
									</select>
								</Field>
							)}
						</>
					)}
					<Field label="Nama">
						<input
							name="name"
							defaultValue={edit?.name}
							maxLength={120}
							required
						/>
					</Field>
					{edit && (
						<Field label="Status">
							<select name="active" defaultValue={edit.active}>
								<option value="1">Aktif</option>
								<option value="0">Nonaktif</option>
							</select>
						</Field>
					)}
				</div>
				<button type="submit" disabled={!edit && kind === "item" && needsUnit}>
					Simpan master
				</button>
				{edit && (
					<button type="button" onClick={() => setEdit(undefined)}>
						Batal ubah
					</button>
				)}
			</form>
			<h2>Pilih master untuk diubah</h2>
			<div className="master-buttons">
				{masters.map((m) => (
					<button type="button" key={m.id} onClick={() => setEdit(m)}>
						{m.code} · {m.name}
					</button>
				))}
			</div>
		</>
	);
}
type Model = {
	masters: Master[];
	docs: DocumentRow[];
	detail?: Detail;
	rows: CellRow[];
	extra: CellRow[];
};
function allowedTabs(user: User) {
	const has = (p: string) => user.permissions.includes(p);
	return Object.fromEntries(
		Object.entries(tabs)
			.filter(
				([key]) =>
					has("read") || ["support", "reports", "profile"].includes(key),
			)
			.filter(([k]) =>
				k === "support"
					? Object.values(workflows).some((f) => canRead(f, user.permissions))
					: k === "sales"
						? has("sales.read")
						: k === "hr"
							? has("hr.read")
							: k === "payroll"
								? has("payroll.read") || has("payroll.batch")
								: k === "finance"
									? has("finance.read")
									: true,
			),
	);
}
async function loadModel(
	tab: string,
	doc: string | null,
	user: User,
): Promise<Model> {
	const model: Model = { masters: [], docs: [], rows: [], extra: [] };
	if (tab === "dashboard" && !doc) {
		if (user.permissions.includes("write"))
			model.masters = await api("masters");
		return model;
	}
	if (!doc && !allowedTabs(user)[tab]) return model;
	if (
		!doc &&
		["support", "reports", "profile"].includes(tab) &&
		(tab !== "support" || !user.permissions.includes("read"))
	)
		return model;
	if (doc) {
		[model.detail, model.masters, model.rows] = await Promise.all([
			api<Detail>(`documents/${encodeURIComponent(doc)}`),
			api<Master[]>("masters"),
			api<CellRow[]>(`documents/${encodeURIComponent(doc)}/history`),
		]);
	} else if (tab === "documents") {
		[model.docs, model.masters] = await Promise.all([
			api<DocumentRow[]>("documents"),
			api<Master[]>("masters"),
		]);
	} else if (
		[
			"purchase",
			"hr",
			"payroll",
			"finance",
			"production",
			"sales",
			"support",
			"reports",
			"profile",
		].includes(tab)
	) {
		model.masters = await api("masters");
	} else if (tab === "masters") model.masters = await api("masters");
	else if (tab === "periods") model.rows = await api("accounting/periods");
	else if (tab === "stock")
		[model.rows, model.extra] = await Promise.all([
			api<CellRow[]>("inventory/balances"),
			api<CellRow[]>("inventory/movements"),
		]);
	else if (tab === "ledger")
		[model.rows, model.extra] = await Promise.all([
			api<CellRow[]>("accounting/journals"),
			api<CellRow[]>("accounting/trial-balance"),
		]);
	return model;
}
export function Workspace() {
	const params = new URLSearchParams(location.search),
		doc = params.get("doc");
	const [user, setUser] = useState<User | null>(),
		[model, setModel] = useState<Model>(),
		[busy, setBusy] = useState(false),
		[error, setError] = useState(""),
		[notice, setNotice] = useState(""),
		[revision, setRevision] = useState(0);
	const payrollHome = user?.role === "hrd" || user?.role === "finance";
	const tab = doc ? "documents" : (params.get("view") ?? "dashboard");
	useEffect(() => {
		let live = true;
		api<User>("auth/me")
			.then((r) => {
				if (live) setUser(r);
			})
			.catch((e) => {
				if (live) {
					setUser(null);
					if (e.status !== 401) setError(e.message);
				}
			});
		return () => {
			live = false;
		};
	}, []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: revision reloads server data after a successful mutation.
	useEffect(() => {
		if (!user) return;
		let live = true;
		setModel(undefined);
		loadModel(tab, doc, user)
			.then((r) => {
				if (live) setModel(r);
			})
			.catch((e) => {
				if (live) {
					setError(e.message);
					if (e.status === 401) setUser(null);
				}
			});
		return () => {
			live = false;
		};
	}, [user, tab, doc, revision]);
	const run: Run = async (task, success) => {
		if (busy) return;
		setBusy(true);
		setError("");
		setNotice("");
		try {
			await task();
			setRevision((n) => n + 1);
			if (success) setNotice(success);
		} catch (e) {
			setError(e instanceof Error ? e.message : "Permintaan gagal.");
			if (e instanceof ApiError && e.status === 401) setUser(null);
		} finally {
			setBusy(false);
		}
	};
	const has = (p: string) => user?.permissions.includes(p);
	const d = model?.detail;
	const name = (id: number) => {
		const m = model?.masters.find((m) => m.id === id);
		return m ? `${m.code} · ${m.name}` : "—";
	};
	const action = (key: string, label: string, reason = false) => (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				if (!d) return;
				const data = formValues(e.currentTarget);
				run(async () => {
					await api(
						`documents/${d.id}/${key}`,
						"POST",
						data,
						d.version,
						key === "post" ? ["opening", d.id, d.version].join("-") : undefined,
					);
				}, `${label} berhasil.`);
			}}
		>
			{reason && (
				<Reason label="Alasan" context={label}/>
			)}
			<button className={key === "cancel" ? "danger" : undefined} type="submit">
				{label}
			</button>
		</form>
	);
	const active = doc ? "documents" : tab;
	const lot = tab === "stock" ? params.get("lot") : null;
	const category = tab === "masters" ? params.get("category") : null;
	const account = tab === "ledger" ? params.get("account") : null;
	const filterLabel = lot
		? "Lot " + lot
		: account
			? "Akun " + account
			: category
				? "Jenis master · " +
					(Object.hasOwn(labels, category) ? labels[category] : category)
				: "";
	const items = user ? allowedTabs(user) : {};
	const blockedView = Boolean(user && !doc && tab !== "dashboard" && !items[tab]);
	const title = blockedView
		? "Akses terbatas"
		: doc
			? (d?.number ?? "Detail dokumen")
			: tab === "dashboard"
				? "Dashboard " + pageFor(user?.role ?? "").name
				: (tabs[tab] ?? "Akses terbatas");
	return (
		<ReferenceProvider>
			<div className={user ? "portal-frame" : "auth-frame"}>
				<a className="skip" href="#content">
					Lewati ke konten
				</a>
				{user && (
					<>
						<Sidebar
							items={items}
							active={active}
							role={user.role}
							permissions={user.permissions}
						/>
						<SessionBar
							user={user}
							active={title}
							disabled={busy}
							onChange={(value) => {
								const [role, unit] = value.split(":");
								run(async () => {
									await api("auth/active-role", "POST", { role, unit });
									window.location.assign("/workspace");
								});
							}}
							onExit={() =>
								run(async () => {
									await api("auth/logout", "POST");
									clearListState();

									setUser(null);
									setModel(undefined);
								})
							}
						/>
					</>
				)}
				<main id="content" className={user ? "workspace" : "auth-workspace"}>
					<div role="alert">
						{user !== null && error && <p className="error"><ErrorHelp message={error} /></p>}
					</div>
					<output aria-live="polite">{notice}</output>
					{user === undefined ? (
						<Loading label="Memeriksa sesi" />
					) : user === null ? (
						<Login
							busy={busy}
							error={error}
							clearError={() => setError("")}
							onSubmit={(credentials) =>
								run(async () => {
									await api("auth/login", "POST", credentials);
									const current = await api<User>("auth/me");
									clearListState();
									if ("demoRole" in credentials)
										history.replaceState(null, "", "/workspace");
									setUser(current);
								})
							}
						/>
					) : (
						<>
							<div className="page-title">
								{params.get("from") === "reports" && (
									<a href="/workspace?view=reports">Kembali ke laporan</a>
								)}
								<h1>{title}</h1>
								{tab === "dashboard" && <div id="period-control" />}
							</div>
							{tab === "dashboard" && <RoleSteps key={user.role} role={user.role} />}
							{!model ? (
								error ? (
									<button
										type="button"
										onClick={() => {
											setError("");
											setRevision((r) => r + 1);
										}}
									>
										Coba lagi
									</button>
								) : (
									<Loading dashboard={tab === "dashboard"} />
								)
							) : (
								<ListScope.Provider
									value={JSON.stringify([
										user.id,
										user.role,
										user.unit,
										tab,
										doc,
										params.get("event"),
										params.get("purchaseId"),
										params.get("runId"),
										params.get("report"),
										lot,
										category,
										account,
									])}
								>
									<fieldset disabled={busy} className="content">
										{filterLabel && (
											<div className="dashboard-scope">
												<strong>
													<Reference value={filterLabel} />
												</strong>
												<a href={"/workspace?view=" + tab}>Hapus filter</a>
											</div>
										)}
										{blockedView ? (
											<section>
												<h2>Menu tidak tersedia</h2>
												<p>
													Peran aktif Anda tidak memiliki akses ke halaman ini atau
													alamat menu tidak dikenali.
												</p>
												<a href="/workspace">Kembali ke Dashboard</a>
											</section>
										) : tab === "dashboard" && !d ? (
											payrollHome ? (
												<PayrollDashboard
													key={[user.id, user.role, user.unit].join(":")}
													user={user}
												/>
											) : (
												<>
													{user.role === "mandor" ? (
														<Support
															key={user.role + user.unit}
															user={user}
															masters={model.masters}
															dashboard
														/>
													) : (
														<UnitOverview
															key={user.role + user.unit + revision}
															user={user}
														/>
													)}
													{has("write") && (
														<section className="opening-create">
															<details>
																<summary>Buat saldo awal</summary>
																<DocForm masters={model.masters} run={run} />
															</details>
														</section>
													)}
												</>
											)
										) : tab === "support" && !d ? (
											<Support
												key={user.role + user.unit}
												user={user}
												masters={model.masters}
											/>
										) : tab === "reports" && !d ? (
											<Reports key={user.role + user.unit} />
										) : tab === "profile" && !d ? (
											<Profile key={user.role + user.unit} />
										) : ["hr", "payroll", "finance"].includes(tab) && !d ? (
											<M3Operations
												tab={tab}
												user={user}
												masters={model.masters}
											/>
										) : tab === "sales" && !d ? (
											<Sales
												key={user.role + user.unit}
												user={user}
												masters={model.masters}
											/>
										) : tab === "production" && !d ? (
											<Production
												key={user.role + user.unit}
												user={user}
												masters={model.masters}
											/>
										) : tab === "purchase" && !d ? (
											<PurchaseWorkspace user={user} masters={model.masters} />
										) : d ? (
											<>
												<section>
													<h2>Saldo awal persediaan</h2>
													<dl>
														{[
															["Status", labels[d.state]],
															["Tanggal", d.date],
															["Barang", name(d.itemId)],
															["Lokasi", name(d.locationId)],
															["Lot", d.lot],
															["Kuantitas", decimal(d.qty)],
															["Nilai", money(d.amount)],
															["Debit", name(d.debitId)],
															["Kredit", name(d.creditId)],
															["Versi", d.version],
														].map(([k, v]) => (
															<div key={k}>
																<dt>{k}</dt>
																<dd>{v}</dd>
															</div>
														))}
													</dl>
													{d.state === "draft" &&
														has("write") &&
														d.created_by === user.id && (
															<>
																<details>
																	<summary>Ubah draf</summary>
																	<DocForm
																		masters={model.masters}
																		detail={d}
																		run={run}
																	/>
																</details>
																{action("submit", "Ajukan persetujuan")}
																<details>
																	<summary>Batalkan draf</summary>
																	{action("cancel", "Batalkan dokumen", true)}
																</details>
															</>
														)}
													{d.state === "submitted" &&
														has("approve") &&
														d.created_by !== user.id && (
															<>
																{action("approve", "Setujui dokumen")}
																<details>
																	<summary>Kembalikan untuk revisi</summary>
																	{action("return", "Kembalikan dokumen", true)}
																</details>
															</>
														)}
													{d.state === "approved" && has("post") && (
														<details>
															<summary>Posting saldo awal</summary>
															<p>
																Posting menambah stok lot ini dan membukukan
																nilai persediaan ke jurnal.
															</p>
															{action("post", "Konfirmasi posting")}
														</details>
													)}
												</section>
												<section>
													<h2>Riwayat dokumen</h2>
													<Grid
														title="Riwayat dokumen"
														rows={model.rows}
														columns={[
															["action", "Tindakan"],
															["actor", "Oleh"],
															["details", "Keterangan"],
															["actor_role", "Peran"],
															["document_version", "Versi"],
															["created_at", "Waktu (WIB)"],
														]}
													/>
												</section>
											</>
										) : tab === "documents" ? (
											<>
												{has("write") && (
													<section>
														<details>
															<summary>Buat saldo awal</summary>
															<DocForm masters={model.masters} run={run} />
														</details>
													</section>
												)}
												{tab === "documents" && (
													<section>
														<h2>Saldo awal persediaan</h2>
														{model.docs.length ? (
															<div className="scroll">
																<table>
																	<thead>
																		<tr>
																			{[
																				"Dokumen",
																				"Tanggal",
																				"Lot",
																				"Status",
																				"Nilai",
																			].map((s) => (
																				<th key={s}>{s}</th>
																			))}
																		</tr>
																	</thead>
																	<tbody>
																		{model.docs.map((d) => (
																			<tr key={d.id}>
																				<td>
																					<a href={linkDoc(d.id)}>{d.number}</a>
																				</td>
																				<td>{d.date}</td>
																				<td>
																					<Reference value={d.lot} />
																				</td>
																				<td>
																					<span
																						className="state-pill"
																						data-state={d.state}
																					>
																						{labels[d.state]}
																					</span>
																				</td>
																				<td>{money(d.amount)}</td>
																			</tr>
																		))}
																	</tbody>
																</table>
															</div>
														) : (
															<p>Belum ada dokumen di unit {user.unit}.</p>
														)}
													</section>
												)}
											</>
										) : tab === "masters" ? (
<>
{has("master")&&!category&&<JobRates key={user.unit} run={run}/> }
{has("master")&&(!category||category==="item")&&<ItemRates masters={model.masters} run={run}/> }
												<section>
													<h2>Daftar master</h2>
													<Grid
														title="Daftar master"
														rows={model.masters
															.filter((m) => !category || m.kind === category)
															.map((m) => ({
																...m,
																kind: labels[m.kind],
																active: m.active ? "Aktif" : "Nonaktif",
															}))}
														columns={[
															["kind", "Jenis"],
															["code", "Kode"],
															["name", "Nama"],
															["uom", "Satuan"],
															["active", "Status"],
														]}
													/>
												</section>
												{has("master") && (
													<section>
														<MasterForm masters={model.masters} run={run} />
													</section>
												)}
											</>
										) : tab === "stock" ? (
											<>
												<section>
													<h2>Saldo per lot</h2>
													<Grid
														title="Saldo per lot"
														rows={
															lot
																? model.rows.filter((r) => r.lot === lot)
																: model.rows
														}
														columns={[
															["item", "Barang"],
															["location", "Lokasi"],
															["lot", "Lot"],
															["qty", "Kuantitas"],
															["amount", "Nilai (Rp)"],
														]}
													/>
												</section>
												<section>
													<h2>Mutasi stok</h2>
													<Grid
														title="Mutasi stok"
														rows={
															lot
																? model.extra.filter((r) => r.lot === lot)
																: model.extra
														}
														columns={[
															["document_id", "Dokumen sumber"],
															["lot", "Lot"],
															["qty", "Kuantitas"],
															["amount", "Nilai (Rp)"],
														]}
													/>
												</section>
											</>
										) : tab === "periods" ? (
											<section>
												<h2>Periode seluruh unit</h2>
												<Grid
													title="Periode seluruh unit"
													rows={model.rows.map((r) => ({
														...r,
														closed: r.closed ? "Ditutup" : "Terbuka",
													}))}
													columns={[
														["month_key", "Bulan"],
														["closed", "Status"],
													]}
												/>
												{has("period") && (
													<form
														onSubmit={(e) => {
															e.preventDefault();
															const v = formValues(e.currentTarget);
															if (
																v.command !== "open" &&
																!window.confirm(
																	(v.command === "close"
																		? "Tutup"
																		: "Buka kembali") +
																		" periode " +
																		v.month +
																		" untuk seluruh unit?",
																)
															)
																return;

															run(async () => {
																await api(
																	`accounting/periods/${v.month}/${v.command}`,
																	"POST",
																	{ reason: v.reason },
																);
															}, "Periode diperbarui.");
														}}
													>
														<div className="fields">
															<Field label="Bulan">
																<input type="month" name="month" required />
															</Field>
															<Field label="Tindakan periode">
																<select name="command">
																	<option value="open">Tambah periode</option>
																	<option value="close">Tutup periode</option>
																	<option value="reopen">Buka kembali</option>
																</select>
															</Field>
															<Reason label="Alasan perubahan" context="Perubahan periode"/>
														</div>
														<button type="submit">
															Simpan perubahan periode
														</button>
													</form>
												)}
											</section>
										) : (
											<>
												<section>
													<h2>Neraca saldo kumulatif</h2>
													<Grid
														title="Neraca saldo kumulatif"
														rows={
															account
																? model.extra.filter((r) => r.code === account)
																: model.extra
														}
														columns={[
															["code", "Akun"],
															["name", "Nama"],
															["debit", "Debit (Rp)"],
															["credit", "Kredit (Rp)"],
															["balance", "Saldo debit − kredit (Rp)"],
														]}
													/>
												</section>
												<section id="jurnal" ref={focusSection} tabIndex={-1}>
													<h2>Jurnal per dokumen</h2>
													<Grid
														title="Jurnal per dokumen"
														rows={
															account
																? model.rows.filter(
																		(r) => r.account === account,
																	)
																: model.rows
														}
														columns={[
															["document_id", "Dokumen sumber"],
															["account", "Akun"],
															["name", "Nama"],
															["debit", "Debit (Rp)"],
															["credit", "Kredit (Rp)"],
														]}
													/>
												</section>
											</>
										)}
									</fieldset>
								</ListScope.Provider>
							)}
						</>
					)}
				</main>
			</div>
		</ReferenceProvider>
	);
}
