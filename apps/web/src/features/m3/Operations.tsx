import {payrollFields,payrollWarning} from "./payroll-assistance";
import { units, parseUnits } from "../../app/fixed";
import { AmountHint, Automatic, NoteSelect, documentNumber } from "../../app/AssistedFields";
import { ReviewFields } from "../../app/RecordTools";
import { ErrorHelp } from "../../app/ErrorHelp";
import { Choice } from "../../app/Choice";
import { focusSection } from "../../app/destinations";
import { Loading } from "../../app/Loading";
import { money } from "../../app/workspace-api";
import { TransactionTable } from "../../app/TransactionTable";
import { RupiahInput,amountValue } from "../../app/RupiahInput";
import { NetWeight } from "../../app/NetWeight";
import { useEffect, useId, useState, type FormEvent } from "react";
import {
	api,
	type CellRow,
	type Master,
	type User,
} from "../../app/workspace-api";
type Row = CellRow;
type Report = Record<string, Row[]>;
type Option = [string, string];
type Field = {
	name: string;
	label: string;
	type?: string;
	options?: Option[];
	emptyHelp?: string;
	optional?: boolean;
	initial?: string;
	example?: string;
 auto?:string; derived?:boolean; display?:string; help?:string; depends?:string; choices?:string[]; min?:number; step?:string;
};
type Save = (
	path: string,
	payload: Record<string, unknown>,
	version?: number,
	key?: string,
) => Promise<boolean>;
const today = () =>
	new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });
const status: Record<string, string> = {
	regular: "Reguler",
	thr: "THR",
	draft: "Draf",
	submitted: "Diajukan",
	rejected: "Ditolak",
	approved: "Disetujui",
	returned: "Dikembalikan",
	verified: "Terverifikasi",
	posted: "Terposting",
	pending: "Menunggu hasil",
	unknown: "Belum pasti",
	failed: "Gagal",
	succeeded: "Berhasil",
	partial: "Berhasil sebagian",
	present: "Hadir",
	paid_leave: "Cuti berbayar",
	unpaid_leave: "Cuti tanpa upah",
	opening: "Saldo awal",
	out: "Keluar",
	AP: "Utang pemasok",
	SALARY: "Utang gaji",
	DEDUCTION: "Utang potongan",
	batch: "Batch",
	overhead: "Overhead",
	admin: "Administrasi",
};
const field = (name: string, label: string, type?: string): Field => ({
	name,
	label,
	type,
});
const choose = (
	name: string,
	label: string,
	options: Option[],
	emptyHelp?: string,
): Field => ({
	emptyHelp,
	name,
	label,
	options,
});
const text = (v: unknown) => String(v ?? "");
const options = (
	rows: Row[] | undefined,
	label: (r: Row) => string,
): Option[] => (rows ?? []).map((r) => [String(r.id), label(r)]);
const notes = (label = "Keterangan"): Field => field("note", label);
const onDate = (name: string, label: string): Field => ({
	...field(name, label, "date"),
	initial: today(),
});

