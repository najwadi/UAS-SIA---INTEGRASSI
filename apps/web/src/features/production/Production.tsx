import { units, fixed, parseUnits } from "../../app/fixed";
import { OFFICIAL_SHIFTS } from "../../../../../shared/trade";
import {timing,deriveTiming,checkTime,elapsed} from "./assistance";
import { ErrorHelp } from "../../app/ErrorHelp";
import { Reference } from "../../app/References";
import { focusSection } from "../../app/destinations";
import { Loading } from "../../app/Loading";
import { focusReturnList } from "../../app/TransactionTable";
import { useEffect, useState } from "react";
import {
	api,
	decimal,
	type Master,
	type User,
	type CellRow,
} from "../../app/workspace-api";
import {
	Form,
	Table,
	field,
	choose,
	onDate,
	notes,
	type Field,
	type Option,
} from "../m3/Operations";
type Report = Record<string, CellRow[]>;
const num = (key: string, label: string, initial?: string): Field => ({
	...field(key, label, "number"),
	initial,
	min: 0,
});
const shiftOptions: Option[] = OFFICIAL_SHIFTS.map(([v, l]) => [v, l]);

const title: Record<string, string> = {
	draft: "Draf",
	processed: "Sudah diolah",
	submitted: "Menunggu tinjauan",
	approved: "Disetujui",
	returned: "Dikembalikan",
	final: "Final",
	process: "Pengolahan",
	internal: "Penerimaan internal",
	submit: "Pengajuan biaya",
	approve: "Persetujuan",
	return: "Pengembalian",
	finalize: "Finalisasi",
	hold: "Tahan",
	release: "Rilis",
	downgrade: "Turun mutu",
	scrap: "Afkir",
	rework: "Olah ulang",
};
export function Production({
	user,
	masters,
}: {
	user: User;
	masters: Master[];
}) {
	const [editId, setEditId] = useState("");
	const [preview, setPreview] = useState<CellRow[]>();
	const [data, setData] = useState<Report>(),
		[busy, setBusy] = useState(false),
		[error, setError] = useState(""),
		[notice, setNotice] = useState(""),
		[lines, setLines] = useState(1),
		[day, setDay] = useState(
			new URLSearchParams(location.search).get("day") ?? "",
		);
	useEffect(() => {
		let live = true;
		api<Report>("production")
			.then((r) => {
				if (live) setData(r);
			})
			.catch((e) => {
				if (live) setError(e.message);
			});
		return () => {
			live = false;
		};
	}, []);
	if (!data)
		return error ? (
			<p role="alert">
				<ErrorHelp message={error} />
			</p>
		) : (
			<Loading label="Memuat produksi" />
		);
	const report = data,
		allowed = (p: string) => user.permissions.includes(p);
	const ids = (kind: string) =>
		masters
			.filter(
				(m) =>
					m.active &&
					m.kind === kind &&
					!["KAR", "ULANG", "RET-Q", "TRANSIT"].includes(m.code),
			)
			.map((m): Option => [String(m.id), m.name]);
	const pick = (rows: CellRow[], label: (r: CellRow) => string) =>
		rows.map((r): Option => [String(r.id), label(r)]);
	const ref = {...field("reference", "Referensi transaksi"),auto:"PRD"},
		dt = onDate("date", "Tanggal transaksi"),
		loc = choose("locationId", "Lokasi persediaan", ids("location"));
	const batches = (states: string[], excludeSelf = false) =>
		choose(
			"batchId",
			"Batch",
			pick(
				report.batches.filter(
					(r) =>
						states.includes(String(r.state)) &&
						(!excludeSelf || r.submitted_by !== user.id),
				),
				(r) => String(r.reference),
			),
			states.includes("draft")
				? "Belum ada batch draf. Produksi → Pengolahan batch → Buka batch sebelum mencatat pemakaian dan hasil."
				: states.includes("processed")
					? "Produksi → Riwayat produksi. Periksa batch yang sudah diolah, dikembalikan atau final. Draf belum dapat diajukan."
					: states.includes("submitted")
						? states.includes("approved")
							? "Manajemen → Tinjauan biaya. Hanya laporan yang diajukan atau disetujui dapat dikembalikan. Produksi memeriksa status di Riwayat produksi."
							: "Tidak ada laporan menunggu persetujuan. Produksi mengirimnya lewat Ajukan biaya final."
						: "Belum ada laporan berstatus Disetujui. Manajemen → Tinjauan biaya. Cek persetujuan. Akuntansi memeriksa riwayat posting biaya.",
		);
	async function send(command: string, b: Record<string, unknown>) {
		setBusy(true);
		setError("");
		setNotice("");
		setPreview(undefined);
		try {
			await api(`production/${command}`, "POST", b);
			setNotice("Tersimpan · "+String(b.reference??b.ticket??"Perubahan produksi"));
			setData(await api<Report>("production"));
			return true;
		} catch (e) {
			setError((e as Error).message);
			return false;
		} finally {
			setBusy(false);
		}
	}
	const form = (command: string, label: string, fields: Field[]) => (
		<Form
			key={command + label}
			title={label}
			fields={fields}
 groups={command==="weigh"?{ticket:"Tiket dan waktu timbang",source:"Asal dan kendaraan",gross:"Hasil timbang",decision:"Keputusan mutu"}:undefined}
 validate={command==="batches"?checkTime:command==="qc"?v=>{
 const output=report.outputs.find(o=>String(o.id)===v.outputId);
 if(v.qty){
  const q=parseUnits(v.qty,3);
  if(q===null||q<=0n)return "Jumlah disposisi harus berupa angka positif maksimal 3 desimal.";
  if(output&&q>units(output.remaining,3))return "Jumlah melebihi sisa karantina sebesar "+decimal(fixed(q-units(output.remaining,3),3))+" kg. QC perlu memeriksa hasil yang sudah dirilis.";
 }
 return "";
 }:undefined}
 derive={command==="batches"?deriveTiming:(v,base)=>base.filter(f=>f.name==="vendorId"?v.source==="purchase":f.name==="returnReference"?v.decision==="reject":f.name==="locationId"&&command==="qc"?["release","downgrade"].includes(v.decision):true).map(f=>{
 if(command==="qc"&&f.name==="note")return {...f,depends:v.decision,choices:v.decision==="release"?["Memenuhi spesifikasi","Sesuai hasil uji laboratorium"]:v.decision==="hold"?["Menunggu hasil uji","Perlu uji ulang"]:["Di luar spesifikasi","Sesuai hasil uji laboratorium","Perlu penanganan lanjutan"]};
 if(f.name==="vendorId"||f.name==="returnReference"||command==="qc"&&f.name==="locationId")return {...f,optional:false};
 if(f.name==="note"&&command==="weigh")return {...f,depends:v.decision,choices:v.decision==="reject"?["Buah mentah","Buah busuk","Tidak memenuhi spesifikasi"]:["Memenuhi standar penerimaan","Diterima dengan potongan grading"]};
 if(f.name==="qty"&&v.outputId){const result=report.outputs.find(o=>String(o.id)===v.outputId);return {...f,depends:v.outputId,initial:String(result?.remaining??""),help:"Sisa lot terisi otomatis. Kurangi untuk keputusan sebagian."}}
 return f;
 })}
 save={(v) => send(command, v)}
		/>
	);
	const drafts = report.batches.filter((r) => r.state === "draft"),
		editing = drafts.find((r) => String(r.id) === editId);
	const source = choose("source", "Sumber TBS", [
		["internal", "Kebun internal"],
		["purchase", "Pembelian pemasok"],
	]);
	const opts = report.stocks.map(
		(s): Option => [
			JSON.stringify([s.item_id, s.location_id, s.lot]),
			`${String(s.item)} · ${s.lot} · ${s.location} · ${decimal(s.qty)}`,
		],
	);
	const daily = report.batches.filter((r) => !day || r.date === day);
	const target = new URLSearchParams(location.search).get("event");
	const selected = report.actions.find((r) => String(r.id) === target);
	return (
		<div className="purchase">
			{error && (
				<p role="alert">
					<ErrorHelp message={error} />
				</p>
			)}
			{notice && <output>{notice}</output>}
			{selected && (
				<section className="record-detail">
					<a href="/workspace?view=production#riwayat-produksi">
						Kembali ke riwayat produksi
					</a>
					<h2>
						<Reference value={selected.reference} />
					</h2>
					<dl>
						{[
							["Kode asli", selected.reference],
							["Kegiatan", title[String(selected.kind)] ?? selected.kind],
							["Tanggal", selected.date],
							["Batch", selected.batch_reference],
							["Produk", selected.product],
							["Lot karantina", selected.quarantine_lot],
							["Lot hasil QC", selected.disposition_lot],
							[
								"Kuantitas (kg)",
								selected.quantity == null ? null : decimal(selected.quantity),
							],
							["Parameter", selected.parameter],
							["Hasil uji", selected.result],
							["Grade", selected.grade],
							["Catatan", selected.note],
						]
							.filter(([, value]) => value != null && value !== "")
							.map(([key, value]) => (
								<div key={String(key)}>
									<dt>{key}</dt>
									<dd>
										{key === "Kode asli" ? value : <Reference value={value} />}
									</dd>
								</div>
							))}
					</dl>
				</section>
			)}
			<fieldset disabled={busy} className="content">
				{(allowed("inspect") || allowed("write")) && (
					<section id="timbang" tabIndex={-1} ref={focusSection}>
						<h2>Timbang dan terima TBS</h2>
						{allowed("inspect") &&
							form("weigh", "Catat timbang dan grading", [
								{...field("ticket", "Nomor tiket"),auto:"TBG"},
								dt,
								field("time", "Jam timbang", "time"),
								source,
								{
									...choose(
										"vendorId",
										"Pemasok untuk pembelian",
										ids("party"),
									),
									optional: true,
								},
								field("origin", "Asal kebun atau pemasok"),
								field("vehicle", "Nomor kendaraan"),
								field("driver", "Sopir"),
								{...num("gross", "Bruto (kg)"),min:0.001,step:"0.001"},
								{...num("tare", "Tara (kg)"),min:0,step:"0.001"},
								{...num("bunches", "Jumlah janjang"),min:1,step:"1"},
								{...num("unripe","Buah mentah (kg)","0"),min:0,step:"0.001",help:"Berat buah mentah yang dipisahkan saat sortasi."},
{...num("otherDeduction","Potongan lain (kg)","0"),min:0,step:"0.001",help:"Misalnya buah busuk atau kotoran. Buah mentah sudah dihitung terpisah."},
								choose("decision", "Keputusan", [
									["accept", "Terima"],
									["reject", "Tolak"],
								]),
								notes("Hasil grading atau alasan penolakan"),
								{
									...field(
										"returnReference",
										"Bukti pengembalian jika ditolak",
									),
									optional: true,
								},
							])}
						{allowed("write") &&
							form("receive", "Terima TBS internal", [
								ref,
								dt,
								choose(
									"inspectionId",
									"Tiket internal",
									pick(
										report.tickets.filter(
											(r) =>
												r.source_kind === "internal" &&
												!r.event_id &&
												Number(r.accepted) > 0,
										),
										(r) => `${r.ticket} · ${decimal(r.accepted)} kg`,
									),
								),
								loc,
								{...field("lot", "Lot TBS"),auto:"TBS"},
								num("amount", "Nilai transfer total (Rp)"),
								notes("Dasar nilai transfer"),
							])}
					</section>
				)}
				{allowed("production.work") && (
					<section id="batch" tabIndex={-1} ref={focusSection}>
						<h2>Pengolahan batch</h2>
						{drafts.length > 0 && (
							<>
								<label>
									Perbaiki batch draf
									<select
										value={editing ? editId : ""}
										onChange={(e) => setEditId(e.target.value)}
									>
										<option value="">Pilih batch untuk diubah</option>
										{drafts.map((r) => (
											<option key={String(r.id)} value={String(r.id)}>
												{String(r.reference)} · {String(r.shift_name)} ·{" "}
												{String(r.shift_minutes)} menit
											</option>
										))}
									</select>
								</label>
								{editing && (
									<Form
										initialOpen
										key={editId + "-" + editing.version}
										title={"Ubah shift · " + editing.reference}
										fields={[
											{
												...choose("shift", "Shift", shiftOptions),
												initial: String(editing.shift_name),
											},
											...timing(String(editing.shift_minutes),String(editing.downtime),String(editing.stop_reason??"")),
										]}
										derive={deriveTiming} validate={checkTime} submit="Simpan perubahan batch"
										save={async (v) => {
											const ok = await send("revise", {
												...v,
												batchId: editId,
												version: editing.version,
											});
											if (ok) setEditId("");
											return ok;
										}}
									/>
								)}
							</>
						)}
						{form("batches", "Buka batch", [
							{...field("reference", "Nomor batch"),auto:"BATCH"},
							dt,
							choose("centerId", "Pusat biaya", ids("cost_center")),
							{ ...choose("shift", "Shift", shiftOptions), initial: "Shift 1" },
...timing(),
						])}
						<label>
							Jumlah lot yang dipakai{" "}
							<input
								type="number"
								aria-label="Jumlah lot yang dipakai"
								min={1}
								max={100}
								value={lines}
								onChange={(e) =>
									setLines(
										Math.min(
											100,
											Math.max(1, Math.trunc(Number(e.target.value)) || 1),
										),
									)
								}
							/>
						</label>
						<Form
							title="Catat pemakaian dan hasil"
 summary={v=>{
 let rawInput=0n;
 for(let i=0;"stock"+i in v;i++){
  const q=parseUnits(v["qty"+i],3);
  const s=report.stocks[opts.findIndex(([id])=>id===v["stock"+i])];
  if(q!==null&&q>0n&&s&&(s.item==="TBS"||s.location==="ULANG"))rawInput+=q;
 }
 const cpo=parseUnits(v.cpo,3), pk=parseUnits(v.pk,3);
 const batch=drafts.find(r=>String(r.id)===v.batchId);
 if(rawInput<=0n&&!batch)return null;
 const pct=(part:bigint,total:bigint)=>total>0n?decimal(fixed((part*10000n+total/2n)/total,2))+"%":"—";
 const effective=batch?Math.max(0,Number(batch.shift_minutes)-Number(batch.downtime)):0;
 const capacity=BigInt(effective)*500000n;
 const cpoVal=cpo!==null&&cpo>=0n?cpo:0n;
 const pkVal=pk!==null&&pk>=0n?pk:0n;
 const susut=rawInput>cpoVal+pkVal?rawInput-cpoVal-pkVal:0n;
 return <div className="andira-calc" aria-live="polite">
  <strong>Indikator pengolahan real-time</strong>
  <div className="calc-values">
   <div><span>Total TBS / olah ulang</span><strong>{decimal(fixed(rawInput,3))} kg</strong></div>
   <div><span>Utilisasi kapasitas (30 ton/jam)</span><strong>{capacity>0n?`${pct(rawInput,capacity)} · maks ${decimal(fixed(capacity,3).replace(/\.?0+$/,""))} kg`:"Pilih batch draf"}</strong></div>
   <div><span>OER (Rendemen CPO)</span><strong>{rawInput>0n&&cpo!==null?pct(cpoVal,rawInput):"—"}</strong></div>
   <div><span>KER (Rendemen PK)</span><strong>{rawInput>0n&&pk!==null?pct(pkVal,rawInput):"—"}</strong></div>
   <div><span>Susut / ampas proses</span><strong>{rawInput>0n&&cpo!==null&&pk!==null?pct(susut,rawInput):"—"}</strong></div>
  </div>
  <small>OER = CPO ÷ bahan baku, KER = PK ÷ bahan baku. Kapasitas efektif dihitung dari durasi efektif shift × 500 kg/menit.</small>
 </div>;
 }}
 validate={v=>{
 let rawInput=0n;
 for(let i=0;"stock"+i in v;i++){
  const q=parseUnits(v["qty"+i],3);
  if(q===null||q<=0n)return `Kuantitas bahan ${i+1} harus berupa angka positif maksimal 3 desimal.`;
  const s=report.stocks[opts.findIndex(([id])=>id===v["stock"+i])];
  if(s&&q>units(s.qty,3))return "Lot "+s.lot+" kurang "+decimal(fixed(q-units(s.qty,3),3))+" "+s.uom+". Kurangi pemakaian atau tambah lot bahan lain. Gudang dapat memeriksa saldo penerimaan.";
  if(s&&(s.item==="TBS"||s.location==="ULANG"))rawInput+=q;
 }
 const cpo=parseUnits(v.cpo,3), pk=parseUnits(v.pk,3);
 if(cpo===null||cpo<0n)return "Hasil CPO harus berupa angka 0 atau positif maksimal 3 desimal.";
 if(pk===null||pk<0n)return "Hasil PK harus berupa angka 0 atau positif maksimal 3 desimal.";
 const overhead=parseUnits(v.overhead||"0",2);
 if(overhead===null||overhead<0n)return "Overhead sementara harus berupa angka 0 atau positif maksimal 2 desimal.";
 if(cpo+pk>rawInput)return `Total hasil CPO dan PK (${decimal(fixed(cpo+pk,3))} kg) melebihi total bahan baku TBS/olah ulang (${decimal(fixed(rawInput,3))} kg).`;
 const batch=drafts.find(r=>String(r.id)===v.batchId);
 if(batch){
  const effective=Math.max(0,Number(batch.shift_minutes)-Number(batch.downtime));
  const capacity=BigInt(effective)*500000n;
  if(rawInput>capacity)return `Total pemakaian bahan baku melebihi kapasitas efektif shift (${decimal(fixed(capacity,3))} kg pada 30 ton/jam).`;
 }
 return "";
 }}
 derive={(v,fields)=>fields.map(f=>{
 if(f.name.startsWith("qty")){
 const lot=v["stock"+f.name.slice(3)];
 const stock=report.stocks[opts.findIndex(([id])=>id===lot)];
 return {...f,depends:lot,min:0.001,step:"0.001",help:stock?"Tersedia "+decimal(stock.qty)+". Isi pemakaian aktual sesuai hasil timbang.":undefined}
 }
 if(f.name==="reason")return {...f,optional:!["cpo","pk"].some(k=>v[k]!==""&&Number(v[k])===0)};
 if(!f.name.startsWith("stock"))return f;
 const taken=new Set(Object.entries(v).filter(([k])=>k.startsWith("stock")&&k!==f.name).map(([,x])=>x));
 return {...f,options:opts.filter(([id])=>!taken.has(id)),emptyHelp:taken.size?"Lot lain sudah dipilih. Kurangi jumlah lot atau periksa saldo bersama Gudang.":undefined}
 })}
							fields={[
								ref,
								batches(["draft"]),
								...Array.from({ length: lines }, (_, i) => [
									choose(`stock${i}`, `Lot bahan ${i + 1}`, opts),
									num(`qty${i}`, `Kuantitas bahan ${i + 1} (satuan stok)`),
								]).flat(),
								{ ...num("cpo", "Hasil CPO (kg)"), step: "0.001" },
								{ ...num("pk", "Hasil PK (kg)"), step: "0.001" },
								{ ...field("reason", "Alasan jika hasil nol"), optional: true },
								{ ...num("overhead", "Overhead sementara (Rp)", "0"), step: "0.01" },
							]}
							save={(v) =>
								send("process", {
									reference: v.reference,
									batchId: v.batchId,
									version: drafts.find((r) => String(r.id) === v.batchId)
										?.version,
									overhead: v.overhead,
									inputs: Array.from({ length: lines }, (_, i) => {
										const [itemId, locationId, lot] = JSON.parse(
											v[`stock${i}`],
										) as [number, number, string];
										return {
											itemId,
											locationId,
											lot,
											qty: v[`qty${i}`],
										};
									}),
									outputs: [
										{ item: "CPO", qty: v.cpo, reason: v.reason },
										{ item: "PK", qty: v.pk, reason: v.reason },
									],
								})
							}
						/>
					</section>
				)}
				{allowed("inspect") && (
					<section id="mutu" tabIndex={-1} ref={focusSection}>
						<h2>Pemeriksaan mutu</h2>
						{form("qc", "Catat uji dan disposisi", [
							ref,
							dt,
							{
								...choose(
									"outputId",
									"Lot karantina",
									pick(
										report.outputs.filter((r) => Number(r.remaining) > 0),
										(r) =>
											`${r.reference} · ${r.item} · ${r.quarantine_lot} · ${decimal(r.remaining)} kg`,
									),
								),
								initial:
									new URLSearchParams(location.search).get("outputId") ??
									undefined,
							},
							field("parameter", "Parameter uji"),
							field("result", "Hasil dan satuan"),
							field("grade", "Grade hasil"),
							num("qty", "Jumlah disposisi (kg)"),
							choose(
								"decision",
								"Disposisi",
								["hold", "release", "downgrade", "scrap", "rework"].map((k) => [
									k,
									title[k],
								]),
							),
							{
								...loc,
								label: "Gudang tujuan untuk rilis atau turun mutu",
								optional: true,
							},
							notes("Dasar keputusan QC"),
						])}
					</section>
				)}
				{(allowed("production.work") ||
					allowed("approve") ||
					allowed("post")) && (
					<section id="biaya" tabIndex={-1} ref={focusSection}>
						<h2>Tinjauan biaya</h2>
						{allowed("production.work") &&
							form("submit", "Ajukan biaya final", [
								ref,
								dt,
								batches(["processed", "returned", "final"]),
								num("overhead", "Overhead final (Rp)"),
								notes("Dasar alokasi biaya"),
							])}
						{allowed("approve") && (
							<>
								{form("approve", "Setujui laporan", [
									ref,
									dt,
									{
										...batches(["submitted"], true),
										initial: selected?.batch_id
											? String(selected.batch_id)
											: undefined,
									},
									notes("Catatan tinjauan"),
								])}
								{form("return", "Kembalikan laporan", [
									ref,
									dt,
									batches(["submitted", "approved"], true),
									notes("Alasan pengembalian"),
								])}
							</>
						)}
						{allowed("post") && (
							<Form
								title="Pratinjau jurnal biaya"
								fields={[dt, batches(["approved"])]}
								save={async (v) => {
									setBusy(true);
									setError("");
									setPreview(undefined);
									try {
										setPreview(
											await api<CellRow[]>("production/preview", "POST", v),
										);
										return true;
									} catch (e) {
										setError((e as Error).message);
										return false;
									} finally {
										setBusy(false);
									}
								}}
							/>
						)}
						{preview && (
							<Table
								title="Pratinjau debit dan kredit"
								rows={preview}
								columns={[
									["account", "Akun"],
									["name", "Nama akun"],
									["debit", "Debit (Rp)"],
									["credit", "Kredit (Rp)"],
								]}
							/>
						)}
						{allowed("post") &&
							form("finalize", "Posting biaya final", [
								ref,
								dt,
								batches(["approved"]),
								notes("Catatan posting"),
							])}
					</section>
				)}
			</fieldset>
			{report.shortages?.map(r=><p role="status" className="andira-calc" key={String(r.item)+r.grade}><strong>{r.item} · Mutu {r.grade} · Kurang {decimal(r.gap)} kg</strong>Pesanan disetujui yang belum tercadangkan perlu {decimal(r.demand)} kg. Stok bebas {decimal(r.free)} kg. Periksa jadwal Produksi dan rilis QC bersama Gudang.</p>)}
 <Table
    title="Pool biaya CPO dan PK milik perusahaan"
				rows={report.pools}
				columns={[
					["item", "Produk"],
					["qty", "Saldo (kg)"],
					["amount", "Nilai buku (Rp)"],
					["average", "Rata-rata (Rp/kg)"],
				]}
			/>
			<label>
				Tanggal laporan{" "}
				<input
					type="date"
					value={day}
					onChange={(e) => setDay(e.target.value)}
				/>
			</label>
			<Table
				anchor="laporan-batch"
				title="Laporan batch per hari"
				rows={daily.map((r) => ({ ...r,time:elapsed(Number(r.shift_minutes)),stop:elapsed(Number(r.downtime)),effective:elapsed(Number(r.shift_minutes)-Number(r.downtime)), state: title[String(r.state)] }))}
				columns={[
					["date", "Tanggal"],
					["reference", "Batch"],
					["state", "Status"],
					["time","Durasi kerja"],["stop","Waktu henti"],["stop_reason","Alasan henti"],["effective","Durasi efektif"],["raw_qty", "TBS (kg)"],
					["oer", "OER (%)"],
					["ker", "KER (%)"],
					["material", "Bahan (Rp)"],
					["labor", "Tenaga kerja (Rp)"],
					["overhead", "Overhead (Rp)"],
					["proposed_labor", "Gaji diajukan (Rp)"],
					["proposed_overhead", "Overhead diajukan (Rp)"],
				]}
			/>
			<Table
				anchor="karantina"
				title="Hasil dan sisa karantina"
				rows={report.outputs}
				columns={[
					["reference", "Batch"],
					["item", "Produk"],
					["quarantine_lot", "Lot karantina"],
					["qty", "Hasil (kg)"],
					["remaining", "Karantina (kg)"],
					["amount", "Alokasi biaya (Rp)"],
					["cost_per_kg", "Biaya (Rp/kg)"],
				]}
			/>
			<Table
				title="Sumber bahan terpakai"
				rows={report.inputs}
				columns={[
					["reference", "Batch"],
					["lot", "Lot asal"],
					["receipt", "Tiket atau saldo awal"],
					["item", "Barang"],
					["qty", "Kuantitas"],
					["amount", "Biaya (Rp)"],
				]}
			/>
			<Table
				anchor="tiket"
				title="Tiket timbang"
				rows={report.tickets}
				columns={[
					["ticket", "Tiket"],
					["net_qty", "Netto (kg)"],
					["unripe_qty","Buah mentah (kg)"],["deduction", "Total potongan (kg)"],
					["accepted", "Diterima (kg)"],
					["decision", "Keputusan"],
					["return_reference", "Bukti pengembalian"],
					["event_id", "Bukti penerimaan"],
				]}
			/>
			<div id="riwayat-produksi" tabIndex={-1} ref={focusReturnList}>
				<Table
					title="Riwayat produksi dan QC"
					links={(r) => [
						[`/workspace?view=production&event=${r.id}`, "Buka transaksi"],
					]}
					rows={report.actions.map((r) => ({
						...r,
						kind: title[String(r.kind)] ?? r.kind,
					}))}
					columns={[
						["date", "Tanggal"],
						["reference", "Referensi"],
						["kind", "Kegiatan"],
						["batch_reference", "Batch"],
						["product", "Produk"],
						["quarantine_lot", "Lot karantina"],
						["disposition_lot", "Lot hasil QC"],
						["parameter", "Parameter"],
						["result", "Hasil uji"],
						["grade", "Grade"],
						["quantity", "Kuantitas (kg)"],
						["note", "Catatan"],
					]}
				/>
			</div>
		</div>
	);
}
