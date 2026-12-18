import {unitLabel,purchaseTotal,unitText,stages,remainder,remainingHelp,lineValue} from "./assistance";
 import { units, fixed, lesser, parseUnits } from "../../app/fixed";
import { AmountHint,Automatic,NoteSelect,documentNumber } from "../../app/AssistedFields";
import { ReviewFields } from "../../app/RecordTools";
import { ErrorHelp } from "../../app/ErrorHelp";
import { Reference } from "../../app/References";
import { Choice } from "../../app/Choice";
import { focusSection } from "../../app/destinations";
import { Loading } from "../../app/Loading";
import { TransactionTable } from "../../app/TransactionTable";
import {RupiahInput} from "../../app/RupiahInput";
import { NetWeight } from "../../app/NetWeight";
import { useState, useEffect, useId, type FormEvent } from "react";
import {
	api,
	money,
	decimal,
	type Master,
	type User,
	type CellRow,
} from "../../app/workspace-api";
type Row = CellRow;
type Report = {
	stock: Row[];
	docs: Row[];
	budgets: Row[];
	lines: Row[];
	receipts: Row[];
	allocations: Row[];
	ap: Row[];
	inspections: Row[];
	credits: Row[];
};
type Detail = { document: Row; history: Row[]; journal: Row[]; returned?: Row };
const names: Record<string, string> = {
	PR: "Permintaan pembelian",
	RFQ: "Permintaan penawaran",
	QUOTE: "Penawaran pemasok",
	PO: "Pesanan pembelian",
	BPB: "Penerimaan barang",
	INV: "Invoice pemasok",
	RET: "Retur pemasok",
	INS: "Pengesahan timbang dan grading",
	BUD: "Anggaran pembelian",
};
const exampleNumbers: Record<string, string> = {
	PR: "Contoh MINTA-01",
	RFQ: "Contoh HARGA-01",
	QUOTE: "Contoh TAWAR-01",
	PO: "Contoh BELI-01",
	BPB: "Contoh TERIMA-01",
	INV: "Sesuai nomor tagihan pemasok",
	RET: "Contoh RETUR-01",
	INS: "Sesuai nomor tiket timbang",
};
const paths: Record<string, string> = {
	PR: "requests",
	RFQ: "rfqs",
	QUOTE: "quotes",
	PO: "orders",
	BPB: "receipts",
	INV: "invoices",
	RET: "returns",
	INS: "inspections",
	BUD: "budgets",
};
const rights: Record<string, string> = {
	PR: "write",
	RFQ: "buy",
	QUOTE: "buy",
	PO: "buy",
	BPB: "write",
	INV: "post",
	RET: "write",
	INS: "inspect",
	BUD: "budget",
};
const states: Record<string, string> = {
	submitted: "Diajukan",
	returned: "Perlu revisi",
	recorded: "Tercatat",
	sent: "Dikirim",
	approved: "Disetujui",
	posted: "Terposting",
};
const href = (id: unknown) => `/workspace?view=purchase&purchaseId=${id}`;
type Option = [string, string];
const parentHelp: Record<string, string> = {
	RFQ: "Gudang → Permintaan pembelian. Catat PR. Manajemen → Dokumen pengadaan. Setujui PR sebelum Pengadaan membuat RFQ.",
	QUOTE:
		"Pengadaan perlu mencatat permintaan penawaran (RFQ) dari PR yang disetujui.",
	PO: "Pengadaan perlu mencatat penawaran pemasok untuk RFQ yang sesuai.",
	BPB: "Manajemen → Dokumen pengadaan. Periksa persetujuan PO. Pengadaan → Pesanan pembelian. Kirim PO yang disetujui. Gudang memilih PO berstatus Dikirim.",
	RET: "Gudang → Penerimaan barang. Posting BPB lalu cek sisa di Retur pemasok.",
};
const masterHelp: Record<string, string> = {
	locationId: "Minta Admin mengaktifkan lokasi penerimaan di Master data.",
	budgetId:
		"Minta Admin membuat anggaran untuk bulan dan pusat biaya yang sesuai.",
	itemId: "Minta Admin mengaktifkan barang dan satuannya di Master data.",
};
function Field({
	name,
	label,
	type = "text",
	options,
	emptyHelp,
	waiting,
	optional = false,
	value,
	onChange,
	initial,
	example,
	step,auto,customOptions,
}: {
	name: string;
	label: string;
	type?: string;
	options?: Option[];
	emptyHelp?: string;
	waiting?: boolean;
	optional?: boolean;
	value?: string;
	initial?: string;
	example?: string;
	onChange?: (s: string) => void;
	step?: string; auto?:string;customOptions?:string[];
}) {
	const uid = useId();const [hint,setHint]=useState(initial??"");const rupees=type==="number"&&/\bRp\b/.test(label);const [number]=useState(()=>auto?documentNumber(auto):""); if(auto)return <Automatic id={uid} name={name} label={label} value={initial||number}/>;
	return (
		<div className="purchase-field">
			<div className="field-label">
				<label htmlFor={uid}>{label}</label>
				{optional && <small id={uid + "-hint"}>Opsional</small>}
			</div>
			{name==="note"?<NoteSelect id={uid} name="note" context={label} initial={initial} choices={customOptions}/>:options ? (
				<Choice
					id={uid}
					options={options}
					waiting={waiting}
					emptyHelp={emptyHelp ?? masterHelp[name.split(".")[0]]}
					placeholder={optional ? "Tanpa referensi" : "Pilih…"}
					aria-describedby={optional ? uid + "-hint" : undefined}
					name={name}
					required={!optional}
					value={value}
					defaultValue={value === undefined ? (initial ?? "") : undefined}
					onChange={(e) => onChange?.(e.target.value)}
				/>
) : rupees?<RupiahInput id={uid} aria-describedby={optional?uid+"-hint":undefined} placeholder={example} name={name} initial={initial} required={!optional} onAmount={s=>{setHint(s);onChange?.(s)}}/> : (
 <input
 id={uid}
					aria-describedby={optional ? uid + "-hint" : undefined}
					type={type} onChange={e=>onChange?.(e.currentTarget.value)}
					name={name}
					required={!optional}
					defaultValue={initial}
					placeholder={example}
					step={step}
					min={type === "number" ? "0" : undefined}
				/>
			)}
 {rupees&&<AmountHint id={uid+"-amount"} value={hint}/>}
		</div>
	);
}
function Table({
	rows,
	cols,
	links = false,
	title,
}: {
	rows: Row[];
	cols: [string, string][];
	links?: boolean;
	title: string;
}) {
	return (
		<TransactionTable
			rows={rows}
			columns={cols}
			title={title}
			display={(r, k) =>
				String(
					k === "state"
						? (states[String(r[k])] ?? r[k])
						: k === "kind"
							? (names[String(r[k])] ?? r[k])
							: (r[k] ?? "—"),
				)
			}
			cell={(r, k, value) =>
				k === "reference" && links ? (
					<a href={href(r.id ?? r.doc_id)}>{value}</a>
				) : undefined
			}
		/>
	);
}
function historyNote(row: Row) {
	if (!["submitted", "recorded", "revise"].includes(String(row.action)))
		return row.note;
	try {
		return JSON.parse(String(row.note)).note ?? row.note;
	} catch {
		return row.note;
	}
}
const today = () =>
	new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });
