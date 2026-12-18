import type { CellRow as Row } from "./workspace-api";
import {
	amount,
	browse as go,
	budgetPanel,
	date,
	fixed,
	kg,
	line,
	priorities,
	qty,
	read,
	register,
	rows,
	rupiah,
	stat,
	states,
	status,
	sum,
	to,
	unique,
	weight,
	type Board,
	type Panel,
} from "./dashboard-model";

const lotURL = (lot: Row[string]) =>
	to("stock&lot=" + encodeURIComponent(String(lot)));
const purchaseURL = (id: Row[string]) => to("purchase&purchaseId=" + id);
const names: Record<string, string> = {
	RFQ: "Permintaan penawaran",
	QUOTE: "Penawaran pemasok",
	PR: "Permintaan pembelian",
	PO: "Pesanan pembelian",
	BPB: "Penerimaan barang",
	INV: "Invoice pemasok",
	RET: "Retur pemasok",
};
export async function buying(warehouse: boolean): Promise<Board> {
	const { docs, lines, receipts, budgets, ap } = await read("purchase");
	const find = (kind: string) => docs.filter((r) => r.kind === kind);
	const po = find("PO"),
		bpb = find("BPB");
	const issued = new Set(
		po
			.filter((d) => ["approved", "sent"].includes(String(d.state)))
			.map((r) => r.id),
	);
	const pending = lines.filter(
		(l) => l.kind === "PO" && issued.has(l.doc_id) && Number(l.remaining) > 0,
	);
	const returned = docs.filter((r) => r.state === "returned");
	const remaining = unique(pending, "doc_id");
	const log: Panel = {
		title: warehouse ? "Dokumen gudang" : "Dokumen pembelian",
		link: register("purchase#dokumen-beli"),
		lines: priorities(
			docs
				.filter((r) =>
					(warehouse
						? ["BPB", "PR", "RET"]
						: ["PR", "RFQ", "QUOTE", "PO"]
					).includes(String(r.kind)),
				)
				.map((r) =>
					line(
						r.reference,
						names[String(r.kind)] + " · " + date(r.date, true),
						status(r),
						purchaseURL(r.id),
						r.state === "returned",
					),
				),
		),
		empty: warehouse
			? "Belum ada penerimaan atau retur. Mulai dari pesanan yang sudah dikirim."
			: "Belum ada permintaan atau penawaran.",
	};
	const deliveries: Panel = {
		title: "Sisa penerimaan PO",
		link: register("purchase#sisa-po"),
		lines: pending.map((l) =>
			line(
				docs.find((r) => r.id === l.doc_id)?.reference,
				l.item + " · Dipesan " + qty(l.qty) + " " + l.uom,
				qty(l.remaining) + " " + l.uom,
				purchaseURL(l.doc_id),
				true,
			),
		),
		empty: "Tidak ada pesanan yang masih menunggu penerimaan.",
	};
	if (warehouse) {
		const stock = (await rows("inventory/balances")).filter(
			(r) => Number(r.qty) !== 0,
		);
		const posted = receipts.filter((r) =>
			bpb.some((d) => d.id === r.doc_id && d.state === "posted"),
		);
		return {
			action: go("Terima barang", "purchase&create=BPB"),
			metrics: [
				stat(
					"Sisa pesanan",
					remaining,
					"Belum diterima penuh",
					"purchase",
					to("purchase#sisa-po"),
				),
				stat(
					"Bukti penerimaan",
					bpb.length,
					bpb.filter((r) => r.state === "posted").length + " terposting",
					"documents",
					to("purchase#saldo-bpb"),
				),
				stat(
					"Item ditahan",
					posted.filter((r) => Number(r.unresolved) > 0).length,
					"Perlu penyelesaian",
					"support",
					to("purchase#saldo-bpb"),
				),
				stat(
					"Nilai persediaan",
					rupiah(stock, "amount"),
					stock.length + " saldo lot aktif",
					"stock",
					to("stock"),
				),
			],
			flow: [
				go("Ajukan pembelian", "purchase&create=PR"),
				go("Terima barang", "purchase&create=BPB"),
				go("Periksa stok", "stock"),
				go("Retur", "purchase&create=RET"),
			],
			panels: [
				{
					title: "Persediaan per lot",
					link: go("Semua stok", "stock"),
					lines: stock.map((r) =>
						line(
							r.item,
							r.lot + " · " + r.location,
							qty(r.qty) + " " + String(r.uom ?? "").toLowerCase(),
							lotURL(r.lot),
						),
					),
					empty: "Belum ada lot bersaldo di unit ini.",
				},
				deliveries,
				log,
			],
		};
	}
	const pr = find("PR").filter((d) => d.state === "approved");
	const open = pr.filter(
		(r) => !docs.some((d) => d.kind === "RFQ" && d.parent_id === r.id),
	);
	const statusCounts: Record<string, number> = {
		Terposting: 0,
		"Disetujui / Dikirim": 0,
		Diajukan: 0,
		"Draf / Revisi": 0,
	};
	for (const d of docs) {
		const s = String(d.state);
		if (s === "posted") statusCounts.Terposting++;
		else if (s === "approved" || s === "sent") statusCounts["Disetujui / Dikirim"]++;
		else if (s === "submitted") statusCounts.Diajukan++;
		else statusCounts["Draf / Revisi"]++;
	}
	const docChart: Panel = {
		title: "Status dokumen pengadaan",
		link: register("purchase#dokumen-beli"),
		lines: [],
		chart: docs.length
			? {
					variant: "donut",
					subtitle: "Sebaran status seluruh dokumen pengadaan di unit",
					centerLabel: "Total dokumen",
					centerValue: String(docs.length),
					segments: Object.entries(statusCounts)
						.filter(([, n]) => n > 0)
						.map(([label, n]) => ({ label, value: n + " dok", size: n })),
				}
			: undefined,
	};
	return {
		action: go("Minta penawaran", "purchase&create=RFQ"),
		metrics: [
			stat(
				"Siap ditawarkan",
				open.length,
				"Belum dimintakan harga",
				"documents",
				to("purchase#dokumen-beli"),
			),
			stat(
				"Penawaran masuk",
				find("QUOTE").length,
				"Dari pemasok",
				"purchase",
				to("purchase#dokumen-beli"),
			),
			stat(
				"Pesanan pembelian",
				po.length,
				remaining + " belum diterima penuh",
				"stock",
				to("purchase#sisa-po"),
			),
			stat(
				"Perlu revisi",
				returned.filter((r) => r.kind === "PO").length,
				"Pesanan dikembalikan",
				"profile",
				to("purchase#dokumen-beli"),
			),
		],
		flow: [
			go("Permintaan", "purchase#dokumen-beli"),
			go("Minta harga", "purchase&create=RFQ"),
			go("Penawaran", "purchase&create=QUOTE"),
			go("Buat pesanan", "purchase&create=PO"),
		],
		panels: [
			budgetPanel(budgets),
			docChart,
			log,
			{
				title: "Tagihan pemasok",
				link: register("purchase#utang"),
				lines: ap.map((r) =>
					line(
						r.reference,
						r.vendor + " · Jatuh tempo " + date(r.due_date, true),
						amount(r.outstanding_amount),
						purchaseURL(r.id),
						Number(r.overdue_days) > 0,
					),
				),
			},
			deliveries,
		],
	};
}