const format = (v: unknown) => String(v ?? "—");
function Input({ config,context }: { config: Field; context:string }) {
	const id = useId();
	const [invalid, setInvalid] = useState("");
	const hintId = id + "-hint";
 const rupees=config.type==="number" && /\bRp\b/.test(config.label);
 const [amountHint,setAmountHint]=useState(config.initial??"");
 const describedBy=[config.optional?id+"-optional":"",config.help?id+"-guide":"",invalid?hintId:"",rupees&&Number(amountHint)>0?id+"-amount":""].filter(Boolean).join(" ")||undefined;
 const [number]=useState(()=>config.auto?documentNumber(config.auto):"");
 if(config.auto||config.derived)return <Automatic name={config.name} id={id} label={config.label} value={number||config.initial||""} help={config.help} display={config.display}/>;
	return (
		<div
			className="purchase-field"
			onInvalidCapture={(e) => {
				const el = e.target;
				if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) {
					setInvalid(
						el.validity.valueMissing
							? "Lengkapi " + config.label.toLocaleLowerCase("id-ID") + "."
							: el.validationMessage,
					);
				}
			}}
			onInput={() => setInvalid("")}
		>
			<div className="field-label">
				<label htmlFor={id}>{config.label}</label>
				{config.optional && <small id={id + "-optional"}>Opsional</small>}
			</div>
			{["actionNote","note","reason"].includes(config.name) ? <NoteSelect id={id} describedBy={describedBy} invalid={!!invalid} name={config.name} context={context+" "+config.label} initial={config.initial} choices={config.choices} optional={config.optional}/>:config.options ? (
				<Choice
					key={config.options.length ? "ready" : "empty"}
					options={config.options}
					emptyHelp={config.emptyHelp}
					id={id}
					aria-invalid={invalid ? true : undefined}
					aria-describedby={describedBy}
					name={config.name}
					required={!config.optional}
					defaultValue={config.initial ?? ""}
				/>
 ) : rupees?<RupiahInput id={id} aria-invalid={invalid?true:undefined} aria-describedby={describedBy} name={config.name} initial={config.initial} required={!config.optional} placeholder={config.example} onAmount={setAmountHint} min={config.min}/>:(
 <input
 id={id}
					aria-invalid={invalid ? true : undefined}
					aria-describedby={describedBy}
					name={config.name}
					required={!config.optional}
					type={config.type ?? "text"} onChange={rupees?e=>setAmountHint(e.currentTarget.value):undefined}
					autoComplete={
						config.type === "password"
							? config.name === "oldPassword"
								? "current-password"
								: "new-password"
							: undefined
					}
					defaultValue={config.initial}
					placeholder={config.example}
					inputMode={config.type === "number" ? "decimal" : undefined}
					min={config.min ?? (config.type === "number" ? 0 : undefined)} step={config.step??(config.type === "number" ? "any" : undefined)}
				/>
			)}
			{rupees&&<AmountHint id={id+"-amount"} value={amountHint}/>}{config.help&&<small id={id+"-guide"} className="field-help">{config.help}</small>}
{invalid && config.options?.length !== 0 && (
				<small className="field-error" id={hintId}>
					{invalid}
				</small>
			)}
		</div>
	);
}
type Derive=(values:Record<string,string>,fields:Field[],draft:Record<string,string>)=>Field[];
function Form({
 derive,summary,intro,
	validate,
	title,
	fields: source,
	save,
	submit = "Simpan",
	initialOpen = false,
	groups,
}: {
	title: string;
	fields: Field[];
 derive?:Derive;summary?:(values:Record<string,string>)=>import("react").ReactNode;intro?:string;
	validate?: (values: Record<string, string>) => string;
	save: (values: Record<string, string>) => Promise<boolean>;
	submit?: string;
	initialOpen?: boolean;
	groups?: Record<string, string>;
}) {
	const [resetId, resetInputs] = useState(0);
 const [saving,setSaving]=useState(false);
	const [draft, setDraft] = useState<Record<string, string>>({});
	const defaults=Object.fromEntries(source.map(f=>[f.name,f.initial??""]));
 const fields=derive?.({...defaults,...draft},source,draft)??source;
 const valuesNow=Object.fromEntries(fields.map(f=>[f.name,f.derived?f.initial??"":draft[f.name]??f.initial??""]));
 const warning=validate?.(valuesNow);
	// Mount large option lists on first open. Keep the form mounted to preserve edits.
	const [mounted, setMounted] = useState(
		() => initialOpen || !fields.some((f) => (f.options?.length ?? 0) > 50),
	);
	const missing = fields.filter((f) => !f.optional && f.options?.length === 0);
	const sections: { legend?: string; inputs: Field[] }[] = [];
	for (const item of fields) {
		const legend = groups?.[item.name];
		if (!sections.length || legend) sections.push({ legend, inputs: [] });
		sections[sections.length - 1].inputs.push(item);
	}
	async function onSubmit(e: FormEvent<HTMLFormElement>) {
		e.preventDefault();
		if (saving||missing.length || (groups?.employeeId && !draft.employeeId)) return;
		const form = e.currentTarget;
		const values = Object.fromEntries(new FormData(form).entries()) as Record<
			string,
			string
		>;
		if (validate?.(values) || warning) return;
		if (
			(/^(Tolak|Hapus|Batalkan|Akhiri|Nonaktifkan)/.test(title)||values.decision==="reject") &&
			!window.confirm(
				(values.decision==="reject"?"Simpan keputusan untuk menolak atau mengembalikan dokumen":title) +
					"? Periksa kembali dokumen yang dipilih. Tindakan ini akan dicatat.",
			)
		)
			return;
		setSaving(true);
 try { if (await save(values)) {
			form.reset();
			resetInputs((n) => n + 1);
			setDraft({});
 } } finally {setSaving(false)}
 }
 return (
		<details
			className="action-form"
			open={initialOpen}
			onToggle={(e) => {
				if (e.currentTarget.open) setMounted(true);
			}}
			data-danger={/^(Tolak|Hapus|Batalkan|Nonaktifkan|Akhiri)/.test(title)}
		>
			<summary>{title}</summary>
			{mounted && (
				<form
					onSubmit={onSubmit} aria-busy={saving}
					onChange={validate||derive?(e)=>{
 const t=e.target as HTMLInputElement;
 if(!t.name)return;
 const next={...draft,[t.name]:t.dataset.money?(amountValue(t.value)??"").replace(/\.$/,""):t.value};
 if(derive){
 let count:number;
 do {
count=Object.keys(next).length;
const updated=derive({...defaults,...next},source,next);
 for(const old of fields){
 const now=updated.find(x=>x.name===old.name);
 if(!now || old.depends!==now.depends || old.derived!==now.derived || (now.options && next[old.name] && !now.options.some(([key])=>key===next[old.name])))delete next[old.name];
 }
 }while(Object.keys(next).length<count);
 }
 setDraft(next);
 }:undefined}
				>
					{intro&&<p className="step-instruction">{intro}</p>}
{!intro&&fields.length > 2 && (
						<p className="form-note">
							{groups?.employeeId ? "Pilih karyawan, lalu periksa gaji dan alokasi biaya. " : ""}
							{fields.some((f) => f.optional)
								? "Kolom tanpa tanda Opsional wajib diisi."
								: groups?.employeeId ? "" :fields.some(f=>f.auto||f.derived)?"Cukup lengkapi kolom yang belum terisi. Periksa data otomatis sebelum menyimpan.":"Semua kolom wajib diisi."}
						</p>
					)}
					{sections.map(({ legend, inputs }) => (
						<fieldset key={inputs[0].name} className="form-part">
							{legend && <legend>{legend}</legend>}
							<div className="fields">
								{inputs.map((config) => (
									<Input key={[config.name,resetId,config.depends,config.auto,config.derived].join(":")} context={title} config={config} />

								))}
							{inputs.some(f=>f.name==="gross")&&<NetWeight/>}</div>
						</fieldset>
					))}
					
					{summary?.(valuesNow)}
{missing.length > 0 && (
						<p className="choice-summary">
							Belum bisa dilanjutkan. Periksa{" "}
							{missing.map((f) => f.label).join(", ")} di atas.
						</p>
					)}
					{warning && (
						<p className="field-error" role="alert">
							{warning}
						</p>
					)}
					<div className="assisted-actions">{!warning && !missing.length && fields.length >= 2 && (
						<ReviewFields />
					)}
					<button
						type="button"
						className="fold-form"
						onClick={(e) => {
							if (
								window.confirm("Batalkan perubahan dan kembalikan isian awal?")
							) {
								e.currentTarget.form?.reset();
								resetInputs((n) => n + 1);
								setDraft({});
							}
						}}
					>
						Pulihkan isian awal
					</button>
					<button type="submit" disabled={saving || !!warning || missing.length > 0 || (!!groups?.employeeId && !draft.employeeId)}>
						{saving?<span role="status" className="save-progress">Menyimpan…</span>:submit === "Simpan" && /^(Tolak|Batalkan|Nonaktifkan|Akhiri)/.test(title)
							? title
							: submit}
					</button>
					<button
						type="button"
						className="fold-form"
						onClick={(event) => {
							const parent = event.currentTarget.closest("details");
							if (parent) {
								parent.open = false;
								parent.querySelector("summary")?.focus();
							}
						}}
					>
						Tutup formulir
					</button></div>
				</form>
			)}
		</details>
	);
}
function Table({
	serverPage,
	anchor,
	title,
	rows,
	columns,
	links,
}: {
	anchor?: string;
	serverPage?: number;
	title: string;
	rows?: Row[];
	columns: [string, string][];
	links?: (r: Row) => [string, string][];
}) {
	return (
		<section
			className="table-panel"
			id={anchor}
			tabIndex={anchor ? -1 : undefined}
			ref={anchor ? focusSection : undefined}
		>
			<h2>{title}</h2>
			<TransactionTable
				serverPage={serverPage}
				title={title}
				rows={rows ?? []}
				columns={columns}
				links={links}
				display={(r, k) =>
					[
						"Status",
						"kind",
						"state",
						"status",
						"direction",
						"category",
						"source_kind",
						"type",
						"attendance",
						"period_kind",
					].includes(k)
						? (status[text(r[k])] ?? format(r[k]))
						: format(r[k])
				}
			/>
		</section>
	);
}
export { Form, type Derive, Table, field, choose, onDate, notes, type Field, type Option };
function Hr({
	data,
	masters,
	user,
	save,
}: {
	data: Report;
	masters: Master[];
	user: User;
	save: Save;
}) {
	const employee = choose(
		"employeeId",
		"Karyawan",
		options(data.employees.filter((r,i,rows)=>r.employment_status!=="Nonaktif"&&rows.findIndex(e=>e.id===r.id)===i), (r) => `${r.number} · ${r.name}`),
	);
	
	return (
		<>
			<section>
				<h2>Pencatatan SDM</h2>
				{user.permissions.includes("hr.write") && (
					<>
						<Form
							title="Tambah karyawan"
							fields={[
								{...field("number", "Nomor karyawan"),auto:"KRY"},
								field("name", "Nama lengkap"),
							]}
							save={(v) => save("hr/employees", v)}
						/>
						<p className="form-note">Sudah diterima melalui rekrutmen? Data karyawan sudah dibuat. <a href="/workspace?view=support&kind=contract">Catat penempatan melalui Kontrak kerja</a> agar HRD dapat menyetujui gaji dan masa kerja.</p>
						<Form
							title="Catat presensi, cuti dan lembur"
							fields={[
								employee,
								onDate("day", "Tanggal"),
								choose("status", "Status", [
									["present", "Hadir"],
									["paid_leave", "Cuti berbayar"],
									["unpaid_leave", "Cuti tanpa upah"],
								]),
								{ ...field("overtime", "Jam lembur", "number"), initial: "0" },
								notes(),
							]}
							save={(v) => save("hr/attendance", v)}
						/>
					</>
				)}
				{user.permissions.includes("hr.validate") && (
					<Form
						title="Validasi dan tutup presensi"
						fields={[
							choose(
								"cutoffId",
								"Periode",
								options(
									data.cutoffs?.filter((r) => !r.closed_at),
									(r) => String(r.month_key),
								),
							),
							notes("Catatan validasi kelengkapan"),
						]}
						save={(v) => save(`hr/cutoffs/${v.cutoffId}/close`, v)}
						submit="Tutup presensi"
					/>
				)}
			</section>
			<Table
				title="Karyawan dan penempatan"
				rows={data.employees}
				columns={[
					["number", "Nomor"],
					["name", "Nama"],
					["employment_status","Status karyawan"],["job_title", "Jabatan"],
					["starts", "Mulai"],
					["ends", "Selesai"],
					["monthly_salary", "Gaji bulanan (Rp)"],
				]}
			/>
			<Table
				title="Cut-off presensi"
				rows={data.cutoffs}
				columns={[
					["month_key", "Periode"],
					["closed_at", "Waktu tutup"],
				]}
			/>
			<Table
				title="Presensi terbaru"
				rows={data.attendance}
				columns={[
					["name", "Karyawan"],
					["day", "Tanggal"],
					["status", "Status"],
					["overtime", "Jam lembur"],
					["note", "Catatan"],
				]}
			/>
		</>
	);
}
function Payroll({
	data,
	expanded,
	masters,
	user,
	save,
}: {
	data: Report;
	expanded?: {
		run: Row;
		lines: Row[];
		allocations: Row[];
		corrections: Row[];components?:Row[];
		history: Row[];
	};
	masters: Master[];
	user: User;
	save: Save;
}) {
	const allowed = (p: string) => user.permissions.includes(`payroll.${p}`),
		r = expanded?.run;
	const centers = masters
		.filter((m) => m.kind === "cost_center" && m.active)
		.map((m) => [String(m.id), m.name] as Option);
	const runLink = (key: unknown) => `/workspace?view=payroll&runId=${key}`;
	const employee = choose(
		"employeeId",
		"Karyawan",
		options(data.employees, (e) => `${e.number} · ${e.name}`),
	);
	return (
		<>
			<section>
				<h2>
					{r
						? `Payroll ${r.month_key} · ${status[text(r.kind)]}`
						: "Operasi payroll"}
				</h2>
				{r ? (
					<>
						<div className="record-meta">
							<span className="state-pill" data-state={r.state}>
								{status[text(r.state)] ?? r.state}
							</span>
							<span>Versi {r.version}</span>
							<a href="/workspace?view=payroll">Kembali ke daftar payroll</a>
						</div>
						{expanded && r.state === "posted" && (
							<>
								{allowed("write") && (
									<Form
										title="Ajukan koreksi payroll" derive={(v,fields)=>{
 const basis=expanded.allocations.find(a=>a.line_id+"/"+a.sequence===v.allocation);
 const line=expanded.lines.find(l=>l.id===basis?.line_id);
 return fields.map(f=>["amount","withholding"].includes(f.name)?{...f,depends:v.allocation,initial:text(f.name==="amount"?basis?.effective_amount:line?.corrected_withholding),min:0,step:"0.01",help:"Nilai saat ini terisi dari slip. Ubah hanya nilai yang dikoreksi."}:f);
 }}
										submit="Ajukan koreksi"
										fields={[
											choose(
												"allocation",
												"Karyawan dan alokasi asal",
												expanded.allocations.map((a) => {
													const line = expanded.lines.find(
														(l) => l.id === a.line_id,
													);
													return [
														a.line_id + "/" + a.sequence,
														`${line?.name} · ${a.center} · ${status[text(a.category)]} · alokasi Rp${a.effective_amount} · potongan slip Rp${line?.corrected_withholding}`,
													] as Option;
												}),
											),
											field("amount", "Nilai akhir alokasi ini (Rp)", "number"),
											field(
												"withholding",
												"Total potongan slip setelah koreksi (Rp)",
												"number",
											),
											onDate("date", "Tanggal pembukuan koreksi"),
											{
												...field("reference", "Referensi koreksi"),auto:"KOR",
												example: "Contoh KOREKSI-01",
											},
											notes("Alasan koreksi"),
										]}
										save={({ allocation, ...values }) => {
											const [lineId, sequence] = allocation.split("/");
											return save(`payroll/runs/${r.id}/corrections`, {
												...values,
												lineId,
												sequence,
											});
										}}
									/>
								)}
								{expanded.corrections.map((c) => {
									const path = `payroll/corrections/${c.id}/`;
									const action =
										c.state === "submitted"
											? "verify"
											: c.state === "verified"
												? "approve"
												: c.state === "approved"
													? "post"
													: null;
									const labels = {
										verify: "Verifikasi",
										approve: "Setujui",
										post: "Posting",
									};
									return (
										<section key={text(c.id)} id={`koreksi-${c.id}`}>
											<h3>Koreksi {c.reference}</h3>
											<p>
												{expanded.lines.find((l) => l.id === c.line_id)?.name} ·
												Alokasi {c.sequence} · {c.day} · {status[text(c.state)]}
											</p>
											<p>{c.reason}</p>
											<p>
												Alokasi Rp{c.before_amount} → Rp{c.after_amount}.
												Potongan slip Rp{c.before_withholding} → Rp
												{c.after_withholding}.
											</p>
											{c.state === "posted" && (
												<p>
													Jurnal {c.journal_id} · Perubahan utang gaji Rp
													{c.salary_delta} · Perubahan piutang karyawan Rp
													{c.claim_delta}
												</p>
											)}
											{action &&
												allowed(action) &&
												(action === "post" || c.created_by !== user.id) &&
												(action !== "approve" || c.verified_by !== user.id) && (
													<button
														type="button"
														onClick={() => void save(path + action, {})}
													>
														{labels[action]} koreksi {c.reference}
													</button>
												)}
											{action &&
												allowed("approve") &&
												c.created_by !== user.id && (
													<Form
														title={`Tolak koreksi ${c.reference}`}
														fields={[notes("Alasan penolakan")]}
														save={(v) => save(path + "reject", v)}
													/>
												)}
										</section>
									);
								})}
							</>
						)}

						{allowed("write") &&
							r.created_by === user.id &&
							["draft", "returned"].includes(text(r.state)) && (
								<Form
									title="Hitung atau revisi komponen karyawan"
 derive={(_,fields,edits)=>payrollFields(fields,edits,expanded,r.kind==="regular",data.batches??[])}
 validate={payrollWarning}
									groups={{
										employeeId: "Komponen gaji",
										centerId: "Pembebanan biaya",
										batch: "Alokasi biaya (Rp)",
									}}
									fields={[
										employee,
										...(r.kind === "thr"
											? [field("thrAmount", "THR terverifikasi (Rp)", "number")]
											: []),
										{
											...field("allowance", "Tunjangan (Rp)", "number"),
											initial: "0",
										},
										{
											...field(
												"withholding",
												"Potongan terverifikasi (Rp)",
												"number",
											),
											initial: "0",
										},
										choose("centerId", "Pusat biaya", centers),
 {...choose("allocationMode","Pembebanan gaji", [["split","Bagi ke beberapa kategori"],["batch","Seluruhnya ke batch"],["overhead","Seluruhnya ke overhead"],["admin","Seluruhnya ke administrasi"]]),initial:"split"},
 {
											...choose(
												"batchId",
												"Batch tenaga kerja",
												options(
													data.batches?.filter(
														(b) => b.month_key === r.month_key,
													),
													(x) => String(x.reference),
												),
											),
											optional: true,
										},
										{
											...field("hours", "Jam untuk batch", "number"),
											initial: "0",
										},
										{
											...field("batch", "Alokasi batch (Rp)", "number"),
											initial: "0",
										},
										{
											...field("overhead", "Alokasi overhead (Rp)", "number"),
											initial: "0",
										},
										{
											...field("admin", "Alokasi administrasi (Rp)", "number"),
											initial: "0",
										},
										notes("Dasar komponen dan potongan"),
									]}
									save={(v) =>
										save(
											`payroll/runs/${r.id}/calculate`,
											{
												...v,
												allocations: ["batch", "overhead", "admin"]
													.filter((k) => Number(v[k]) > 0)
													.map((k) => ({
														category: k,
														amount: v[k],
														centerId: v.centerId,
														...(k === "batch"
															? { batchId: v.batchId, hours: v.hours }
															: {}),
													})),
											},
											Number(r.version),
										)
									}
									submit="Hitung dan simpan"
								/>
							)}
						{allowed("verify") && r.state === "draft" && r.created_by !== user.id && (
							<Form
								title="Verifikasi komponen dan alokasi"
								fields={[notes("Catatan verifikasi")]}
								save={(v) =>
									save(`payroll/runs/${r.id}/verify`, v, Number(r.version))
								}
							/>
						)}
						{allowed("approve") &&
							r.state === "verified" &&
							r.created_by !== user.id &&
							r.verified_by !== user.id && (
								<Form
									title="Setujui payroll"
									fields={[notes("Catatan persetujuan")]}
									save={(v) =>
										save(`payroll/runs/${r.id}/approve`, v, Number(r.version))
									}
								/>
							)}
						{allowed("approve") &&
							r.created_by !== user.id &&
							["draft", "verified", "approved"].includes(text(r.state)) && (
								<Form
									title="Kembalikan payroll"
									fields={[notes("Alasan revisi")]}
									save={(v) =>
										save(`payroll/runs/${r.id}/return`, v, Number(r.version))
									}
								/>
							)}
						{allowed("post") && r.state === "approved" && (
							<details className="action-form">
								<summary>Posting payroll</summary>
								<div className="post-check">
									<p>
										Periksa slip dan alokasi periode {String(r.month_key)}{" "}
										sebelum melanjutkan. Posting mencatat biaya, kewajiban, dan
										jurnal. Perubahan berikutnya memerlukan koreksi.
									</p>
									<button
										type="button"
										onClick={() =>
											void save(
												`payroll/runs/${r.id}/post`,
												{},
												Number(r.version),
												`payroll-${r.id}-${r.version}`,
											)
										}
									>
										Konfirmasi posting payroll
									</button>
								</div>
							</details>
						)}
					</>
				) : (
					<>
						{allowed("write") && (
							<Form
								title="Buat run payroll"
								fields={[
									choose("kind", "Jenis periode", [
										["regular", "Reguler"],
										["thr", "THR"],
									]),
									onDate("postingDate", "Tanggal posting"),
								]}
								save={(v) => save("payroll/runs", v)}
							/>
						)}
						{allowed("config") && (
							<Form
								title="Tambah versi aturan"
								fields={[
									field("version", "Versi aturan"),
									onDate("effectiveFrom", "Berlaku mulai"),
									field("workDays", "Hari kerja", "number"),
									field("overtimeRate", "Tarif lembur per jam (Rp)", "number"),
								]}
								save={(v) => save("payroll/rules", v)}
							/>
						)}
						{allowed("batch") && (
							<Form
								title="Verifikasi referensi batch"
								fields={[
									{...field("reference", "Referensi batch"),auto:"BATCH"},
									field("month", "Bulan batch", "month"),
									choose("centerId", "Pusat biaya", centers),
								]}
								save={(v) => save("payroll/batches", v)}
							/>
						)}
					</>
				)}
			</section>
			{expanded ? (
				<>
					<Table
						title="Slip dan status kewajiban"
						rows={expanded.lines}
						links={
							r?.state === "posted"
								? (l) => [
										[
											`/workspace?view=payroll&runId=${r.id}&employeeId=${l.employee_id}`,
											"Lihat slip",
										],
									]
								: undefined
						}
						columns={[
							["name", "Karyawan"],
							["corrected_net", "Bersih terkini (Rp)"],
							["base_pay", "Dasar (Rp)"],
							["OT_pay", "Lembur"],
							["allowance", "Tunjangan"],
							["unpaid", "Cuti tanpa upah"],
							["gross", "Bruto (Rp)"],
							["withholding", "Potongan"],
							["take_home", "Bersih asal"],
							["corrected_gross", "Bruto terkini"],
							["corrected_withholding", "Potongan terkini"],

							["employee_receivable", "Piutang kelebihan bayar"],
							["salary_balance", "Sisa utang gaji"],
						]}
					/>
					<Table
						title="Snapshot alokasi biaya"
						anchor="alokasi-payroll"
						rows={expanded.allocations}
						columns={[
							["line_id", "Baris payroll"],
							["category", "Kategori"],
							["batch", "Batch"],
							["center", "Pusat biaya"],
							["hours", "Jam"],
							["effective_amount", "Alokasi terkini (Rp)"],
							["amount", "Nilai (Rp)"],
						]}
					/>
					<Table
						title="Riwayat payroll"
						rows={expanded.history}
						columns={[
							["action", "Tindakan"],
							["role_code", "Peran"],
							["details", "Keterangan"],
						]}
					/>
				</>
			) : (
				<>
					<Table
						title="Run payroll"
						rows={data.runs}
						columns={[
							["month_key", "Periode"],
							["kind", "Jenis"],
							["state", "Status"],
							["journal_id", "Jurnal"],
						]}
						links={(v) => [[runLink(v.id), "Buka payroll"]]}
					/>
					<Table
						title="Aturan payroll"
						rows={data.rules}
						columns={[
							["version", "Versi"],
							["effective_from", "Berlaku mulai"],
							["work_days", "Hari kerja"],
							["overtime_rate", "Tarif lembur (Rp)"],
						]}
					/>
				</>
			)}
		</>
	);
}
function salaryPaymentData(data: Report, runId: string): Report {
	const liabilities = data.liabilities.filter(
		(r) => String(r.payroll_id) === runId && r.kind === "SALARY",
	);
	const itemIds = new Set(liabilities.map((r) => r.id));
	const employees = new Set(liabilities.map((r) => r.employee_id));
	const lines = data.lines.filter((l) => itemIds.has(l.open_item_id));
	const lineIds = new Set(lines.map((l) => l.id));
	const vouchers = new Set(lines.map((l) => l.voucher_id));
	return {
		...data,
		liabilities,
		lines,
		vouchers: data.vouchers.filter((v) => vouchers.has(v.id)),
		attempts: data.attempts.filter((a) => lineIds.has(a.line_id)),
		destinations: data.destinations.filter(
			(d) => d.kind === "SALARY" && employees.has(d.employee_id),
		),
	};
}
function Finance({
	data: overview,
	masters,
	user,
	save,
}: {
	data: Report;
	masters: Master[];
	user: User;
	save: Save;
}) {
	const period = new URLSearchParams(location.search).get("payrollId");
	const data = period ? salaryPaymentData(overview, period) : overview;
	const can = (p: string) => user.permissions.includes(`finance.${p}`);
	const banks = choose(
		"bankId",
		"Rekening perusahaan",
		options(data.banks, (r) => `${r.code} · ${r.name}`),
	);
	const liabilities = choose(
		"itemId",
		"Kewajiban",
		options(
			data.liabilities?.filter((x) => Number(x.outstanding_amount) > 0),
			(x) =>
				`${x.source} · ${x.payee} · ${money(String(x.outstanding_amount))}`,
		),
	);
	const destinations = choose(
		"destinationId",
		"Rekening tujuan terverifikasi",
		options(data.destinations, (x) => `${x.payee} ${x.masked}`),
	);
	const voucherLines = data.lines?.map(
		(l): Row => ({
			...l,
			reference:
				data.vouchers?.find((x) => x.id === l.voucher_id)?.reference ?? null,
		}),
	);
	const execution = choose(
		"lineId",
		"Baris voucher",
		options(
			voucherLines?.filter(
				(l) =>
					Number(l.amount) > Number(l.settled) &&
					data.vouchers?.find((x) => x.id === l.voucher_id)?.state ===
						"approved" &&
					!data.attempts?.some(
						(a) =>
							a.line_id === l.id &&
							["pending", "unknown"].includes(text(a.status)),
					),
			),
			(l) => `${l.reference} · ${l.payee}`,
		),
		"Cek voucher yang disetujui dan belum lunas. Jika transfer masih menunggu hasil, minta Treasury memeriksanya dahulu.",
	);
	const [voucherRows, setRows] = useState(1);
	const bankTx = new URLSearchParams(location.search).get("bankTxId");
	const optional = (f: Field): Field => ({ ...f, optional: true });
	const attempt = choose(
		"attemptId",
		"Percobaan aktif",
		options(
			data.attempts?.filter((x) =>
				["pending", "unknown"].includes(text(x.status)),
			),
			(x) => `Percobaan ${x.id} · ${money(String(x.claimed))}`,
		),
	);
	const statement = [
		{
			...field("reference", "Referensi bank"),
			example: "Sesuai bukti dari bank",
		},
		onDate("date", "Tanggal mutasi"),
		field("amount", "Nominal terkonfirmasi (Rp)", "number"),
		field("payee", "Nama penerima pada bukti"),
		field("destination", "Rekening tujuan pada bukti"),
	];
	return (
		<>
			<section>
				<h2>{period ? "Pembayaran gaji" : "Operasi pembayaran"}</h2>
				{period && (
					<p>
						{data.liabilities[0]?.source ??
							"Tidak ada kewajiban gaji untuk periode ini."}{" "}
						·{" "}
						<a
							href={
								"/workspace?view=dashboard&queue=payment&period=" +
								encodeURIComponent(period) +
								"#periode-payroll"
							}
						>
							Kembali ke periode payroll
						</a>
					</p>
				)}
				{!period && can("config") && (
					<Form
						title="Tambah rekening perusahaan"
						fields={[
							field("code", "Kode rekening"),
							field("name", "Nama rekening"),
						]}
						save={(v) => save("finance/banks", v)}
					/>
				)}
				{!period && can("reconcile") && (
					<>
						<Form
							title="Verifikasi rekening tujuan"
 derive={(v,fields)=>fields.filter(f=>f.name==="vendorId"?v.kind==="AP":f.name==="employeeId"?v.kind==="SALARY":f.name==="payee"?v.kind==="DEDUCTION":true).map(f=>({...f,optional:false}))}
							fields={[
								choose("kind", "Jenis kewajiban", [
									["AP", "Utang pemasok"],
									["SALARY", "Utang gaji"],
									["DEDUCTION", "Utang potongan"],
								]),
								optional(
									choose(
										"vendorId",
										"Pemasok",
										masters
											.filter((m) => m.kind === "party" && m.active)
											.map((m) => [String(m.id), m.name]),
									),
								),
								optional(
									choose(
										"employeeId",
										"Karyawan",
										options(data.employees, (r) => `${r.number} · ${r.name}`),
									),
								),
								optional(field("payee", "Nama instansi")),
								field(
									"destination",
									"Identitas rekening pada bukti verifikasi",
								),
							]}
							save={(v) => save("finance/destinations", v)}
						/>
						<Form
							title="Catat mutasi bank dari bukti"
							fields={[
								banks,
								choose("direction", "Jenis mutasi", [
									["opening", "Saldo awal"],
									["out", "Dana keluar ke clearing"],
								]),
								...statement.map((f) =>
									["payee", "destination"].includes(f.name) ? optional(f) : f,
								),
								field("evidence", "Referensi bukti"),
							]}
							save={(v) => save("finance/bank-transactions", v)}
						/>
						<Form
							title="Alokasikan mutasi clearing"
							fields={[
								choose(
									"transactionId",
									"Mutasi belum dipetakan",
									options(
										data.statements?.filter((x) => Number(x.clearing) > 0),
										(x) => `${x.reference} · ${money(String(x.amount))}`,
									),
								),
								execution,
								optional(field("amount", "Nominal alokasi (Rp)", "number")),
								optional(
									field(
										"settlementDate",
										"Tanggal penyelesaian jika berbeda",
										"date",
									),
								),
								field("evidence", "Referensi bukti kecocokan"),
							]}
							save={(v) =>
								save(`finance/bank-transactions/${v.transactionId}/allocate`, v)
							}
						/>
						<Form
							title="Rekonsiliasi hasil transfer"
 derive={(v,fields)=>fields.filter(f=>v.outcome==="succeeded"||["attemptId","outcome","evidence"].includes(f.name)).map(f=>f.name==="amount"?{...f,depends:v.attemptId,help:"Periksa dengan mutasi bank. Sesuaikan jika transfer hanya berhasil sebagian.",initial:text(data.attempts.find(a=>String(a.id)===v.attemptId)?.claimed)}:f)}
							fields={[
								attempt,
								choose("outcome", "Hasil", [
									["unknown", "Belum pasti"],
									["failed", "Gagal pasti"],
									["succeeded", "Bank mengonfirmasi dana keluar"],
								]),
								field("evidence", "Referensi bukti"),
								optional(
									field(
										"settlementDate",
										"Tanggal penyelesaian jika berbeda",
										"date",
									),
								),
								...statement.map(optional),
							]}
							save={(v) =>
								save(`finance/payment-attempts/${v.attemptId}/reconcile`, v)
							}
						/>
					</>
				)}
				{can("write") && (!period || data.liabilities.length > 0) && (
					<>
						<Form
							title="Ajukan voucher pembayaran"
 derive={(v,fields)=>fields.map(f=>{
 const [key,index]=f.name.split("-");
 if(!["amount","destinationId"].includes(key))return f;
 const item=data.liabilities.find(l=>String(l.id)===v["itemId-"+index]);
 const depends=String(item?.id??"");
 if(key==="amount")return {...f,depends,min:0.01,step:"0.01",initial:text(item?.outstanding_amount),help:"Sisa kewajiban terisi otomatis. Kurangi untuk pembayaran sebagian."};
 const valid=data.destinations.filter(d=>item&&item.kind===d.kind&&(item.kind==="AP"?d.vendor_id===item.vendor_id:item.kind==="SALARY"?d.employee_id===item.employee_id:true));
 return {...f,depends,options:options(valid,d=>d.payee+" · "+d.masked),initial:valid.length===1?String(valid[0].id):"",emptyHelp:!item?"Pilih kewajiban pada baris ini dahulu.":"Treasury perlu memverifikasi rekening penerima di Kas dan bank."};
 })}
 validate={v=>{
 const selected=Array.from({length:voucherRows},(_,i)=>v["itemId-"+i]).filter(Boolean);
 if(new Set(selected).size!==selected.length)return "Kewajiban yang sama sudah dipilih. Gunakan satu baris per kewajiban.";
 for(let i=0;i<voucherRows;i++){
  const amount=parseUnits(v["amount-"+i],2);
  if(amount===null||amount<=0n)return `Nominal baris ${i+1} harus angka positif maksimal 2 desimal.`;
  const outstanding=units(data.liabilities.find(x=>String(x.id)===v["itemId-"+i])?.outstanding_amount);
  if(amount>outstanding)return "Nominal melebihi sisa kewajiban.";
 }
 return "";
 }}
							fields={[
								banks,
								{
									...field("reference", "Nomor voucher"),auto:"BYR",
									example: "Contoh BAYAR-01",
								},
								...Array.from({ length: voucherRows }, (_, i) =>
									[
										liabilities,
										destinations,
										field("amount", "Nominal (Rp)", "number"),
									].map((f) => ({
										...f,
										name: `${f.name}-${i}`,
										label: `${f.label} · baris ${i + 1}`,
									})),
								).flat(),
							]}
							save={(v) =>
								save("finance/payment-vouchers", {
									bankId: v.bankId,
									reference: v.reference,
									lines: Array.from({ length: voucherRows }, (_, i) => ({
										itemId: v[`itemId-${i}`],
										destinationId: v[`destinationId-${i}`],
										amount: v[`amount-${i}`],
									})),
								})
							}
						/>
						<label htmlFor="voucher-rows">Jumlah baris voucher</label>
						<select
							id="voucher-rows"
							value={voucherRows}
							onChange={(e) => setRows(Number(e.target.value))}
						>
							{[1, 2, 3, 4, 5].map((i) => (
								<option key={i}>{i}</option>
							))}
						</select>
						<Form
							title="Reservasi dana dan mulai percobaan"
							fields={[execution]}
							save={(v) => {
								const l = voucherLines?.find((x) => String(x.id) === v.lineId),
									header = data.vouchers?.find((x) => x.id === l?.voucher_id);
								const maxPrior = Math.max(
									0,
									...(data.attempts ?? [])
										.filter((x) => x.line_id === l?.id)
										.map((x) => Number(x.id)),
								);
								return save(
									`finance/payment-voucher-lines/${v.lineId}/execute`,
									{},
									Number(header?.version),
									`payment-${v.lineId}-${maxPrior}`,
								);
							}}
						/>
					</>
				)}
				{!period && can("approve") && (
					<Form
						title="Setujui voucher"
						fields={[
							{
								...choose(
									"voucherId",
									"Voucher diajukan",
									options(
										data.vouchers?.filter(
											(v) =>
												v.state === "submitted" && v.created_by !== user.id,
										),
										(v) => text(v.reference),
									),
								),
								initial:
									new URLSearchParams(location.search).get("voucherId") ??
									undefined,
							},
							notes("Catatan persetujuan"),
						]}
						save={(v) =>
							save(
								`finance/payment-vouchers/${v.voucherId}/approve`,
								v,
								Number(
									data.vouchers?.find((x) => String(x.id) === v.voucherId)
										?.version,
								),
							)
						}
					/>
				)}
			</section>
			<Table
				anchor="rekening"
				title="Rekening dan dana tersedia"
				rows={data.banks}
				columns={[
					["code", "Rekening"],
					["book_balance", "Saldo buku (Rp)"],
					["reserved", "Reservasi (Rp)"],
					["available", "Tersedia (Rp)"],
				]}
			/>
			<Table
				anchor="kewajiban"
				title="Kewajiban"
				rows={data.liabilities}
				columns={[
					["kind", "Jenis"],
					["payee", "Penerima"],
					["source", "Sumber"],
					["outstanding_amount", "Sisa (Rp)"],
				]}
				links={(r) =>
					r.purchase_id
						? [
								[
									`/workspace?view=purchase&purchaseId=${r.purchase_id}`,
									"Buka invoice",
								],
							]
						: r.payroll_id && user.permissions.includes("payroll.read")
							? [
									[
										`/workspace?view=payroll&runId=${r.payroll_id}`,
										"Buka payroll",
									],
								]
							: []
				}
			/>
			<Table
				anchor="voucher"
				title="Voucher"
				rows={data.vouchers}
				columns={[
					["reference", "Nomor voucher"],
					["state", "Status"],
					["version", "Versi"],
				]}
			/>
			<Table
				title="Baris voucher"
				rows={voucherLines}
				columns={[
					["id", "Baris"],
					["reference", "Voucher"],
					["payee", "Penerima"],
					["destination", "Tujuan"],
					["amount", "Diajukan (Rp)"],
					["settled", "Terbayar (Rp)"],
				]}
			/>
			<Table
				title="Hasil transfer per baris"
				rows={data.attempts}
				columns={[
					["id", "Percobaan"],
					["line_id", "Baris voucher"],
					["status", "Hasil"],
					["claimed", "Reservasi (Rp)"],
					["amount", "Terealisasi (Rp)"],
					["journal_id", "Jurnal settlement"],
				]}
			/>
			{bankTx && (
				<a href="/workspace?view=finance">Lihat seluruh mutasi bank</a>
			)}
			{!period && (
				<Table
					anchor="rekonsiliasi"
					title="Rekonsiliasi bank"
					rows={
						bankTx
							? data.statements?.filter((x) => String(x.id) === bankTx)
							: data.statements
					}
					columns={[
						["reference", "Referensi bank"],
						["bank", "Rekening"],
						["date", "Tanggal"],
						["direction", "Arah"],
						["amount", "Nominal (Rp)"],
						["clearing", "Belum dialokasikan (Rp)"],
						["journal_id", "Jurnal bank"],
					]}
				/>
			)}
		</>
	);
}
export function M3Operations({
	tab,
	user,
	masters,
}: {
	tab: string;
	user: User;
	masters: Master[];
}) {
	const [data, setData] = useState<Report>(),
		[detail, setDetail] = useState<{
			run: Row;
			lines: Row[];
			allocations: Row[];
			corrections: Row[];components?:Row[];
			history: Row[];
		}>(),
		[busy, setBusy] = useState(false),
		[error, setError] = useState(""),
		[notice, setNotice] = useState(""),
		[refresh, setRefresh] = useState(0);
	const params = new URLSearchParams(location.search);
	const selected = params.get("runId"),
		employee = params.get("employeeId");
	const [slips, setSlips] = useState<Row[]>();
	// biome-ignore lint/correctness/useExhaustiveDependencies: New successful commands reload read models.
	useEffect(() => {
		let current = true;
		void Promise.all([
			api<Report>(tab),
			tab === "payroll" && selected
				? api<NonNullable<typeof detail>>(
						`payroll/runs/${encodeURIComponent(selected)}`,
					)
				: Promise.resolve(undefined),
			tab === "payroll" && employee
				? api<Row[]>(`payroll/employees/${encodeURIComponent(employee)}/slips`)
				: Promise.resolve(undefined),
		])
			.then(([r, d, s]) => {
				if (current) {
					setData(r);
					setDetail(d);
					setSlips(s);
				}
			})
			.catch((e) => {
				if (current) setError(e.message);
			});
		return () => {
			current = false;
		};
	}, [tab, selected, employee, refresh]);
	const save: Save = async (path, values, version, key) => {
		setBusy(true);
		setError("");
		setNotice("");
		try {
			const result = await api<{ id?: number; status?: string }>(
				path,
				"POST",
				values,
				version,
				key,
			);
			if (path === "payroll/runs" && result.id) {
				location.assign(`/workspace?view=payroll&runId=${result.id}`);
				return true;
			}
			setNotice(
				result.status
					? (status[result.status] ?? result.status)
					: values.reference?"Tersimpan · "+String(values.reference):"Perubahan tersimpan.",
			);
			setRefresh((x) => x + 1);
			return true;
		} catch (e) {
			setError(e instanceof Error ? e.message : "Permintaan gagal.");
			return false;
		} finally {
			setBusy(false);
		}
	};
	const props = { data: data ?? {}, masters, user, save };
	if (tab === "payroll" && employee && slips)
		return (
			<>
				<a href={`/workspace?view=payroll&runId=${selected ?? ""}`}>
					Kembali ke run payroll
				</a>
				<Table
					title="Slip karyawan"
					rows={slips.filter((x) => !selected || String(x.run_id) === selected)}
					columns={[
						["name", "Karyawan"],
						["month_key", "Periode"],
						["kind", "Jenis"],
						["base_pay", "Gaji dasar (Rp)"],
						["OT_pay", "Lembur"],
						["allowance", "Tunjangan"],
						["unpaid", "Cuti tanpa upah"],
						["gross", "Bruto"],
						["withholding", "Potongan"],
						["take_home", "Bersih asal"],
						["corrected_gross", "Bruto terkini"],
						["corrected_withholding", "Potongan terkini"],
						["corrected_net", "Bersih terkini"],
						["employee_receivable", "Piutang kelebihan bayar"],
						["outstanding_amount", "Sisa utang"],
					]}
				/>
			</>
		);
	return (
		<>
			<div role="alert">
				<ErrorHelp message={error} />
			</div>
			<output>{notice}</output>
			{data ? (
				<fieldset className="content" disabled={busy}>
					{tab === "hr" ? (
						<Hr {...props} />
					) : tab === "payroll" ? (
						<Payroll {...props} expanded={detail} />
					) : (
						<Finance {...props} />
					)}
				</fieldset>
			) : error ? (
				<p>Data tidak dapat dimuat.</p>
			) : (
				<Loading />
			)}
		</>
	);
}