function Editor({
	kind,
	data,
	masters,
	save,
	revising,
	returned,
}: {
	kind: string;
	data: Report;
	masters: Master[];
	save: (
		path: string,
		values: Record<string, unknown>,
		version?: number,
	) => void;
	revising?: Row;
	returned?: Row;
}) {
	const [parent, setParent] = useState(String(revising?.parent_id ?? "")),
		[vendor, setVendor] = useState(String(revising?.vendor_id ?? "")),
		[source, setSource] = useState("purchase");
	const [links,setLinks]=useState<Record<string,string>>({});
 const setLink=(field:string,val:string)=>setLinks(state=>({...state,[field]:val}));
 const ticket=data.inspections.find(i=>String(i.id)===links.ticket);
 const heldReceipt=data.receipts.find(r=>String(r.doc_id)===links.hold);
 const existing = revising
		? kind === "INV"
			? data.allocations.filter((r) => r.invoice_id === revising.id)
			: data.lines.filter((r) => r.doc_id === revising.id)
		: [];
	const [ids, setIds] = useState<number[]>(
		existing.length ? existing.map((r) => Number(r.id)) : [1],
	);
	const master = (k: string): Option[] =>
		masters
			.filter((m) => m.active && m.kind === k)
			.map((m) => [String(m.id), `${m.code} · ${m.name}`]);
	const sourceKind: Record<string, [string, string]> = {
		RFQ: ["PR", "approved"],
		QUOTE: ["RFQ", "recorded"],
		PO: ["QUOTE", "recorded"],
		BPB: ["PO", "sent"],
		RET: ["BPB", "posted"],
	};
	const needed = sourceKind[kind];
	const available=(l?:Row)=>{ if(!l)return undefined;
 const pr=kind==="PO"?data.lines.find(x=>x.id===l.parent_line):undefined;
 return pr?fixed(lesser(units(pr.remaining,3),units(l.remaining,3)),3):String(l.remaining);
 };
 const remaining=(l:Row)=>Number(available(l))>0;
 const eligible=(l:Row)=>remaining(l)||(kind==="BPB"&&Number(l.held_qty)>0);
 const parents: Option[] = needed
		? data.docs
				.filter((d) => d.kind === needed[0] && d.state === needed[1]&&(!["PO","BPB"].includes(kind)||data.lines.some(l=>l.doc_id===d.id&&eligible(l))))
				.map((d) => [String(d.id), String(d.reference)])
		: [];
	const parentDoc = data.docs.find((d) => String(d.id) === parent);
	const fromLines = data.lines.filter(
		(l) =>
			(!["PO","BPB"].includes(kind)||eligible(l)) && Number(l.doc_id) ===
			Number(kind === "QUOTE" ? parentDoc?.parent_id : parent),
	);
	const selectedLine=fromLines.find(l=>String(l.id)===links.line);
 const lineOptions: Option[] = fromLines.map((l) => [
		String(l.id),
		String(l.item)+" · "+unitText(l.qty,unitLabel(l.uom,masters))+" × "+money(String(l.price))+(["PO","BPB"].includes(kind)?" · "+(kind==="PO"?"bisa dipesan ":"belum diterima ")+unitText(available(l),unitLabel(l.uom,masters)):""),
	]);
	const receipts: Option[] = data.receipts
		.filter(
			(r) =>
				Number(r.unbilled) > 0 &&
				data.docs.some(
					(d) =>
						d.id === r.doc_id &&
						d.state === "posted" &&
						String(d.vendor_id) === vendor,
				),
		)
		.map((r) => [String(r.doc_id), String(r.reference)+" · belum ditagih "+unitText(r.unbilled,unitLabel(data.lines.find(l=>l.id===r.po_line)?.uom,masters))]);
	const [selectedItems, setSelectedItems] = useState<Record<number, string>>(
		{},
	);
	const multi = ["PR", "QUOTE", "PO", "INV"].includes(kind);
	
 const [amounts,setAmounts]=useState<Record<string,string>>({});
 const setAmount=(key:string,value:string)=>setAmounts(x=>({...x,[key]:value}));
 function resetLine(i:number){setAmounts(x=>Object.fromEntries(Object.entries(x).filter(([k])=>!k.startsWith(i+":"))));}
 const entryRows=ids.map(i=>{
 const old=existing.find(r=>r.id===i),suffix="."+i;
 const receipt=kind==="INV"?data.receipts.find(r=>String(r.doc_id)===String(old?.receipt_id??links[suffix])):undefined;
 const line=receipt?data.lines.find(l=>l.id===receipt.po_line):old?old:fromLines.find(l=>String(l.id)===links[suffix]);
 const item=selectedItems[i]??line?.item_id;
 const product=masters.find(m=>String(m.id)===String(item));
 const unit=unitLabel(product?.uom??line?.uom,masters);
 const origin=kind==="PR"?"Harga acuan di Master data":kind==="QUOTE"?"Harga acuan dari permintaan":kind==="PO"?"Harga dari penawaran pemasok":"Harga pesanan pembelian";
 const source=String(old?.price??line?.price??product?.buyPrice??"");
 const initialQty=String(old?.qty??receipt?.unbilled??(kind==="PO"?available(line):line?.qty)??"");
 const initialTax=String(old?.tax??"0");
 const manual=amounts[i+":manual"]==="yes";
 const price=manual?amounts[i+":price"]??source:source;
 const count=amounts[i+":qty"]??initialQty,tax=amounts[i+":tax"]??initialTax;
 const total=purchaseTotal(count,price,tax);
 const limit=!old&&(kind==="PO"||kind==="QUOTE"||kind==="INV")?initialQty:"";
 const parsedQty=count?parseUnits(count,3):null;
 const parsedPrice=price?parseUnits(price,2):null;
 const parsedTax=kind==="INV"&&tax?parseUnits(tax,2):0n;
 const problem=product&&!source?"Harga belum tersedia. Minta Admin membuka Master data → Harga jual dan pembelian → Acuan harga beli, pilih "+product.name+" lalu simpan harga. Muat ulang setelah harga tersedia.":count&&(parsedQty===null||parsedQty<=0n)?"Kuantitas harus lebih dari nol dengan maksimal tiga angka desimal.":price&&(parsedPrice===null||parsedPrice<=0n)?"Harga satuan harus angka positif dengan maksimal dua angka desimal.":kind==="INV"&&tax&&(parsedTax===null||parsedTax<0n)?"Pajak harus angka 0 atau positif dengan maksimal dua angka desimal.":limit&&parsedQty!==null&&parsedQty>units(limit,3)?"Jumlah melebihi "+(kind==="INV"?"yang belum ditagih":kind==="PO"?"yang masih dapat dipesan":"permintaan awal")+" ("+unitText(limit,unit)+"). Kelebihan "+unitText(fixed(parsedQty-units(limit,3),3),unit)+". Kurangi jumlah atau periksa dokumen sumber.":"";
 return {i,old,suffix,line,product,item,receipt,unit,origin,source,manual,price,count,tax,total,initialTax,initialQty,problem};
 });
 const grandTotal=entryRows.reduce((sum,row)=>sum+row.total,0n);
 const selectedUnit=unitLabel(selectedLine?.uom,masters);
 const returnReceipt=data.receipts.find(r=>String(r.doc_id)===parent);
 const returnLine=data.lines.find(l=>l.id===returnReceipt?.po_line);
 const invalid=multi&&entryRows.some(r=>r.problem||!r.source||!r.price);
 const missing =
		!revising &&
		((needed && !parents.length) ||
			(kind === "BUD" && !master("cost_center").length) ||
			(kind === "PR" && (!data.budgets.length || !master("item").length)) ||
			(kind === "PO" && !master("location").length) ||
			((kind === "QUOTE" ||
				kind === "INV" ||
				(kind === "INS" && source === "purchase")) &&
				!master("party").length) ||
			(kind === "INV" && !receipts.length) ||
			(["QUOTE", "PO", "BPB"].includes(kind) && !lineOptions.length));
	function submit(e: FormEvent<HTMLFormElement>) {
		e.preventDefault();
		if (missing||invalid) return;
		const raw = new FormData(e.currentTarget),
			v: Record<string, unknown> = {};
		for (const [k, val] of raw) if (!k.includes(".")) v[k] = val;
		if (multi)
			v.lines = ids.map((i) => {
				const row: Record<string, unknown> = revising ? { id: i } : {};
				for (const [k, val] of raw) {
					const [field, index] = k.split(".");
					if (index === String(i)) row[field] = val;
				}
				return row;
			});
		save(
			revising ? `documents/${revising.id}/revise` : paths[kind],
			v,
			revising ? Number(revising.version) : undefined,
		);
	}
	return (
		<form onSubmit={submit}>
{stages[kind]&&<div className="andira-calc task-guide"><strong>{stages[kind][0]}</strong><small>{stages[kind][1]}</small><small><b>Setelah disimpan</b> · {stages[kind][2]}</small></div>}
			<div className="fields">
				{!revising &&
					(kind === "BUD" ? (
						<>
							<Field
								name="centerId"
								label="Pusat biaya"
								options={master("cost_center")}
							/>
							<Field name="month" label="Bulan anggaran" type="month" />
							<Field
								name="ceiling"
								label="Plafon (Rp)"
								type="number"
								step=".01"
							/>
						</>
					) : (
						<>
							<Field
								name={kind === "INS" ? "ticket" : "reference"}
								auto={["INV","QUOTE"].includes(kind)?undefined:kind==="INS"?"TBG":kind} example={exampleNumbers[kind]}
								label={
									kind === "INS"
										? "Nomor tiket timbang"
										: kind==="INV"?"Nomor invoice dari pemasok":kind==="QUOTE"?"Nomor penawaran dari pemasok":"Nomor referensi dokumen"
								}
							/>
							<Field
								type="date"
								name="date"
								label="Tanggal dokumen"
								initial={today()}
							/>
							{needed && (
								<Field
									name="parentId"
									label={`${names[needed[0]]} sumber`}
									options={parents}
									emptyHelp={parentHelp[kind]}
									value={parent}
									onChange={s=>{setParent(s);setLinks({});setAmounts({})}}
								/>
							)}
							{kind === "INS" && (
								<Field
									name="source"
									label="Asal TBS"
									options={[
										["purchase", "Pembelian"],
										["internal", "Internal"],
									]}
									value={source}
									onChange={setSource}
								/>
							)}
							{(["QUOTE", "INV"].includes(kind) ||
								(kind === "INS" && source === "purchase")) && (
								<Field
									name="vendorId"
									label="Pemasok"
									options={master("party")}
									value={vendor}
									onChange={s=>{setVendor(s);setLinks({});setAmounts({})}}
								/>
							)}
							{["PR", "PO", "INV"].includes(kind) && (
								<Field
									name="dueDate"
									type="date"
									label={
										kind === "INV"
											? "Jatuh tempo"
											: kind === "PO"
												? "Tanggal kirim yang diminta"
												: "Dibutuhkan pada"
									}
								/>
							)}
							{kind === "PR" && (
								<Field
									name="budgetId"
									label="Anggaran"
									options={data.budgets.map((b) => [
										String(b.id),
										`${b.center} · ${b.month_key} · tersedia ${money(String(b.available))}`,
									])}
								/>
							)}
							{kind === "PO" && (
								<Field
									name="locationId"
									label="Lokasi penerimaan"
									options={master("location")}
								/>
							)}
							{kind === "INS" && (
								<>
									<Field
										name="gross"
										label="Bruto (kg)"
										type="number"
										step=".001"
									/>
									<Field
										name="tare"
										label="Tara (kg)"
										type="number"
										step=".001"
									/>
									
									<Field name="time" label="Jam timbang" type="time" />
									<Field name="origin" label="Asal kebun" />
									<Field name="vehicle" label="Kendaraan" />
									<Field name="driver" label="Sopir" />
									<Field name="bunches" label="Jumlah janjang" type="number" />
									<Field
										name="decision"
										label="Keputusan grading" onChange={v=>setLink("grade",v)}
										options={[
											["accept", "Terima"],
											["reject", "Tolak"],
										]}
									/>
									<Field name="note" key={links.grade} label="Hasil atau alasan penolakan" customOptions={links.grade==="reject"?["Buah mentah","Buah busuk","Tidak memenuhi spesifikasi"]:["Memenuhi standar penerimaan","Diterima dengan potongan grading"]}/>
									{links.grade==="reject"&&<Field
										name="returnReference"
										label="Bukti pengembalian" />}
									<Field
										name="unripe" label="Buah mentah (kg)" step=".001" type="number" initial="0" />
<Field name="otherDeduction" label="Potongan lain, di luar buah mentah (kg)"
										type="number"
										step=".001"
										initial="0" />
<NetWeight/>
</>
)}
{kind === "BPB" && (
								<>
									<Field
										name="lineId" onChange={v=>setLinks({line:v})}
										key={parent}
										label="Baris pesanan pembelian (PO)"
										options={lineOptions}
										waiting={!parent}
										emptyHelp={
											!parent
												? "Pilih pesanan pembelian untuk melihat daftar barang."
												: "Pesanan ini tidak memiliki rincian barang. Cek rincian pesanan dengan Pengadaan."
										}
									/>
									<Field name="lot" label="Lot gudang" key={"LOT"+parent+(links.line??"")+(links.hold??"")} auto="LOT" initial={heldReceipt?String(heldReceipt.lot):undefined}/>
									<Field
										key={"hold" + parent+links.line}
										name="holdSourceId" onChange={s=>{setLink("hold",s);setLink("ticket","")}}
										waiting={!parent}
										emptyHelp={
											!parent
												? "Pilih pesanan jika ingin menyelesaikan barang yang ditahan."
												: "Tidak ada lagi barang yang ditahan untuk pesanan ini. Lewati untuk penerimaan biasa."
										}
										label="Bukti penerimaan asal untuk barang yang ditahan"
										optional
										options={data.receipts
											.filter(
												(r) =>
													Number(r.po_line) &&
													selectedLine?.id===r.po_line &&
													Number(r.held) > Number(r.hold_resolved) &&
													data.docs.some(
														(d) => d.id === r.doc_id && d.state === "posted",
													),
											)
											.map((r) => [
												String(r.doc_id),
												`${r.reference} · lot ${r.lot}`,
											])}
									/>
									{!heldReceipt&&selectedLine?.item==="TBS"&&<Field key={"ticket" + parent+links.line} onChange={s=>setLink("ticket",s)}
										name="inspectionId"
										waiting={!parent}
										emptyHelp={
											!parent
												? "Pilih pesanan untuk mencocokkan tiket pemeriksaan mutu dengan pemasok."
												: "Tidak ada tiket pembelian yang belum dipakai untuk pemasok ini. Untuk TBS, QC → Pengesahan timbang. Cocokkan tiket dan pemasok. Lewati untuk barang lain."
										}
										label="Tiket grading untuk TBS"
										options={data.inspections
											.filter(
												(i) =>
													!i.event_id && Number(i.net_qty)>Number(i.deduction) &&
													i.source_kind === "purchase" &&
													i.vendor_id === parentDoc?.vendor_id,
											)
											.map((i) => [String(i.id), String(i.ticket)+" · "+(Number(i.net_qty)-Number(i.deduction)).toFixed(3)+" kg"])} />}
									{selectedLine&&<div className="andira-calc"><strong>{selectedLine.item} · {unitText(selectedLine.remaining,selectedUnit)} belum diterima</strong><small>{unitText(selectedLine.qty,selectedUnit)} dipesan − {decimal(String(selectedLine.used_qty))} diterima − {decimal(String(selectedLine.held_qty))} masih ditahan. {heldReceipt?"Selesaikan "+unitText(heldReceipt.unresolved,selectedUnit)+" dari penerimaan yang ditahan.":""}</small></div>}
{[
["accepted", "Diterima"],
										["held", "Ditahan"],
										["rejected", "Ditolak"],
									].map(([k, v]) => (
										<Field
											key={k+parent+links.line+links.ticket+links.hold} name={k}
											label={v+(selectedLine?" · "+selectedUnit:"")}
											type="number"
											step=".001"
											initial={k==="accepted"&&heldReceipt?String(heldReceipt.unresolved):k==="accepted"&&ticket?(Number(ticket.net_qty)-Number(ticket.deduction)).toFixed(3):"0"}/>
									))}
								</>
							)}
							{kind === "RET" && (
								<>
									<Field
										name="creditNote"
										label="Nomor nota kredit untuk retur setelah tagih"
										optional
									/>
									<Field
										name="qty"
										label={"Kuantitas retur"+(returnLine?" ("+unitLabel(returnLine.uom,masters)+")":"")}
										type="number"
										step=".001"
									/>
									<Field
										key={"allocation" + parent}
										name="allocationId"
										waiting={!parent}
										emptyHelp={
											!parent
												? "Pilih bukti penerimaan asal untuk melihat alokasi tagihan."
												: "Tidak ada alokasi invoice terposting untuk BPB ini. Lewati jika retur dilakukan sebelum penagihan."
										}
										label="Alokasi invoice untuk retur setelah tagih"
										optional
										options={data.allocations
											.filter(
												(l) =>
													String(l.receipt_id) === parent &&
													data.docs.some(
														(d) =>
															d.id === l.invoice_id && d.state === "posted",
													),
											)
											.map((l) => [
												String(l.id),
												`Invoice ${data.docs.find((d) => d.id === l.invoice_id)?.reference} · ${decimal(l.qty)}`,
											])}
									/>
								</>
							)}
						</>
					))}
				{kind === "RET" && revising && (
					<Field
						name="qty"
						label="Kuantitas retur"
						type="number"
						step=".001"
						initial={String(returned?.qty ?? "")}
					/>
				)}
				{kind !== "INS" && (
					<Field
						name="note"
						label={
							kind === "PO"
								? "Alasan pemilihan dan termin"
								: kind === "RET"
									? "Alasan retur dan referensi nota kredit"
									: "Keterangan atau alasan · "+names[kind].toLowerCase()
						}
						initial={String(revising?.note ?? "")}
					/>
				)}
			</div>
			{multi &&
				entryRows.map(({i,item,suffix,product,unit,source,manual,initialQty,initialTax,price,count,tax,origin,total,problem,old,receipt},index)=>{
 const stock=data.stock.filter(s=>String(s.item_id)===String(item));
					return (
						<fieldset className="fields purchase-lines" key={i}>
							<legend>Baris {index + 1}</legend>
							{kind === "PR" && item && (
								<output>
									Stok fisik per lokasi:{" "}
									{stock.length
										? stock
												.map((s) =>
													[s.location, decimal(s.qty), s.uom].join(" "),
												)
												.join(", ")
										: "0"}
								</output>
							)}
							{!revising &&
								(kind === "PR" ? (
									<Field
										name={`itemId${suffix}`}
										label="Barang"
										onChange={value=>{resetLine(i);setSelectedItems(prev=>({...prev,[i]:value}))}}
										options={masters.filter(m=>m.active&&m.kind==="item").map(m=>[String(m.id),m.name+" · "+unitLabel(m.uom,masters)+" · "+(m.buyPrice?money(m.buyPrice):"Minta harga Admin")])}
									/>
								) : kind === "INV" ? (
									<Field
										name={`receiptId${suffix}`} onChange={v=>{resetLine(i);setLink(suffix,v)}}
										label="Bukti penerimaan barang (BPB) untuk ditagih"
										key={vendor}
										options={receipts}
										waiting={!vendor}
										emptyHelp={
											!vendor
												? "Pilih pemasok untuk melihat penerimaan yang belum ditagih penuh."
												: "Gudang → Penerimaan barang. Pastikan BPB pemasok ini sudah diposting. Akuntansi → Invoice pemasok. Cek sisa setelah tagihan dan retur."
										}
									/>
								) : (
									<Field
										name={`lineId${suffix}`} onChange={v=>{resetLine(i);setLink(suffix,v)}}
										key={parent}
										label="Baris sumber"
										waiting={!parent}
										emptyHelp={
											!parent
												? kind === "QUOTE"
													? "Pilih RFQ (permintaan penawaran) untuk melihat barang yang diminta."
													: "Pilih penawaran pemasok untuk menampilkan barang dan harga."
												: "Dokumen sumber tidak memiliki baris. Periksa rincian dokumen yang dipilih."
										}
										options={lineOptions}
									/>
								))}
							
 <Field name={`qty${suffix}`} label={"Kuantitas"+(product?" · "+unit:"")} type="number" step=".001"
 key={"qty"+item+links[suffix]+parent+vendor} initial={initialQty} onChange={v=>setAmount(i+":qty",v)}/>
 {source&&<>
 {manual?<Field name={`price${suffix}`} label={"Harga sesuai dokumen per "+unit+" (Rp)"} type="number" step=".01" initial={price} onChange={v=>setAmount(i+":price",v)}/>:
 <Automatic id={"price-"+i} name={"price"+suffix} label={"Harga per "+unit+" (Rp)"} value={source} display={money(source)} help={old?"Harga pada dokumen yang direvisi":origin}/>}
 {kind==="PR"&&product?.buyRateId&&!old&&<input type="hidden" name={"rateId"+suffix} value={product.buyRateId}/>}
 {(kind==="INV"||kind==="QUOTE")&&<label className="price-diff"><input type="checkbox" checked={manual} onChange={e=>{setAmount(i+":manual",e.target.checked?"yes":"no");setAmount(i+":price",source)}}/> Harga pada {kind==="INV"?"invoice":"penawaran"} pemasok berbeda</label>}
 </>}
 {kind==="INV"&&<Field name={"tax"+suffix} label="Pajak masukan baris (Rp)" type="number" step=".01" key={"tax"+links[suffix]+vendor} initial={initialTax} onChange={v=>setAmount(i+":tax",v)}/>}
 {problem?<p role="alert" className="field-error">{problem}</p>:product&&source&&<div className="andira-calc" aria-live="polite">
 <div className="calc-values"><div><span>{product.name} · Baris {index+1}</span><strong>{count&&price?unitText(count,unit)+" × "+money(price):"Lengkapi jumlah dan harga"}</strong></div>
 {kind==="INV"&&<div><span>Pajak masukan</span><strong>{money(tax||"0")}</strong></div>}
 <div><span>Total baris {index+1}</span><strong>{count&&price?money(fixed(total)):"—"}</strong></div></div>
 {kind==="PO"&&!old&&<small>Batas pesanan {unitText(initialQty,unit)}. Mengikuti jumlah terendah yang masih tersedia pada penawaran dan permintaan awal.</small>}
 {receipt&&<small>Belum ditagih = diterima ({decimal(String(receipt.accepted))}) − sudah ditagih ({decimal(String(receipt.billed))}) − retur sebelum ditagih ({decimal(String(receipt.returned_unbilled))}) = {unitText(receipt.unbilled,unit)}.</small>}
 {manual&&<small>Cocokkan harga dengan dokumen pemasok. Nilai awal {money(source)} per {unit}.</small>}
 </div>}
 {!revising && ids.length > 1 && (
								<button
									type="button"
									className="fold-form" onClick={() => {resetLine(i);setIds(ids.filter((v) => v !== i));setLink("."+i,""); setSelectedItems(s=>({...s,[i]:""}));}}
								>
									Hapus baris {index + 1}
								</button>
							)}
						</fieldset>
					);
				})}
			{multi&&<div className="andira-calc" aria-live="polite"><div className="calc-values"><div><span>Total dokumen · {ids.length} baris{kind==="INV"?" termasuk pajak masukan":""}</span><strong>{!invalid&&entryRows.every(r=>r.count&&r.price)?money(fixed(grandTotal)):"Lengkapi setiap baris"}</strong></div></div></div>}
{multi && !revising && (
				<button
					type="button"
					className="add-row" onClick={() => setIds([...ids, Math.max(...ids) + 1])}
				>
					Tambah baris
				</button>
			)}
			{missing && (
				<p className="choice-summary" role="status">
					Lengkapi sumber pada kolom wajib sebelum menyimpan.
				</p>
			)}
			<div className="assisted-actions">{!missing&&!invalid && <ReviewFields />}
			<button type="submit" disabled={!!missing||!!invalid}>
				{revising
					? revising.state === "submitted"
						? "Simpan perubahan pengajuan"
						: "Ajukan ulang"
					: kind === "INS"
						? "Sahkan tiket"
						: kind === "BUD"
							? "Simpan plafon"
							: `Simpan ${names[kind].toLowerCase()}`}
			</button></div>
		</form>
	);
}
export function PurchaseWorkspace({
	user,
	masters,
}: {
	user: User;
	masters: Master[];
}) {
	const [data, setData] = useState<Report>(),
		[detail, setDetail] = useState<Detail>(),
		[kind, setKind] = useState(() => {
			const requested =
				new URLSearchParams(location.search).get("create") ?? "";
			return Object.hasOwn(rights, requested) &&
				user.permissions.includes(rights[requested])
				? requested
				: "";
		}),
		[error, setError] = useState(""),
		[message, setMessage] = useState(""),
		[busy, setBusy] = useState(false),
		[reload, setReload] = useState(0);
	const [review,setReview]=useState("");
const selected = new URLSearchParams(location.search).get("purchaseId");
	// biome-ignore lint/correctness/useExhaustiveDependencies: Reload after a successful mutation or a change of unit.
	useEffect(() => {
		let live = true;
		async function load() {
			const [r, d] = await Promise.all([
				api<Report>("purchase"),
				selected
					? api<Detail>(`purchase/documents/${encodeURIComponent(selected)}`)
					: Promise.resolve(undefined),
			]);
			if (live) {
				setData(r);
				setDetail(d);
			}
		}
		void load().catch((e) => {
			if (live) setError(e.message);
		});
		return () => {
			live = false;
		};
	}, [selected, reload, user.unit]);
	async function save(
		path: string,
		values: Record<string, unknown>,
		v?: number,
	) {
		if (busy) return;
		setError("");
		setMessage("");
		setBusy(true);
		try {
			const r = await api<{ id?: number }>(
				`purchase/${path}`,
				"POST",
				values,
				v,
				path.endsWith("/post") ? `purchase-${selected}-${v}` : undefined,
			);
			if (!selected && r.id && kind !== "INS") {
				location.assign(href(r.id));
				return;
			}
			setMessage(values.ticket?"Tiket tersimpan · "+String(values.ticket):"Perubahan tersimpan.");
			setReload((n) => n + 1);
			setKind("");
		} catch (e) {
			setError(e instanceof Error ? e.message : "Permintaan gagal.");
		} finally {
			setBusy(false);
		}
	}
	const allowed = (p: string) => user.permissions.includes(p),
		d = detail?.document;
	return (
		<>
			<div role="alert">
				<ErrorHelp message={error} />
			</div>
			{busy?<p role="status" className="save-progress">Menyimpan dokumen…</p>:<output>{message}</output>}
			{!data ? (
				error ? (
					<a href="/workspace?view=purchase">Kembali ke pengadaan</a>
				) : (
					<Loading label="Memuat pengadaan" />
				)
			) : (
				<fieldset disabled={busy} className="content">
					{selected ? (
						d &&
						detail && (
							<>
								<a href="/workspace?view=purchase">Kembali ke pengadaan</a>
								<section className="record-detail">
									<h2>
										<Reference value={d.reference} />
									</h2>
									<p>
										<span className="state-pill" data-state={d.state}>
											{states[String(d.state)] ?? d.state}
										</span>{" "}
										· Versi {d.version}
									</p>
									<dl>
										<div>
											<dt>Jenis dokumen</dt>
											<dd>{names[String(d.kind)] ?? d.kind}</dd>
										</div>
										<div>
											<dt>Kode asli</dt>
											<dd>{d.reference}</dd>
										</div>
										<div>
											<dt>Tanggal dokumen</dt>
											<dd>{d.business_date}</dd>
										</div>
										{d.vendor_id && (
											<div>
												<dt>Pemasok</dt>
												<dd>
													{masters.find((m) => m.id === d.vendor_id)?.name ??
														"—"}
												</dd>
											</div>
										)}
										{d.due_date && (
											<div>
												<dt>
													{d.kind === "INV" ? "Jatuh tempo" : "Target tanggal"}
												</dt>
												<dd>{String(d.due_date).slice(0, 10)}</dd>
											</div>
										)}
									</dl>
									<p>{d.note}</p>
									{d.parent_id && (
										<a href={href(d.parent_id)}>Buka dokumen sumber</a>
									)}
									<Table
										title="Baris dokumen"
										rows={data.lines.filter((l) => l.doc_id === d.id).map(l=>({...l,uom:unitLabel(l.uom,masters),subtotal:lineValue(l),price:money(String(l.price))}))}
										cols={[
											["item", "Barang"],
											["qty", "Kuantitas"],
											["uom", "Satuan"],
											["price", "Harga (Rp)"],
											["subtotal","Total (Rp)"],["remaining", remainder(String(d.kind))],
										]}
									/>
									{["PR","PO","QUOTE"].includes(String(d.kind))&&<div className="andira-calc"><strong>Total dokumen {money(fixed(data.lines.filter(l=>l.doc_id===d.id).reduce((sum,l)=>sum+purchaseTotal(l.qty,l.price),0n)))}</strong><small>{remainingHelp(String(d.kind))}</small></div>}
{d.kind === "BPB" && (<> <p>Belum ditagih = diterima − sudah ditagih − retur sebelum penagihan.</p>
<Table
											title="Penerimaan per lot"
											rows={data.receipts.filter((r) => r.doc_id === d.id).map(r=>({...r,uom:unitLabel(data.lines.find(l=>l.id===r.po_line)?.uom,masters)}))}
											cols={[
												["lot", "Lot"],
												["uom","Satuan"],["accepted", "Diterima"],["billed","Sudah ditagih"],["returned_unbilled","Retur sebelum tagih"],
["held", "Ditahan"],
												["rejected", "Ditolak"],
												["accrual", "Akrual (Rp)"],
												["unbilled", "Belum ditagih"],
											]}
										/></>
									)}
									{d.kind === "INV" && (
										<Table
											title="Alokasi tagihan"
											rows={data.allocations
												.filter((r) => r.invoice_id === d.id)
												.map((r) => {
													const bp = data.receipts.find(
														(b) => b.doc_id === r.receipt_id,
													);
													return {
														...r,
														source: bp?.reference ?? "",subtotal:lineValue(r),uom:unitLabel(data.lines.find(l=>l.id===bp?.po_line)?.uom,masters),
														order_price:
															data.lines.find((l) => l.id === bp?.po_line)
																?.price ?? "",
													};
												})}
											cols={[
												["source", "BPB"],
												["qty", "Ditagih"],["uom","Satuan"],
												["order_price", "Harga pesanan"],
												["price", "Harga invoice"],
												["tax", "Pajak (Rp)"],["subtotal","Total termasuk pajak"],
											]}
										/>
									)}
									{detail.returned && (
										<Table
											title="Dokumen yang dikembalikan"
											rows={[detail.returned]}
											cols={[
												["receipt", "BPB asal"],
												["item", "Barang"],
												["qty", "Kuantitas retur"],
												["uom", "Satuan"],
												["invoice", "Invoice asal"],
												["credit_note", "Nota kredit pemasok"],
											]}
										/>
									)}
									{["PR", "PO", "INV", "RET"].includes(String(d.kind)) &&
										["submitted", "returned"].includes(String(d.state)) &&
										d.created_by === user.id && (
											<details className="action-form">
												<summary>Ubah pengajuan</summary>
												<Editor
													kind={String(d.kind)}
													data={data}
													masters={masters}
													save={save}
													key={String(d.id) + "-" + d.version}
													revising={d}
													returned={detail.returned}
												/>
											</details>
										)}
									{((d.state === "submitted" &&
										["PR", "PO", "INV", "RET"].includes(String(d.kind))) ||
										(d.state === "approved" &&
											["INV", "RET"].includes(String(d.kind)))) &&
										allowed("approve") &&
										d.created_by !== user.id && (
											<form
												onSubmit={(e) => {
													e.preventDefault();
													const v = new FormData(e.currentTarget);
													void save(
														`documents/${d.id}/${v.get("decision")}`,
														{
															note: v.get("note"),
															acceptVariance: v.get("acceptVariance") === "yes",
														},
														Number(d.version),
													);
												}}
											>
												<Field
													name="decision"
													label="Keputusan" onChange={setReview}
													options={
														d.state === "approved"
															? [["return", "Kembalikan untuk revisi"]]
															: [
																	["approve", "Setujui"],
																	["return", "Kembalikan untuk revisi"],
																]
													}
												/>
												<Field
													name="note"
													key={review} initial={review==="return"?"Perlu revisi":review==="approve"?"Setuju":undefined} label="Catatan keputusan" customOptions={review==="return"?["Perlu revisi","Data tidak sesuai","Bukti tidak lengkap"]:["Setuju","Sesuai dokumen sumber","Selisih telah diperiksa"]}
												/>
												{d.kind === "INV" && (
													<Field
														name="acceptVariance"
														label="Persetujuan selisih harga atau pajak"
														options={[
															["no", "Tidak ada selisih atau pajak"],
															["yes", "Selisih atau pajak telah diperiksa"],
														]}
														initial="no"
													/>
												)}
												<button type="submit">Simpan keputusan</button>
											</form>
										)}
									{d.kind === "PO" &&
										d.state === "approved" &&
										allowed("buy") && (
											<button
												type="button"
												onClick={() =>
													save(`documents/${d.id}/send`, {}, Number(d.version))
												}
											>
												Catat pengiriman pesanan (PO)
											</button>
										)}
									{((d.kind === "BPB" &&
										d.state === "submitted" &&
										allowed("write")) ||
										(["INV", "RET"].includes(String(d.kind)) &&
											d.state === "approved" &&
											allowed("post"))) && (
										<button
											type="button"
											onClick={() =>
												save(
													`${paths[String(d.kind)]}/${d.id}/post`,
													{},
													Number(d.version),
												)
											}
										>
											Konfirmasi posting
										</button>
									)}
								</section>
								<section>
									<h2>Jurnal dokumen</h2>
									<Table
										title="Jurnal dokumen"
										rows={detail.journal}
										cols={[
											["id", "Jurnal"],
											["code", "Akun"],
											["name", "Nama"],
											["debit", "Debit (Rp)"],
											["credit", "Kredit (Rp)"],
										]}
									/>
								</section>
								<section>
									<h2>Riwayat</h2>
									<Table
										title="Riwayat dokumen"
										rows={detail.history.map((h) => ({
											...h,
											note: historyNote(h),
										}))}
										cols={[
											["version", "Versi"],
											["action", "Tindakan"],
											["actor", "Pengguna"],
											["note", "Keterangan"],
										]}
									/>
								</section>
							</>
						)
					) : (
						<>
							{Object.keys(names).some((k) => allowed(rights[k])) && (
								<section>
									<h2>Buat dokumen</h2>
									{user.permissions.includes("write") && (
										<a href="/workspace?view=support&kind=ppe">
											Proses barang keluar untuk penyerahan APD
										</a>
									)}
									<Field
										name="kind"
										label="Jenis dokumen"
										value={kind}
										onChange={(value) => {
											setKind(value);
											const url = new URL(location.href);
											url.hash = "";
											if (value) url.searchParams.set("create", value);
											else url.searchParams.delete("create");
											history.replaceState(history.state, "", url);
											window.dispatchEvent(new Event("andira:navigate"));
										}}
										options={Object.entries(names).filter(([k]) =>
											allowed(rights[k]),
										)}
									/>
									{kind && (
										<Editor
											key={kind}
											kind={kind}
											data={data}
											masters={masters}
											save={save}
										/>
									)}
								</section>
							)}
							<section
								className="purchase-register"
								id="dokumen-beli"
								tabIndex={-1}
								ref={focusSection}
							>
								<h2>Dokumen unit {user.unit}</h2>
								<Table
									title={`Dokumen unit ${user.unit}`}
									rows={data.docs}
									links
									cols={[
										["reference", "Referensi"],
										["kind", "Jenis"],
										["date", "Tanggal"],
										["state", "Status"],
									]}
								/>
							</section>
							<section id="sisa-po" tabIndex={-1} ref={focusSection}>
								<h2>Sisa penerimaan PO</h2><p>{remainingHelp("PO")}</p>
								<Table
									title="Sisa penerimaan PO"
									rows={data.lines
										.filter(
											(l) =>
												l.kind === "PO" &&
												data.docs.some(
													(d) =>
														d.id === l.doc_id &&
														["approved", "sent"].includes(String(d.state)),
												),
										)
										.map((l) => ({
											...l,
											reference:
												data.docs.find((d) => d.id === l.doc_id)?.reference ??
												"",
											id: l.doc_id,uom:unitLabel(l.uom,masters),
										}))}
									links
									cols={[
										["reference", "Pesanan beli"],
										["item", "Barang"],
										["qty", "Dipesan"],["uom","Satuan"],
										["used_qty", "Diterima"],
										["held_qty", "Ditahan"],
										["remaining", "Belum diterima"],
									]}
								/>
							</section>
							<section id="saldo-bpb" tabIndex={-1} ref={focusSection}>
								<h2>Saldo BPB</h2>
								<Table
									title="Saldo BPB"
									rows={data.receipts.filter((r) =>
										data.docs.some(
											(d) => d.id === r.doc_id && d.state === "posted",
										),
									)}
									links
									cols={[
										["reference", "Bukti terima"],
										["lot", "Lot"],
										["accepted", "Diterima"],
										["unresolved", "Masih ditahan"],
										["billed", "Ditagih"],
										["returned_unbilled", "Retur sebelum tagih"],
										["unbilled", "Kuantitas belum ditagih"],
										["unbilled_amount", "GRNI (Rp)"],
									]}
								/>
							</section>
							<section id="utang" tabIndex={-1} ref={focusSection}>
								<h2>Umur utang pemasok</h2>
								<Table
									title="Umur utang pemasok"
									rows={data.ap}
									links
									cols={[
										["reference", "Invoice"],
										["vendor", "Pemasok"],
										["due_date", "Jatuh tempo"],
										["overdue_days", "Hari lewat tempo"],
										["original_amount", "Tagihan (Rp)"],
										["outstanding_amount", "Sisa utang (Rp)"],
									]}
								/>
							</section>
							<section id="anggaran" tabIndex={-1} ref={focusSection}>
								<h2>Anggaran</h2>
								<Table
									title="Anggaran"
									rows={data.budgets}
									cols={[
										["center", "Pusat biaya"],
										["month_key", "Bulan"],
										["ceiling", "Plafon (Rp)"],
										["committed", "Komitmen"],
										["realized", "Realisasi"],
										["available", "Tersedia"],
									]}
								/>
							</section>
							{data.credits.length > 0 && (
								<section>
									<h2>Klaim pemasok</h2>
									<Table
										title="Klaim pemasok"
										rows={data.credits}
										cols={[
											["vendor", "Pemasok"],
											["amount", "Kredit (Rp)"],
											["outstanding", "Belum diselesaikan (Rp)"],
										]}
									/>
								</section>
							)}
						</>
					)}
				</fieldset>
			)}
		</>
	);
}
