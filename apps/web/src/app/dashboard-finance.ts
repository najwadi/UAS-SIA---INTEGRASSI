import { journalLink } from "./destinations";
import {
	amount,
	browse as go,
	budgetPanel,
	date,
	fixed,
	kg,
	line,
	part,
	priorities,
	qty,
	read,
	register,
	rows,
	rupiah,
	stat,
	sum,
	to,
	type Board,
	type Line,
	type Panel,
} from "./dashboard-model";
import type { User, CellRow as Row } from "./workspace-api";
const bankLink = (r: Row) => to("finance&bankTxId=" + r.id + "#rekonsiliasi");
export async function treasury(): Promise<Board> {
	const { banks, statements, vouchers, attempts, liabilities } = await read("finance");
	const pending = statements.filter((s) => Number(s.clearing) !== 0);
	const unknown = attempts.filter((s) =>
		["pending", "unknown"].includes(String(s.status)),
	);
	const account = to("finance#rekening");
	const vouchersUrl = to("finance#voucher");
	const avail = sum(banks, "available"),
		resv = sum(banks, "reserved"),
		liab = sum(liabilities ?? [], "outstanding_amount");
	const cashComposition: Panel = {
		title: "Komposisi kas & kewajiban",
		link: register("finance#kewajiban"),
		lines: [],
		chart: {
			variant: "donut",
			subtitle: "Perbandingan dana tersedia, reservasi pembayaran, dan sisa kewajiban",
			centerLabel: "Dana tersedia",
			centerValue: rupiah(banks, "available"),
			segments: [
				{ ...part("Dana tersedia", avail), color: "#176b4a" },
				{ ...part("Dana direservasi", resv), color: "#c78524" },
				{ ...part("Sisa kewajiban", liab), color: "#3b6ea5" },
			],
		},
	};
	const bankChart: Panel = {
		title: "Dana per rekening",
		link: register("finance#rekening"),
		lines: [],
		chart: banks.length
			? {
					variant: "bars",
					subtitle: "Saldo tersedia per rekening perusahaan",
					segments: banks.map((b) => ({
						label: String(b.code),
						value: amount(b.available),
						size: Math.max(0, Number(b.available)),
						note: String(b.name),
					})),
				}
			: undefined,
	};
	return {
		action: go("Rekonsiliasi mutasi", "finance#rekonsiliasi"),
		metrics: [
			stat(
				"Dana tersedia",
				rupiah(banks, "available"),
				banks.length + " rekening perusahaan",
				"finance",
				account,
			),
			stat(
				"Saldo buku",
				rupiah(banks, "book_balance"),
				"Sebelum reservasi",
				"ledger",
				account,
			),
			stat(
				"Dana direservasi",
				rupiah(banks, "reserved"),
				unknown.length + " transfer perlu dicek",
				"contract",
				vouchersUrl,
			),
			stat(
				"Belum dialokasikan",
				pending.length,
				"Dari " + statements.length + " mutasi",
				"documents",
				to("finance#rekonsiliasi"),
			),
		],
		flow: [
			go("Dana tersedia", "finance#rekening"),
			go("Periksa voucher", "finance#voucher"),
			go("Rekonsiliasi", "finance#rekonsiliasi"),
			go("Buku besar", "ledger"),
		],
		panels: [
			{
				title: "Mutasi rekening",
				link: register("finance#rekonsiliasi"),
				lines: priorities(
					statements.map((r) =>
						line(
							r.reference,
							date(r.date) +
								" · " +
								r.bank +
								" · " +
								(Number(r.clearing) !== 0
									? "Sisa " + amount(r.clearing)
									: "Teralokasi"),
							(r.direction === "in" ? "+" : "−") + amount(r.amount),
							bankLink(r),
							Number(r.clearing) !== 0,
						),
					),
				),
			},
			cashComposition,
			bankChart,
			{
				title: "Status voucher",
				link: register("finance#voucher"),
				lines: vouchers.map((r) =>
					line(
						r.reference,
						"Pembayaran",
						(
							{
								submitted: "Diajukan",
								approved: "Disetujui",
								paid: "Dibayar",
								rejected: "Ditolak",
								settled: "Diselesaikan",
								partial: "Sebagian",
							} as Record<string, string>
						)[String(r.state)] ?? r.state,
						vouchersUrl,
					),
				),
			},
		],
	};
}
export async function books(user: User): Promise<Board> {
	const audit = user.role === "auditor";
	const [trial, journal, periods, opening] = await Promise.all([
		rows("accounting/trial-balance"),
		rows("accounting/journals"),
		rows("accounting/periods"),
		audit ? [] : rows("documents"),
	]);
	const debit = sum(trial, "debit"),
		credit = sum(trial, "credit");
	const active = trial.filter((r) => Number(r.debit) || Number(r.credit));
	const ledger = to("ledger"),
		entries = to("ledger#jurnal");
	const grouped = new Map<Row[string], Row[]>();
	for (const r of journal) {
		const items = grouped.get(r.id) ?? [];
		items.push(r);
		grouped.set(r.id, items);
	}
	const cycleCounts: Record<string, number> = {
		Pengadaan: 0,
		Produksi: 0,
		"Payroll & SDM": 0,
		Penjualan: 0,
		"Kas & Bank": 0,
		"Saldo Awal": 0,
	};
	for (const items of grouped.values()) {
		const r = items[0];
		if (r.purchase_id) cycleCounts.Pengadaan++;
		else if (r.production_id) cycleCounts.Produksi++;
		else if (r.payroll_id || r.correction_id || r.hr_issue_id)
			cycleCounts["Payroll & SDM"]++;
		else if (r.sale_id) cycleCounts.Penjualan++;
		else if (r.bank_tx_id || r.settlement_id) cycleCounts["Kas & Bank"]++;
		else cycleCounts["Saldo Awal"]++;
	}
	const journalMix: Panel = {
		title: "Proporsi jurnal per siklus",
		link: go("Semua jurnal", "ledger#jurnal"),
		lines: [],
		chart: grouped.size
			? {
					variant: "donut",
					subtitle: "Distribusi jumlah jurnal otomatis lintas 4 siklus & kas",
					centerLabel: "Total jurnal",
					centerValue: String(grouped.size),
					segments: Object.entries(cycleCounts)
						.filter(([, n]) => n > 0)
						.map(([label, n]) => ({
							label,
							value: n + " jurnal",
							size: n,
						})),
				}
			: undefined,
	};
	const topAccounts = [...active]
		.sort((a, b) => Math.abs(Number(b.balance)) - Math.abs(Number(a.balance)))
		.slice(0, 6);
	const accountChart: Panel = {
		title: "Saldo akun utama",
		link: go("Neraca saldo", "ledger"),
		lines: [],
		chart: topAccounts.length
			? {
					variant: "bars",
					subtitle: "6 akun dengan saldo absolut terbesar (Debit − Kredit)",
					showPercent: false,
					segments: topAccounts.map((r) => ({
						label: `${r.code} · ${r.name}`,
						value: amount(r.balance),
						size: Math.abs(Number(r.balance)),
						color: Number(r.balance) >= 0 ? "#176b4a" : "#3b6ea5",
					})),
				}
			: undefined,
	};
	const sources: Panel = {
		title: "Jejak dokumen sumber",
		link: go("Semua jurnal", "ledger#jurnal"),
		lines: [...grouped.values()].map((items) => {
			const r = items[0];
			const link =
				(r.hr_issue_id && !user.permissions.includes("post")) ||
				(r.bank_tx_id && !user.permissions.includes("finance.read")) ||
				(r.payroll_id && !user.permissions.includes("payroll.read"))
					? entries
					: journalLink(r);
			return line(
				r.document_number ?? "Jurnal " + r.id,
				"Jurnal " + r.id + " · " + items.length + " baris · Debit",
				rupiah(items, "debit"),
				link,
			);
		}),
	};
	const balances: Panel = {
		title: "Saldo debit − kredit",
		link: go("Neraca saldo", "ledger"),
		lines: active.map((r) =>
			line(
				r.name,
				"Akun " + r.code,
				amount(r.balance),
				to("ledger&account=" + encodeURIComponent(String(r.code))),
			),
		),
	};
	const dates: Panel = {
		title: "Periode seluruh unit",
		link: register("periods"),
		lines: periods.map((r) =>
			line(
				r.month_key,
				"Periode akuntansi",
				Number(r.closed) ? "Ditutup" : "Terbuka",
				to("periods"),
			),
		),
	};
	const ready = opening.filter((d) => d.state === "approved");
	const posting: Panel = {
		title: "Saldo awal siap diposting",
		lines: ready.map((r) =>
			line(
				r.number,
				date(r.date, true),
				amount(r.amount),
				"/workspace?doc=" + r.id,
				true,
			),
		),
		link: register("documents"),
	};
	const totalDebit = stat(
			"Total debit",
			amount(fixed(debit)),
			"Kumulatif · " + user.unit,
			"ledger",
			ledger,
		),
		totalCredit = stat(
			"Total kredit",
			amount(fixed(credit)),
			"Kumulatif · " + user.unit,
			"ledger",
			ledger,
		);
	const check = stat(
		"Selisih",
		amount(fixed(debit - credit)),
		debit === credit ? "Debit dan kredit seimbang" : "Perlu pemeriksaan",
		"support",
		ledger,
	);
	const count = stat(
		"Jurnal terlihat",
		grouped.size,
		journal.length + " baris pencatatan",
		"documents",
		entries,
	);
	return {
		action: audit
			? go("Telusuri jurnal", "ledger#jurnal")
			: go("Buka neraca saldo", "ledger"),
		metrics: audit
			? [count, check, totalDebit, totalCredit]
			: [totalDebit, totalCredit, check, count],
		flow: audit
			? [
					go("Jurnal", "ledger#jurnal"),
					go("Stok per lot", "stock"),
					go("Rekonsiliasi", "finance#rekonsiliasi"),
					go("Ekspor laporan", "reports"),
				]
			: [
					go("Invoice pemasok", "purchase&create=INV"),
					go("Tinjau biaya", "production#biaya"),
					go("Jurnal", "ledger#jurnal"),
					go("Periode", "periods"),
				],
		panels: audit
			? [journalMix, accountChart, sources, dates]
			: [...(ready.length ? [posting] : []), journalMix, accountChart, sources, dates],
	};
}
export async function management(user: User, queue: Line[]): Promise<Board> {
	const [buy, finance, sales, payroll, opening, prod] = await Promise.all([
		read("purchase"),
		read("finance"),
		read("sales"),
		read("payroll"),
		rows("documents"),
		read("production"),
	]);
	const availCash = sum(finance.banks, "available"),
		arTotal = sum(sales.invoices, "outstanding"),
		apTotal = sum(buy.ap, "outstanding_amount");
	const positionChart: Panel = {
		title: "Komposisi kas, piutang & utang",
		link: go("Kas dan bank", "finance"),
		lines: [],
		chart: {
			variant: "donut",
			subtitle: "Posisi likuiditas dan tagihan terbuka unit",
			centerLabel: "Dana tersedia",
			centerValue: rupiah(finance.banks, "available"),
			segments: [
				{ ...part("Dana tersedia", availCash), color: "#176b4a" },
				{ ...part("Piutang pelanggan", arTotal), color: "#3b6ea5" },
				{ ...part("Utang pemasok", apTotal), color: "#c78524" },
			],
		},
	};
	const tbsTotal = sum(prod.batches, "raw_qty", 3);
	const cpoTotal = sum(
		prod.outputs.filter((o) => o.item === "CPO"),
		"qty",
		3,
	);
	const pkTotal = sum(
		prod.outputs.filter((o) => o.item === "PK"),
		"qty",
		3,
	);
	const susutTotal = tbsTotal > cpoTotal + pkTotal ? tbsTotal - cpoTotal - pkTotal : 0n;
	const prodChart: Panel = {
		title: "Ringkasan produksi CPO & PK",
		link: go("Laporan batch", "production#laporan-batch"),
		lines: [],
		chart:
			tbsTotal > 0n
				? {
						variant: "donut",
						subtitle: `Total TBS diolah ${kg(fixed(tbsTotal, 3))} · OER ${qty(fixed((cpoTotal * 10000n + tbsTotal / 2n) / tbsTotal))}% · KER ${qty(fixed((pkTotal * 10000n + tbsTotal / 2n) / tbsTotal))}%`,
						centerLabel: "TBS diolah",
						centerValue: kg(fixed(tbsTotal, 3)),
						segments: [
							{ label: "CPO", value: kg(fixed(cpoTotal, 3)), size: Number(cpoTotal), color: "#176b4a" },
							{ label: "PK (Kernel)", value: kg(fixed(pkTotal, 3)), size: Number(pkTotal), color: "#c78524" },
							{ label: "Susut / ampas", value: kg(fixed(susutTotal, 3)), size: Number(susutTotal), color: "#6c8578" },
						],
					}
				: undefined,
	};
	const pending = opening
		.filter((r) => r.state === "submitted" && r.created_by !== user.id)
		.map((r) =>
			line(
				"Saldo awal · " + r.number,
				date(r.date, true),
				amount(r.amount),
				"/workspace?doc=" + r.id,
				true,
			),
		);
	const actions = [...queue, ...pending];
	const runs = payroll.runs;
	const decisions: Panel = {
		title: "Perlu perhatian Anda",
		id: "keputusan",
		link: go("Lihat tugas", "profile"),
		lines: actions,
		empty:
			"Tidak ada tugas tertunda. Pengajuan dan pengingat akan muncul di sini.",
	};
	return {
		action: actions.length
			? ["Tinjau dokumen", actions[0].href ?? to("profile")]
			: go("Buka laporan", "reports"),
		metrics: [
			stat(
				"Perlu tindakan",
				actions.length,
				"Lintas siklus",
				"profile",
				"#keputusan",
			),
			stat(
				"Dana tersedia",
				rupiah(finance.banks, "available"),
				finance.banks.length + " rekening",
				"finance",
				to("finance#rekening"),
			),
			stat(
				"Utang pemasok",
				rupiah(buy.ap, "outstanding_amount"),
				buy.ap.filter((r) => Number(r.outstanding_amount) > 0).length +
					" invoice terbuka",
				"purchase",
				to("purchase#utang"),
			),
			stat(
				"Piutang pelanggan",
				rupiah(sales.invoices, "outstanding"),
				sales.invoices.filter((r) => Number(r.outstanding) > 0).length +
					" invoice terbuka",
				"sales",
				to("sales&area=laporan"),
			),
		],
		flow: [
			go("Pengadaan", "purchase#dokumen-beli"),
			go("Biaya produksi", "production#biaya"),
			go("Penjualan", "sales"),
			go("Payroll", "payroll"),
		],
		panels: [
			decisions,
			budgetPanel(buy.budgets),
			positionChart,
			prodChart,
			{
				title: "Pemantauan payroll",
				link: register("payroll"),
				lines: runs.map((r) =>
					line(
						r.month_key,
						r.kind === "thr" ? "THR" : "Reguler",
						(
							{
								draft: "Draf",
								verified: "Diverifikasi",
								approved: "Disetujui",
								posted: "Terposting",
								returned: "Perlu revisi",
							} as Record<string, string>
						)[String(r.state)] ?? r.state,
						to("payroll&runId=" + r.id),
						r.state === "verified",
					),
				),
			},
			{
				title: "Kewajiban pembayaran",
				link: register("finance#kewajiban"),
				lines: finance.liabilities
					.filter((r) => Number(r.outstanding_amount) > 0)
					.map((r) =>
						line(
							r.source,
							String(r.payee),
							amount(r.outstanding_amount),
							to("finance#kewajiban"),
						),
					),
			},
		],
	};
}