export async function factory(inspector: boolean): Promise<Board> {
	const { batches, outputs, pools, actions, tickets } =
		await read("production");
	const quarantine = outputs.filter((r) => Number(r.remaining) > 0);
	const decisions = actions.filter((r) => r.output_id != null);
	const released = decisions.filter(
		(r) => r.kind === "release" || r.kind === "downgrade",
	);
	const history: Panel = {
		title: "Hasil pemeriksaan mutu",
		link: register("production#riwayat-produksi"),
		lines: decisions.map((r) =>
			line(
				r.product + " · " + (r.disposition_lot ?? r.quarantine_lot),
				[r.result, r.grade ? "Grade " + r.grade : null, date(r.date)]
					.filter(Boolean)
					.join(" · "),
				(states[String(r.kind)] ?? r.kind) + " · " + kg(r.quantity),
				to("production&event=" + r.id),
			),
		),
	};
	const q: Panel = {
		title: "Menunggu keputusan QC",
		link: register("production#karantina"),
		lines: quarantine.map((r) =>
			line(
				r.item + " · " + r.quarantine_lot,
				String(r.reference),
				kg(r.remaining),
				to(
					inspector
						? "production&outputId=" + r.id + "#mutu"
						: "production#karantina",
				),
				true,
			),
		),
		empty: "Tidak ada hasil produksi yang tersisa di karantina.",
	};
	const t: Panel = {
		title: "Tiket timbang",
		link: register("production#tiket"),
		lines: tickets.map((r) =>
			line(
				r.ticket,
				String(r.origin ?? "TBS"),
				kg(r.net_qty),
				to("production#tiket"),
			),
		),
	};
	const input = sum(batches, "raw_qty", 3);
	const output = (key: string) =>
		sum(
			outputs.filter((r) => r.item === key),
			"qty",
			3,
		);
	const cpoOut = output("CPO"),
		pkOut = output("PK"),
		susutOut = input > cpoOut + pkOut ? input - cpoOut - pkOut : 0n;
	const capacityChart: Panel = {
		title: "Utilisasi kapasitas (30 ton/jam efektif)",
		link: register("production#laporan-batch"),
		lines: [],
		chart: batches.length
			? {
					variant: "bars",
					subtitle: "Realisasi olah TBS terhadap kapasitas efektif shift (500 kg/menit)",
					max: 100,
					showPercent: false,
					segments: batches.slice(0, 5).map((b) => {
						const effMin = Math.max(0, Number(b.shift_minutes) - Number(b.downtime));
						const capKg = effMin * 500;
						const rawKg = Number(b.raw_qty);
						const pct = capKg > 0 ? Math.min(100, (rawKg / capKg) * 100) : 0;
						return {
							label: `${b.reference} (${b.shift_name})`,
							value: `${pct.toFixed(1).replace(".", ",")}%`,
							size: pct,
							note: `${kg(b.raw_qty)} / ${kg(capKg)} · efektif ${effMin} mnt`,
							color: pct > 90 ? "#c78524" : "#176b4a",
						};
					}),
				}
			: undefined,
	};
	const yieldChart: Panel = {
		title: "Komposisi hasil pengolahan",
		link: register("production#karantina"),
		lines: [],
		chart:
			input > 0n
				? {
						variant: "donut",
						subtitle: `Proporsi CPO, PK, dan susut terhadap ${kg(fixed(input, 3))} TBS diolah`,
						centerLabel: "TBS diolah",
						centerValue: kg(fixed(input, 3)),
						segments: [
							{ label: "CPO", value: kg(fixed(cpoOut, 3)), size: Number(cpoOut), color: "#176b4a" },
							{ label: "PK (Kernel)", value: kg(fixed(pkOut, 3)), size: Number(pkOut), color: "#c78524" },
							{ label: "Susut / ampas", value: kg(fixed(susutOut, 3)), size: Number(susutOut), color: "#6c8578" },
						],
					}
				: undefined,
	};
	const netTbs = sum(tickets, "net_qty", 3);
	const acceptedTbs = sum(tickets, "accepted", 3);
	const unripeTbs = sum(tickets, "unripe_qty", 3);
	const totalDedTbs = sum(tickets, "deduction", 3);
	const otherDedTbs = totalDedTbs > unripeTbs ? totalDedTbs - unripeTbs : 0n;
	const sortingChart: Panel = {
		title: "Mutu sortasi TBS",
		link: register("production#tiket"),
		lines: [],
		chart:
			netTbs > 0n
				? {
						variant: inspector ? "donut" : "bars",
						subtitle: `Total netto ${kg(fixed(netTbs, 3))} dari ${tickets.length} tiket timbang`,
						centerLabel: "Netto TBS",
						centerValue: kg(fixed(netTbs, 3)),
						segments: [
							{ label: "Buah diterima", value: kg(fixed(acceptedTbs, 3)), size: Number(acceptedTbs), color: "#176b4a" },
							{ label: "Buah mentah", value: kg(fixed(unripeTbs, 3)), size: Number(unripeTbs), color: "#c78524" },
							{ label: "Potongan lain", value: kg(fixed(otherDedTbs, 3)), size: Number(otherDedTbs), color: "#b83b3b" },
						],
					}
				: undefined,
	};
	if (inspector)
		return {
			action: quarantine.length
				? go(
						"Uji lot berikutnya",
						"production&outputId=" + quarantine[0].id + "#mutu",
					)
				: go("Timbang TBS", "production#timbang"),
			metrics: [
				stat(
					"Dalam karantina",
					weight(outputs, "remaining"),
					quarantine.length + " hasil menunggu QC",
					"support",
					to("production#karantina"),
				),
				stat(
					"TBS ditimbang",
					weight(tickets, "net_qty"),
					tickets.length + " tiket timbang",
					"stock",
					to("production#tiket"),
				),
				stat(
					"Hasil dirilis",
					weight(released, "quantity"),
					released.length + " keputusan rilis",
					"check",
					to("production#riwayat-produksi"),
				),
				stat(
					"Olah ulang",
					weight(
						decisions.filter((r) => r.kind === "rework"),
						"quantity",
					),
					"Disposisi hasil uji",
					"production",
					to("production#riwayat-produksi"),
				),
			],
			flow: [
				go("Penimbangan", "production#timbang"),
				go("Karantina", "production#karantina"),
				go("Uji mutu", "production#mutu"),
				go("Riwayat QC", "production#riwayat-produksi"),
			],
			panels: [
				sortingChart,
				yieldChart,
				capacityChart,
				quarantine.length ? q : history,
				t,
			],
		};
	const yieldRate = (value: bigint) =>
		input > 0n
			? qty(fixed((value * 10000n + input / 2n) / input)) + "% rendemen"
			: "Belum ada bahan";
	const products = ["CPO", "PK"].map((key) => ({
		label: key,
		size: Number(output(key)),
		value: kg(fixed(output(key), 3)),
	}));
	return {
		action: go("Kelola batch", "production#batch"),
		metrics: [
			stat(
				"TBS diolah",
				kg(fixed(input, 3)),
				batches.length + " batch produksi",
				"production",
				to("production#laporan-batch"),
			),
			...products.map((p) =>
				stat(
					"Hasil " + p.label,
					p.value,
					yieldRate(output(p.label)),
					"stock",
					to("production#karantina"),
				),
			),
			stat(
				"Dalam karantina",
				weight(quarantine, "remaining"),
				quarantine.length + " hasil menunggu QC",
				"support",
				to("production#karantina"),
			),
		],
		flow: [
			go("Buka batch", "production#batch"),
			go("Hasil olah", "production#karantina"),
			go("Tinjau biaya", "production#biaya"),
			go("Laporan batch", "production#laporan-batch"),
		],
		panels: [
			capacityChart,
			yieldChart,
			sortingChart,
			{
				title: "Batch produksi",
				link: register("production#laporan-batch"),
				lines: batches.map((r) =>
					line(
						r.reference,
						date(r.date, true) +
							" · " +
							r.shift_name +
							" · " +
							kg(r.raw_qty) +
							" TBS",
						status(r),
						to("production&day=" + r.date + "#laporan-batch"),
						r.state === "returned",
					),
				),
			},
			{
				title: "Persediaan milik perusahaan",
				link: go("Buka stok", "stock"),
				lines: pools.map((r) =>
					line(
						r.item,
						amount(r.average) + "/kg · " + amount(r.amount),
						kg(r.qty),
						to("stock"),
					),
				),
			},
		],
	};
}

