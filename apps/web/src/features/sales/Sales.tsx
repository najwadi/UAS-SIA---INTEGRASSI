import {contractFields,contractLabel,contractPayload,percentages} from "./Contract";
import {Amounts,paymentRows,saleWarning,orderTotals} from "./Amounts";
import {fixed} from "../../app/fixed";
import {saleFields,billingOptions} from "./assistance";
import { ErrorHelp } from "../../app/ErrorHelp";
import { Reference } from "../../app/References";
import { Loading } from "../../app/Loading";
import { focusReturnList } from "../../app/TransactionTable";
import { useEffect, useState } from "react";
import {
	api,
	money,
	decimal,
	type User,
	type Master,
	type CellRow,
} from "../../app/workspace-api";
import {
	Form,
	Table,
	field,
	choose,
	onDate,
	type Field,
	type Option,
} from "../m3/Operations";
type Data = Record<string, CellRow[]>;
const today = () =>
	new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Jakarta" });
const tabs = ["Pesanan", "Pengiriman", "Invoice dan kas", "Laporan"] as const;
const areas = ["pesanan", "pengiriman", "invoice", "laporan"];
const proofColumns: [string, string][] = [
	["shipment_reference", "Surat jalan"],
	["reference", "Bukti serah terima"],
	["evidence", "Referensi bukti lapangan"],
	["recipient", "Penerima"],
	["accepted", "Diterima (kg)"],
	["disputed", "Selisih (kg)"],
];
const nextStep:Record<string,string>={
 customers:"Sales dapat memilih pelanggan ini saat membuat kontrak.",
 contracts:"Sales membuat penawaran atau langsung membuat pesanan dari kontrak ini. Stok belum dicadangkan.",
 quotes:"Sales memilih kontrak dan penawaran ini saat membuat pesanan. Kuantitas terisi dari penawaran.",
 orders:"Manajemen → Pesanan → Setujui pesanan. Persetujuan belum mengurangi stok.",
 approve:"Gudang mencadangkan stok dari lot QC. Treasury memeriksa uang muka sebelum pengiriman.",
 reserve:"Gudang memeriksa status uang muka lalu mencatat pengiriman dari reservasi ini.",
 dispatch:"Gudang mencatat serah terima. Perpindahan kendali mengikuti ketentuan kontrak.",
 delivery:"Finance memeriksa bukti penyerahan dan tagihan di Invoice dan kas.",
 invoices:"Treasury memeriksa pembayaran bank. Finance mengalokasikan dana yang sudah teridentifikasi.",
 receipts:"Jika dana belum dikenal, Treasury mengidentifikasinya. Uang muka yang sesuai membuka pengiriman. Finance mengalokasikan dana ke invoice.",
 classify:"Periksa pesanan terkait. Finance bisa mengalokasikan dana saat invoice tersedia.",
 allocate:"Periksa sisa piutang di daftar invoice dan Laporan."
};
const transactionNames: Record<string, string> = {
	customers: "Data pelanggan",
	contracts: "Kontrak penjualan",
	amend: "Revisi jumlah pesanan",
	orders: "Pesanan jual",
	approve: "Persetujuan penjualan",
	reserve: "Pencadangan stok",
	dispatch: "Pengiriman",
	delivery: "Serah terima",
	invoices: "Tagihan pelanggan",
	receipts: "Penerimaan dana",
	allocate: "Alokasi pembayaran",
};
const codes:Record<string,string>={customers:"PLG",contracts:"KON",quotes:"TWR",orders:"JUAL",approve:"ACC",reserve:"RSV",dispatch:"SJ",delivery:"BAST",invoices:"TAG",receipts:"KAS",allocate:"ALO","refund-pay":"REF",returns:"RTR"};
const number = (name: string, label: string, initial?: string): Field => ({
	...field(name, label, "number"),
	initial,
	min: 0,
});
const optional = (f: Field): Field => ({ ...f, optional: true });
export function Sales({ user, masters }: { user: User; masters: Master[] }) {
	const sourceId = new URLSearchParams(location.search).get("event");
	const sourcePath = sourceId
		? "sales?event=" + encodeURIComponent(sourceId)
		: "sales";
	const [editId, setEditId] = useState("");
	const [tab, setTab] = useState<string>(
			tabs[
				areas.indexOf(new URLSearchParams(location.search).get("area") ?? "")
			] ?? tabs[0],
		),
		[data, setData] = useState<Data>(),
		[report, setReport] = useState<Data>(),
		[day, setDay] = useState(today),
		[busy, setBusy] = useState(false),
		[error, setError] = useState(""),
		[notice, setNotice] = useState(""),
		[count, setCount] = useState(1);
	useEffect(() => {
		let live = true;
		api<Data>(sourcePath)
			.then((d) => {
				if (live) setData(d);
			})
			.catch((e) => {
				if (live) setError(e.message);
			});
		return () => {
			live = false;
		};
	}, [sourcePath]);
	useEffect(() => {
		let live = true;
		setReport(undefined);
		if (day && tab === "Laporan")
			api<Data>(`sales/reports?asOf=${day}`)
				.then((d) => {
					if (live) setReport(d);
				})
				.catch((e) => {
					if (live) setError(e.message);
				});
		return () => {
			live = false;
		};
	}, [day, tab]);
	const navigation = (
		<nav aria-label="Bagian penjualan" className="sales-tabs">
			{tabs.map((t) => (
				<button
					type="button"
					key={t}
					aria-pressed={tab === t}
					onClick={() => {
						setTab(t);
						const url = new URL(location.href);
						url.searchParams.set("area", areas[tabs.indexOf(t)]);
						history.replaceState(history.state, "", url);
						window.dispatchEvent(new Event("andira:navigate"));
						setError("");
						setNotice("");
					}}
				>
					{t}
				</button>
			))}
		</nav>
	);
	if (!data)
		return error ? (
			<p role="alert">
				<ErrorHelp message={error} />
			</p>
		) : (
			<div className="purchase">
				{user.permissions.includes("sales.read") && navigation}
				<Loading label="Memuat penjualan" />
			</div>
		);
	const sourceDoc = data.documents.find((row) => String(row.id) === sourceId);
	const sourceInvoice = data.invoices.find(
		(row) => String(row.id) === sourceId,
	);
	const d = data,
		can = (p: string) => user.permissions.includes(p);
	const invoiceLines = sourceInvoice
		? d.invoiceLines.filter((row) => row.invoice_id === sourceInvoice.id)
		: [];
	const shipmentIds = new Set(
		invoiceLines.map((row) => row.shipment_id).filter((id) => id != null),
	);
	const shipmentProofs = d.proofs.filter(
		(proof) => proof.shipment_id != null && shipmentIds.has(proof.shipment_id),
	);
	const pick = (
		name: string,
		label: string,
		key: string,
		display: (r: CellRow) => string = (r) =>
			String(r.reference ?? r.name ?? r.id),
		filter: (r: CellRow) => boolean = () => true,
	) =>
		choose(
			name,
			label,
			d[key].filter(filter).map((r): Option => [String(r.id), display(r)]),
			name.startsWith("quote")
				? "Tidak ada penawaran yang belum dipakai. Lewati bila pesanan dibuat langsung dari kontrak."
				: name === "returnId"
					? tab === "Pengiriman"
						? "Gudang belum mencatat retur fisik. Periksa bukti perpindahan kendali."
						: "Pilih retur hanya jika koreksi terkait pengembalian fisik. Untuk koreksi lain, boleh kosong."
					: name === "lineId"
						? "Cek baris pada pesanan yang dibuat Sales dan status persetujuan Manajemen."
						: undefined,
		);
	const options = (name: string, label: string, rows: Option[]) =>
		choose(name, label, rows);
	const cust = pick("customerId", "Pelanggan", "customers", (r) =>
			String(r.name),
		),
		order = pick("orderId","Pesanan penjualan","orders",r=>r.reference+" · "+d.customers.find(c=>c.id===r.customer_id)?.name+" · kurang uang muka "+money(fixed(orderTotals(d,r).due))),
		line = pick(
			"lineId",
			"Baris pesanan",
			"lines",
			(r) => `${d.orders.find(o=>o.id===r.order_id)?.reference} · ${r.item} · ${r.grade} · baris ${r.id}`,
		),
		contract = pick(
			"contractId",
			"Versi kontrak",
			"contracts",
			(r)=>contractLabel(d,masters,r),
		),
		lot = pick(
			"lotId",
			"Lot lulus uji mutu (QC)",
			"lots",
			(r) => `${r.item} · ${r.lot} · ${r.grade} · ${decimal(r.free)} kg`,
		),
		bank = pick("bankId", "Rekening perusahaan", "banks", (r) =>
			String(r.code),
		),
		fund = pick(
			"fundId",
			"Dana pelanggan",
			"funds",
			(r) => `${r.reference} · ${money(String(r.remaining))}`,
		),
		ship = pick("shipmentId", "Surat jalan", "shipments"),
		ctrl = pick("controlId", "Bukti perpindahan kendali", "controls"),
		inv = pick("invoiceId", "Invoice", "invoices"),
		ret = pick("returnId", "Retur", "returns"),
		refund = pick("refundId", "Permintaan refund", "refunds");
	const qty = number("qty", "Jumlah (kg)"),
		amt = number("amount", "Jumlah (Rp)"),
		note = field("note", "Keterangan"),
		evidence = field("evidence", "Referensi bukti"),
		reason = field("reason", "Alasan"),
		bankRef = field("bankRef", "Referensi mutasi bank"),
		dest = field("destination", "Rekening tujuan pelanggan"),
		grade = field("grade", "Grade mutu"),
		type = options("type", "Jenis dana", [
			["unknown", "Belum teridentifikasi"],
			["deposit", "Uang muka pesanan"],
			["credit", "Pembayaran pelanggan"],
		]);
	const master = (
		name: string,
		label: string,
		filter: (m: Master) => boolean,
	) =>
		choose(
			name,
			label,
			masters
				.filter((m) => m.active && filter(m))
				.map((m) => [String(m.id), m.name]),
			name === "itemId"
				? "Minta Admin memeriksa produk CPO dan PK aktif di Master data."
				: undefined,
		);
	const pending = d.orders.filter((o) => !o.approved_by),
		changes = d.lines.filter(
			(l) =>
				l.maker === user.id &&
				!l.quote_id &&
				pending.some((o) => o.id === l.order_id),
		),
		editing = changes.find((l) => String(l.id) === editId);
	const revision = (id: unknown) =>
		d.lines.find((l) => String(l.order_id) === String(id))?.revision ?? 0;
	type Values = Record<string, string>;
	const form = (
		permission: string,
		kind: string,
		title: string,
		fields: Field[],
		prepare: (v: Values) => Record<string, unknown> = (v) => v,
	) =>
		can(permission) && (
			<Form
				initialOpen={kind === "amend"}
				key={
					kind === "amend"
						? kind + editId + ":" + editing?.revision
						: kind === "approve"
							? kind + pending.map((o) => o.id + "-" + revision(o.id)).join(",")
							: kind
				}
				title={title}
 intro={kind==="contracts"?"Pilih pelanggan dan produk. Harga mengikuti Admin. Cek syarat pembayaran sebelum melanjutkan.":nextStep[kind]?"Tahap berikutnya · "+nextStep[kind]:undefined}
 groups={kind==="contracts"?{reference:"Dokumen dan pelanggan",itemId:"Produk dan harga",control:"Penyerahan dan pembayaran",estimate:"Pratinjau nilai"}:undefined}
 derive={(v,base,draft)=>kind==="contracts"?contractFields(v,base,d,masters,draft):saleFields(kind,v,base,d,user.id)}
 summary={v=><Amounts v={v} d={d} kind={kind} masters={masters}/>}
 validate={v=>saleWarning(kind,v,d)}
fields={[
					{ ...field("reference", "Nomor referensi"), auto: codes[kind]??"JUAL" },
					{...onDate("date", "Tanggal transaksi"),help:"Tanggal transaksi dalam periode akuntansi terbuka"},
					...fields,
				]}
				save={async (v) => {
					setBusy(true);
					setError("");
					setNotice("");
					try {
						await api<{ id: number }>(
							`sales/${kind}`,
							"POST",
							prepare(v),
						);
						setNotice(`${title} berhasil · ${v.reference}. ${nextStep[kind]??""}`);
						setData(await api<Data>(sourcePath));
						if (kind === "amend") setEditId("");
						return true;
					} catch (e) {
						setError((e as Error).message);
						return false;
					} finally {
						setBusy(false);
					}
				}}
			/>
		);
	const grouped = (v: Values, invoice: boolean) => ({
		reference: v.reference,
		date: v.date,
		lines: Array.from({ length: count }, (_, i) => {
			const k = v[`source${i}`];
			return invoice
				? {
						[k.startsWith("C") ? "controlId" : "lineId"]: k.slice(1),
						qty: v[`qty${i}`],
					}
				: {
						contractId: k,
						qty: v[`qty${i}`],
						quoteId: v[`quote${i}`] || undefined,
					};
		}),
	});
	const billOptions=billingOptions(d);
 const groups = (invoice: boolean) =>
		Array.from({ length: count }, (_, i) => [
			choose(
				`source${i}`,
				(invoice ? "Sumber tagihan " : "Kontrak ") + (i + 1),
				invoice ? billOptions : (contract.options ?? []),
				invoice
					? "Cek sisa penyerahan yang belum ditagih dan bukti pindah kendali. Tagihan awal hanya untuk kontrak Tagih di muka."
					: "Sales perlu mencatat versi kontrak untuk pelanggan dan produk ini.",
			),
			number(`qty${i}`, `Jumlah baris ${i + 1} (kg)`),
			...(!invoice
				? [
						optional(
							pick(
								`quote${i}`,
								`Penawaran baris ${i + 1}`,
								"quotes",
								(r) => String(r.reference)+" · "+decimal(r.qty)+" kg · sampai "+r.valid_until,
 (r) => !r.accepted_order,
							),
						),
					]
				: []),
		]).flat();
	const size = (
		<label>
			Jumlah baris dokumen{" "}
			<input
				aria-label="Jumlah baris dokumen"
				type="number"
				min={1}
				max={100}
				value={count}
				onChange={(e) =>
					setCount(
						Math.max(1, Math.min(100, Math.trunc(Number(e.target.value)) || 1)),
					)
				}
			/>
		</label>
	);
	return (
		<div className="purchase">
			{navigation}
			{error && (
				<p role="alert">
					<ErrorHelp message={error} />
				</p>
			)}
			{notice && <output>{notice}</output>}
 {busy&&<p role="status" className="save-progress">Menyimpan dan memperbarui data…</p>}
 {!sourceId&&tab!=="Laporan"&&<aside className="andira-calc task-guide">
 <strong>{tab==="Pesanan"?"Dari kontrak ke persetujuan":tab==="Pengiriman"?"Dari cadangan ke serah terima":"Dari dana masuk ke pelunasan"}</strong>
 <small>{tab==="Pesanan"?"Admin menetapkan harga. Sales membuat kontrak dan pesanan. Manajemen menyetujui setelah memeriksa total, stok, dan limit kredit.":tab==="Pengiriman"?"Gudang memilih lot QC lalu mencadangkan barang. Setelah uang muka terverifikasi, catat pengiriman dan bukti penerimaan pelanggan.":"Treasury memverifikasi mutasi bank dan mengaitkan uang muka dengan pesanan. Finance menerbitkan invoice dan mengalokasikan pembayaran. Periksa sisa piutang."}</small></aside>}
			{sourceId && (
				<section className="record-detail invoice-detail">
					<a
						href={
							sourceInvoice
								? "/workspace?view=sales&area=invoice#daftar-invoice"
								: "/workspace?view=sales"
						}
					>
						Kembali ke {sourceInvoice ? "daftar invoice" : "penjualan"}
					</a>
					<h2>Dokumen sumber</h2>
					{sourceDoc ? (
						<>
							<h3>
								<Reference value={sourceDoc.reference} />
							</h3>
							<dl>
								<div>
									<dt>Kode asli</dt>
									<dd>{sourceDoc.reference}</dd>
								</div>
								<div>
									<dt>Tanggal</dt>
									<dd>{sourceDoc.date}</dd>
								</div>
								<div>
									<dt>Jenis transaksi</dt>
									<dd>
										{sourceInvoice
											? "Invoice pelanggan"
											: (transactionNames[String(sourceDoc.kind)] ??
												sourceDoc.kind)}
									</dd>
								</div>
								{sourceInvoice && (
									<>
										<div>
											<dt>Pelanggan</dt>
											<dd>
												{d.customers.find(
													(c) => c.id === sourceInvoice.customer_id,
												)?.name ?? "—"}
											</dd>
										</div>
										<div>
											<dt>Sisa piutang (Rp)</dt>
											<dd>
												{sourceInvoice.outstanding == null
													? "—"
													: money(String(sourceInvoice.outstanding))}
											</dd>
										</div>
									</>
								)}
							</dl>
							{sourceInvoice && (
								<>
									<Table
										title="Rincian invoice"
										rows={invoiceLines.map((row) => ({
											...row,
											basis:
												row.control_id == null
													? "Tagihan sebelum serah terima"
													: row.basis_kind === "dispatch"
														? "Saat pengiriman"
														: row.basis_kind === "dispute"
															? "Penyelesaian sengketa"
															: "Saat penerimaan",
										}))}
										columns={[
											["order_reference", "Pesanan"],
											["line_id", "Baris pesanan"],
											["product", "Produk"],
											["qc_lot", "Lot hasil QC"],
											["shipment_reference", "Surat jalan"],
											["basis", "Dasar tagihan"],
											["basis_reference", "Dokumen dasar"],
											["proof_reference", "Bukti serah terima langsung"],
											["qty", "Kuantitas (kg)"],
											["net", "Dasar (Rp)"],
											["tax", "Pajak (Rp)"],
										]}
									/>
									{shipmentIds.size > 0 &&
										(shipmentProofs.length ? (
											<Table
												title="Bukti penerimaan per surat jalan"
												rows={shipmentProofs}
												columns={proofColumns}
											/>
										) : (
											<p>
												Belum ada bukti penerimaan untuk surat jalan pada
												invoice ini.
											</p>
										))}
								</>
							)}
						</>
					) : (
						<p>Dokumen tidak ditemukan di unit aktif.</p>
					)}
				</section>
			)}
			<fieldset disabled={busy} className="content">
				{tab === tabs[0] && (
					<>
						{form("approve", "customers", "Daftarkan pelanggan", [
							field("name", "Nama pelanggan"),
							number("limit", "Limit kredit (Rp)"),
							dest,
						])}
						{form("sales.write", "contracts", "Catat versi kontrak", [
							cust,
 {...options("version","Versi kontrak",[]),initial:"1"},
 master("itemId","Produk",m=>["CPO","PK"].includes(m.code)),
 number("price","Harga per kg (Rp)"),
 number("taxRate","Pajak kontrak"),
 grade,
 options("control","Kendali berpindah saat",[
 ["delivery","Serah terima pelanggan"],
 ["dispatch","Barang keluar dari gudang"]
 ]),
 options("right","Hak tagih",[
 ["conditional","Bersyarat sesuai kontrak"],
 ["unconditional","Tanpa syarat"],
 ["advance","Tagih di muka"]
 ]),
 {...optional(field("deliveryPlace","Kota penyerahan")),example:"Contoh Palembang"},
 number("termDays","Termin (hari)","30"),
 {...options("depositMode","Ketentuan uang muka",[
 ...percentages.map((p):Option=>[p,p+"% dari total termasuk pajak"]),
 ["fixed","Nominal tetap sesuai kontrak"],["none","Tanpa uang muka · pembayaran tempo"]
 ]),initial:"30"},
 number("deposit","Uang muka wajib (Rp)"),
 {...optional(number("estimate","Simulasi jumlah (kg)","1000")),min:0.001,step:"0.001",help:"Untuk melihat perkiraan tagihan. Jumlah pesanan sebenarnya diisi saat membuat pesanan."},
 ],v=>contractPayload(v,d,masters))}
						{form("sales.write", "quotes", "Buat penawaran", [
							contract,
							qty,
							onDate("validUntil", "Berlaku sampai"),
						])}
						{can("sales.write") && size}
						{form(
							"sales.write",
							"orders",
							"Buat pesanan penjualan",
							groups(false),
							(v) => grouped(v, false),
						)}
						{can("sales.write") && (
							<>
								<label>
									Ubah jumlah pesanan
									<select
										disabled={!changes.length}
										value={editing ? editId : ""}
										onChange={(e) => setEditId(e.target.value)}
									>
										<option value="">Pilih baris pesanan langsung</option>
										{changes.map((l) => (
											<option value={String(l.id)} key={String(l.id)}>
												{String(
													pending.find((o) => o.id === l.order_id)?.reference,
												)}{" "}
												· {String(l.item)} · #{String(l.id)} · {String(l.qty)}{" "}
												kg
											</option>
										))}
									</select>
								</label>
								<p className="form-note">
									Hanya pesanan Anda yang belum disetujui. Jumlah dari penawaran
									tetap mengikuti dokumen asal.
								</p>
								{editing &&
									form(
										"sales.write",
										"amend",
										"Ubah jumlah · " + editing.item,
										[
											number("qty", "Jumlah baru (kg)", String(editing.qty)),
											note,
										],
										(v) => ({
											...v,
											orderId: editing.order_id,
											lineId: editing.id,
											revision: revision(editing.order_id),
										}),
									)}
							</>
						)}
						{form(
							"approve",
							"approve",
							"Setujui pesanan",
							[
								{
									...pick(
										"orderId",
										"Pesanan penjualan",
										"orders",
										(o) =>
											o.reference +
											" · " +
											d.lines
												.filter((l) => l.order_id === o.id)
												.map((l) => l.item + " " + l.qty + " kg")
												.join(", "),
										(o) => !o.approved_by && o.actor_id !== user.id,
									),
									initial: sourceId ?? undefined,
								},
							],
							(v) => ({ ...v, revision: revision(v.orderId) }),
						)}
						{form("approve", "cancel", "Batalkan sisa pesanan", [line, note])}
						<Table title="Status pesanan dan uang muka" rows={paymentRows(d)} columns={[["reference","Pesanan"],["customer","Pelanggan"],["total","Total termasuk pajak"],["needed","Uang muka wajib"],["paid","Terverifikasi"],["due","Masih kurang"],["progress","Status uang muka"]]}/>
 <Table title="Hasil pemeriksaan saat persetujuan"
							rows={d.checks}
							columns={[
								["order_id", "Pesanan jual"],
								["line_id", "Baris"],
								["available_qty", "Tersedia (kg)"],
								["uncovered_qty", "Belum terpenuhi (kg)"],
								["exposure", "Kredit terpakai (Rp)"],
								["credit_limit", "Limit (Rp)"],
							]}
						/>
						<Table
							title="Eksposur kredit"
							rows={d.customers}
							columns={[
								["name", "Pelanggan"],
								["credit_limit", "Limit (Rp)"],
								["exposure", "Terpakai (Rp)"],
							]}
						/>
						<Table
							title="Stok tersedia untuk dijual"
							rows={d.lots}
							columns={[
								["item", "Produk"],
								["grade", "Grade"],
								["lot", "Lot"],
								["location", "Gudang"],
								["free", "Tersedia (kg)"],
							]}
						/>
					</>
				)}
				{tab === tabs[1] && (
					<>
						{form("write", "reserve", "Cadangkan stok", [line, lot, qty])}
						{form("write", "dispatch", "Catat pengiriman", [
							pick(
								"reservationId",
								"Reservasi",
								"reservations",
								(r) => `${r.reference} · ${r.lot} · ${decimal(r.remaining)} kg`,
								(r) => Number(r.remaining) > 0,
							),
							qty,
							field("vehicle", "Kendaraan"),
							evidence,
						])}
						{form("write", "delivery", "Catat serah terima", [
							ship,
							number("qty", "Diterima (kg)"),
							number("disputed", "Disengketakan (kg)", "0"),
							field("recipient", "Penerima"),
							field("quality", "Kondisi mutu"),
							evidence,
						])}
						{form("approve", "dispute", "Selesaikan sengketa", [
							ship,
							qty,
							options("decision", "Keputusan", [
								["accept", "Diterima"],
								["quarantine", "Kembali ke karantina"],
								["loss", "Catat kehilangan"],
							]),
							note,
						])}
						{form("write", "returns", "Terima retur fisik", [
							ctrl,
							qty,
							note,
							evidence,
						])}
						{form("inspect", "return-qc", "Periksa mutu retur", [
							ret,
							qty,
							options("decision", "Hasil pemeriksaan", [
								["release", "Rilis"],
								["downgrade", "Turun mutu"],
								["scrap", "Afkir"],
							]),
							field("result", "Hasil uji"),
							optional(grade),
							optional(
								master(
									"locationId",
									"Gudang hasil rilis",
									(m) =>
										m.kind === "location" &&
										!["KAR", "ULANG", "TRANSIT", "RET-Q"].includes(m.code),
								),
							),
						])}
						<Table
							title="Bukti penerimaan"
							rows={d.proofs}
							columns={proofColumns}
						/>
						<Table
							title="Pengiriman per surat jalan"
							rows={d.shipments}
							columns={[
								["reference", "Surat jalan"],
								["qty", "Dikirim (kg)"],
								["pending", "Menunggu serah (kg)"],
								["disputed", "Sengketa (kg)"],
							]}
						/>
					</>
				)}
				{tab === tabs[2] && (
					<>
						{can("finance.write") && size}
						{form(
							"finance.write",
							"invoices",
							"Terbitkan invoice",
							groups(true),
							(v) => grouped(v, true),
						)}
						{form(
							"finance.reconcile",
							"receipts",
							"Verifikasi penerimaan bank",
							[
								bank,
								bankRef,
								amt,
								evidence,
								type,
								optional(cust),
								optional(order),
							],
						)}
						{form("finance.reconcile", "classify", "Identifikasi dana", [
							fund,
							amt,
							cust,
							options("type", "Klasifikasi", [
								["credit", "Pembayaran pelanggan"],
								["deposit", "Uang muka pesanan"],
							]),
							optional(order),
							evidence,
						])}
						{form("finance.write", "allocate", "Alokasikan pembayaran", [
							fund,
							inv,
							amt,
						])}
						{form("approve", "reverse", "Balikkan alokasi", [
							pick("allocationId", "Alokasi", "allocations"),
							reason,
						])}
						{form("finance.write", "credit-notes", "Ajukan nota kredit", [
							pick(
								"invoiceLineId",
								"Baris invoice",
								"invoiceLines",
								(r) => `${d.invoices.find(i=>i.id===r.invoice_id)?.reference} · ${r.product} · ${r.basis_reference??r.order_reference} · baris ${r.id}`, r=>Number(r.net)>Number(r.credited_net),
							),
							optional(ret),
							number("net", "Nilai koreksi sebelum pajak (Rp)"),
							reason,
						])}
						{form("approve", "credit-approve", "Setujui nota kredit", [
							pick("noteId", "Nota kredit", "credits"),
						])}
						{form("finance.write", "refund-requests", "Ajukan refund", [
							fund,
							bank,
							amt,
							reason,
						])}
						{form("approve", "refund-approve", "Setujui refund", [refund])}
						{form(
							"finance.reconcile",
							"refund-pay",
							"Verifikasi pembayaran refund",
							[refund, bankRef, dest, evidence],
						)}
						<div id="daftar-invoice" tabIndex={-1} ref={focusReturnList}>
							<Table
								links={(r) => [
									[
										`/workspace?view=sales&area=invoice&event=${r.id}`,
										"Buka invoice",
									],
								]}
								title="Invoice pelanggan"
								rows={d.invoices}
								columns={[
									["reference", "Invoice"],
									["net", "Dasar (Rp)"],
									["tax", "Pajak (Rp)"],
									["outstanding", "Sisa piutang (Rp)"],
								]}
							/>
						</div>
					</>
				)}
				{tab === tabs[3] && (
					<>
						<label>
							Saldo per tanggal{" "}
							<input
								type="date"
								value={day}
								onChange={(e) => setDay(e.target.value)}
							/>
						</label>
						{report ? (
							<>
								<Table
									title="Umur piutang"
									rows={report.aging}
									columns={[
										["reference", "Invoice"],
										["customer", "Pelanggan"],
										["due", "Jatuh tempo"],
										["outstanding", "Sisa (Rp)"],
										["days_overdue", "Lewat tempo (hari)"],
									]}
								/>
								<Table
									title="Pemenuhan pesanan"
									rows={report.fulfillment}
									columns={[
										["reference", "Pesanan"],
										["item", "Produk"],
										["qty", "Dipesan"],
										["reserved", "Dicadangkan"],
										["pending_delivery", "Dalam kiriman"],
										["disputed", "Sengketa"],
										["controlled", "Diserahkan"],
										["cancelled", "Dibatalkan"],
									]}
								/>
								<Table
									title="Saldo dana pelanggan"
									rows={report.funds}
									columns={[
										["customer", "Pelanggan"],
										["kind", "Jenis"],
										["balance", "Saldo (Rp)"],
									]}
								/>
								<Table
									title="Penerimaan dan refund bank"
									rows={report.cash}
									columns={[
										["date", "Tanggal"],
										["reference", "Referensi bank"],
										["bank", "Bank"],
										["direction", "Arah"],
										["amount", "Nilai (Rp)"],
									]}
								/>
								<Table
									title="Jurnal penjualan dan bank"
									rows={report.ledger}
									columns={[
										["code", "Akun"],
										["name", "Nama"],
										["debit", "Debit (Rp)"],
										["credit", "Kredit (Rp)"],
									]}
								/>
							</>
						) : day ? (
							!error && <Loading label="Memuat laporan penjualan" />
						) : (
							<p>Pilih tanggal laporan.</p>
						)}
					</>
				)}
			</fieldset>
		</div>
	);
}