export async function revenue(): Promise<Board> {
	const { invoices, orders, lots, shipments, proofs, lines } =
		await read("sales");
	const openOrders = unique(
		lines.filter(
			(r) => Number(r.qty) > Number(r.controlled) + Number(r.cancelled),
		),
		"order_id",
	);
	const outstanding = sum(invoices, "outstanding");
	const open = invoices.filter((r) => Number(r.outstanding) > 0);
	const flow = [
		go("Pesanan", "sales&area=pesanan"),
		go("Pengiriman", "sales&area=pengiriman"),
		go("Invoice dan kas", "sales&area=invoice"),
		go("Piutang", "sales&area=laporan"),
	];
	const [order, shipping, billing, report] = flow;
	const grossBilled = sum(invoices, "net") + sum(invoices, "tax");
	const collected = grossBilled > outstanding ? grossBilled - outstanding : 0n;
	const collectionChart: Panel = {
		title: "Realisasi penagihan & piutang",
		link: register("sales&area=laporan"),
		lines: [],
		chart:
			grossBilled > 0n
				? {
						variant: "donut",
						subtitle: "Total invoice (termasuk pajak) yang sudah tertagih vs sisa piutang",
						centerLabel: "Total tagihan",
						centerValue: amount(fixed(grossBilled)),
						segments: [
							{ label: "Tertagih / lunas", value: amount(fixed(collected)), size: Number(collected), color: "#176b4a" },
							{ label: "Sisa piutang", value: amount(fixed(outstanding)), size: Number(outstanding), color: "#c78524" },
						],
					}
				: undefined,
	};
	const cpoFree = sum(
		lots.filter((l) => l.item === "CPO"),
		"free",
		3,
	);
	const pkFree = sum(
		lots.filter((l) => l.item === "PK"),
		"free",
		3,
	);
	const stockChart: Panel = {
		title: "Stok siap jual per produk",
		link: go("Buka stok", "stock"),
		lines: [],
		chart:
			cpoFree + pkFree > 0n
				? {
						variant: "bars",
						subtitle: "Total lot QC bebas siap dialokasikan ke pesanan",
						segments: [
							{ label: "CPO siap jual", value: kg(fixed(cpoFree, 3)), size: Number(cpoFree), color: "#176b4a" },
							{ label: "PK siap jual", value: kg(fixed(pkFree, 3)), size: Number(pkFree), color: "#c78524" },
						],
					}
				: undefined,
	};
	return {
		action: go("Kelola pesanan", "sales&area=pesanan"),
		metrics: [
			stat(
				"Pesanan aktif",
				openOrders,
				"Dari " + orders.length + " pesanan",
				"sales",
				order[1],
			),
			stat(
				"Dalam pengiriman",
				weight(shipments, "pending"),
				shipments.length + " surat jalan",
				"truck",
				shipping[1],
			),
			stat(
				"Invoice terbit",
				rupiah(invoices, "net"),
				invoices.length + " invoice sebelum pajak",
				"documents",
				billing[1],
			),
			stat(
				"Sisa piutang",
				amount(fixed(outstanding)),
				open.length + " invoice belum lunas",
				"finance",
				report[1],
			),
		],
		flow,
		panels: [
			collectionChart,
			stockChart,
			{
				title: "Invoice pelanggan",
				link: register("sales&area=invoice"),
				lines: priorities(
					invoices.map((r) =>
						line(
							r.reference,
							Number(r.outstanding) > 0
								? "Jatuh tempo " + date(r.due, true)
								: "Nilai neto " + amount(r.net),
							Number(r.outstanding) > 0 ? amount(r.outstanding) : "Lunas",
							to("sales&area=invoice&event=" + r.id),
							Number(r.outstanding) > 0,
						),
					),
				),
			},
			{
				title: "Stok siap jual per lot QC",
				link: go("Buka stok", "stock"),
				lines: lots.map((r) =>
					line(
						r.item + " · " + r.lot,
						r.location + " · Grade " + r.grade,
						kg(r.free),
						lotURL(r.lot),
					),
				),
				empty: "Belum ada lot lulus uji mutu yang dapat dijual.",
			},
			{
				title: "Surat jalan",
				link: register("sales&area=pengiriman"),
				lines: shipments.map((r) =>
					line(
						r.reference,
						Number(r.disputed) > 0
							? "Selisih " + kg(r.disputed)
							: Number(r.pending) > 0
								? "Menunggu serah terima " + kg(r.pending)
								: "Serah terima selesai",
						kg(r.qty),
						to("sales&area=pengiriman&event=" + r.id),
						Number(r.disputed) > 0,
					),
				),
			},
			{
				title: "Bukti serah terima",
				link: register("sales&area=pengiriman"),
				empty: "Belum ada bukti serah terima.",
				lines: proofs.map((r) =>
					line(
						r.reference,
						String(r.shipment_reference),
						kg(r.accepted) + " diterima",
						to("sales&area=pengiriman&event=" + r.id),
						Number(r.disputed) > 0,
					),
				),
			},
		],
	};
}
