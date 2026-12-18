// Replay a third synthetic batch only in memory. No requests hit the deployed demo.
import worker from "./dist/server/index.js";
import { database } from "./mock-d1.mjs";
import assert from "node:assert/strict";
import {mock} from "node:test";
mock.timers.enable({apis:["Date"],now:new Date("2026-12-13T02:00:00Z").getTime()});
const DB = database(),
	origin = "https://demo.invalid";
const pool = { query: (sql, args = []) => DB.db.prepare(sql).all(...args) };
const cookies = new Map();
const extra = true,
	prefix = "TEST-2612",
	purchased = "1000",
	cpo = "210",
	kernel = "50",
	day = "2026-12-13",
	note = "Latihan empat siklus PKS Desember 2026";
const ref = (tag) => prefix + "-" + tag;
async function post(role, path, payload, version?, token?) {
	const headers = {
		origin,
		"x-andira-client": "portal",
		"content-type": "application/json",
	};
	if (!cookies.has(role)) {
		const login = await worker.fetch(
			new Request(origin + "/api/v1/auth/login", {
				method: "POST",
				headers,
				body: JSON.stringify({ demoRole: role, password: "Andira2026!" }),
			}),
			{ DB },
		);
		assert.equal(login.status, 200, role);
		cookies.set(role, login.headers.get("set-cookie").split(";")[0]);
	}
	headers.cookie = cookies.get(role);
	if (version) headers["if-match"] = '"' + version + '"';
	if (token) headers["idempotency-key"] = ref(token);
	const r = await worker.fetch(
		new Request(origin + "/api/v1/" + path, {
			method: "POST",
			headers,
			body: JSON.stringify(payload),
		}),
		{ DB },
	);
	const reply = await r.json();
	if (r.status !== 200)
		throw Error(path + " (" + r.status + ") " + reply.message);
	return reply;
}
await post("admin", "auth/logout", {});
cookies.clear();
DB.db.exec(
	"UPDATE purchase_budgets SET ceiling=30000000 WHERE month_key='2026-12'",
);
const watched=["sales_documents","posting_events","stock_movements","stock_balances","sales_fulfillment_history","journal_entries","journal_lines","open_items","sales_controls","sales_lines","sales_reservations","sales_shipments","sales_invoices","sales_invoice_lines","sales_funds","sales_allocations","bank_transactions","bank_accounts"];
function snapshot(){
 return watched.map(t=>JSON.stringify(DB.db.prepare("SELECT * FROM "+t+" ORDER BY rowid").all()));
}
let retries=0;
const doc = async(role: string, path: string, tag: string, fields: Fields) =>{
 const payload={reference:ref(tag), date:day, note,...fields};
 if(process.env.TEST_PARTIAL && path==="sales/dispatch"){
   const part={...payload,qty:"2"};
   await post(role,path,part);
   const snap=snapshot();
   await assert.rejects(post(role,path,{...part,reference:ref(tag+"-OTHER")}),/409/);
   assert.deepEqual(snapshot(),snap);
   await post(role,path,{...part,reference:ref(tag+"-NEXT"),evidence:"OTHER-PROOF"});
   assert.equal(DB.db.prepare("SELECT SUM(qty) n FROM sales_shipments WHERE reservation_id=?").get(fields.reservationId).n,4);
   console.log("Partial dispatch OK");process.exit(0);
 }
 const first=await post(role,path,payload);
 if(!path.startsWith("sales/"))return first;
 const before=snapshot();
 const again=await post(role,path,payload);
 assert.equal(first.id,again.id,path);
 assert.deepEqual(before,snapshot(),path+" repeated");
 await assert.rejects(post(role,path,{...payload,note:"changed"}),/409/);
 if(["sales/dispatch","sales/delivery","sales/invoices","sales/receipts","sales/allocate","sales/reserve"].includes(path)){
 await assert.rejects(post(role,path,{...payload,reference:ref(tag+"-COPY")}),/409/);
 }
 if(path==="sales/receipts")await assert.rejects(post(role,path,{...payload,reference:ref(tag+"-NEW"),bankRef:ref(tag+"-BANK")}),/409/);
 assert.deepEqual(before,snapshot(),path+" changed");
 retries++;
 return first;
};
async function one(sql: string, args: unknown[] = []) {
	return (await pool.query(sql, args))[0];
}
async function purchase(
	kind: string,
	role: string,
	path: string,
	fields: Fields,
) {
	const found = await one(
		"SELECT id,note FROM purchase_documents WHERE unit_code='PKS' AND kind=? AND reference=?",
		[kind, ref(kind)],
	);
	if (found) {
		assert.equal(found.note, note, "Referensi pembelian sudah dipakai");
		return found.id as number;
	}
	return (await doc(role, "purchase/" + path, kind, fields)).id as number;
}
const firstLine = async (id: number) =>
	(
		await one(
			"SELECT id FROM purchase_lines WHERE doc_id=? ORDER BY id LIMIT 1",
			[id],
		)
	).id;
async function purchaseState(id: number) {
	return one("SELECT state,version FROM purchase_documents WHERE id=?", [id]);
}
async function approve(id: number) {
	const row = await purchaseState(id);
	if (row.state === "submitted")
		await post(
			"manajer",
			"purchase/documents/" + id + "/approve",
			{ note, acceptVariance: true },
			row.version,
		);
}
async function postPurchase(
	role: string,
	path: string,
	id: number,
	key: string,
) {
	const row = await purchaseState(id);
	if (row.state !== "posted")
		await post(
			role,
			"purchase/" + path + "/" + id + "/post",
			{},
			row.version,
			key,
		);
}
async function seedPeople() {
	const staff = await one(
		"SELECT id FROM employees WHERE unit_code='PKS' AND number='DEMO-PKS-01'",
	);
	assert.ok(staff, "Teknisi latihan belum tersedia.");
	const create = (role: string, kind: string, tag: string, fields: Fields) =>
		post(role, "support/" + kind, { reference: ref(tag), day, ...fields });
	async function firstAction(
		role: string,
		id: number,
		action: string,
		fields: Fields = {},
	) {
		const row = await one("SELECT version FROM hr_records WHERE id=?", [id]);
		if (row.version === 1)
			await post(role, "support/records/" + id + "/" + action, {
				day,
				note,
				version: 1,
				...fields,
			});
	}
	const job = await create("hrd", "vacancy", "LOWONGAN", {
 grade:"G2", headcount:2,
		title: "Operator pemurnian (latihan)",
		salary: "5000000",
	});
	await firstAction("manajer", job.id, "approve");
	const offer = await create("hrd", "candidate", "PELAMAR-A", {
		parentId: job.id,
		title: "Wulan (Latihan)",
	});
	await firstAction("hrd", offer.id, "offer", { offeredSalary: "5000000" });
	await create("hrd", "candidate", "PELAMAR-B", {
		parentId: job.id,
		title: "Doni (Latihan)",
	});
	const employeeId = staff.id;
	await create("hrga", "bpjs", "BPJS", {
		employeeId,
		title: "TEST-2612-01",
		program: "Kesehatan",
	});
	const course = await create("hse", "course", "KELAS", {
		title: "Orientasi K3 pabrik (latihan)",
		category: "K3",
	});
	const enrolled = await create("hse", "enrollment", "PESERTA", {
		parentId: course.id,
		employeeId,
	});
	await firstAction("hse", enrolled.id, "fail");
	await create("hse", "safety", "INSPEKSI", {
		title: "Inspeksi area penerimaan (latihan)",
		note: "Rambu perlu diganti",
	});
	await create("hrd", "performance", "KPI", {
		employeeId,
		title: "Evaluasi teknisi Desember",
		kpi: "85",
		competency: "90",
		note: "Latihan evaluasi teknisi",
	});
}
async function seed() {
	const payroll = await one(
		"SELECT r.id,r.state,r.version FROM payroll_runs r JOIN audit_entries a ON a.unit_code=r.unit_code AND a.action='demo.payroll.period' AND a.details=CAST(r.id AS CHAR) WHERE r.unit_code='PKS' AND r.kind='regular' AND r.month_key='2026-12'",
	);
	assert.ok(payroll, "Payroll demo Desember 2026 belum tersedia.");
	if (extra) {
		const done = await one(
			"SELECT id FROM sales_documents WHERE unit_code='PKS' AND reference=?",
			[ref("PELUNASAN-CPO")],
		);
		if (done) {
			console.log("Duplikasi transaksi tidak terjadi.");
			return;
		}
	}
	const completed = await one(
		"SELECT s.id FROM payment_settlements s JOIN payment_attempts a ON a.id=s.attempt_id JOIN payment_lines l ON l.id=a.line_id JOIN payment_vouchers v ON v.id=l.voucher_id WHERE v.unit_code='PKS' AND v.reference=? AND a.command_key=?",
		[ref("VOUCHER"), ref("EKSEKUSI")],
	);
	if (completed) {
		console.log(
			"Demo sudah lengkap. Payroll",
			payroll.id,
			"· penyelesaian voucher",
			completed.id,
		);
		return;
	}
	const period = await one(
		"SELECT closed FROM accounting_periods WHERE month_key='2026-12'",
	);
	assert.ok(period && !period.closed, "Periode Desember 2026 harus terbuka.");
	const records = await pool.query(
		"SELECT id,code FROM master_records WHERE unit_code='PKS' AND active=1 AND code IN ('OPS','TBS','GD01','V001','CPO','PK')",
	);
	const m = Object.fromEntries(
		records.map((x: { id: number; code: string }) => [x.code, x.id]),
	);
	assert.equal(Object.keys(m).length, 6, "Master unit PKS belum lengkap");
	const budgetSql =
		"SELECT id FROM purchase_budgets WHERE center_id=? AND month_key='2026-12'";
	let budget = await one(budgetSql, [m.OPS]);
	if (!budget) {
		await post("admin", "purchase/budgets", {
			centerId: m.OPS,
			month: "2026-12",
			ceiling: "10000000",
			note,
		});
		budget = await one(budgetSql, [m.OPS]);
	}
	const pr = await purchase("PR", "gudang", "requests", {
		budgetId: budget.id,
		dueDate: day,
		lines: [{ itemId: m.TBS, qty: purchased, price: "3000" }],
	});
	if ((await purchaseState(pr)).state === "submitted") {
		const edit = {
			note,
			lines: [{ id: await firstLine(pr), qty: purchased, price: "3000" }],
		};
		await post("gudang", "purchase/documents/" + pr + "/revise", edit, 1);
		await assert.rejects(
			post("manajer", "purchase/documents/" + pr + "/approve", { note }, 1),
			/412/,
		);
	}
	await approve(pr);
	const rfq = await purchase("RFQ", "pengadaan", "rfqs", { parentId: pr });
	const quote = await purchase("QUOTE", "pengadaan", "quotes", {
		parentId: rfq,
		vendorId: m.V001,
		lines: [{ lineId: await firstLine(pr), qty: purchased, price: "3000" }],
	});
	const po = await purchase("PO", "pengadaan", "orders", {
		parentId: quote,
		locationId: m.GD01,
		dueDate: day,
		lines: [{ lineId: await firstLine(quote), qty: purchased, price: "3000" }],
	});
	await approve(po);
	const order = await purchaseState(po);
	if (order.state === "approved")
		await post(
			"pengadaan",
			"purchase/documents/" + po + "/send",
			{},
			order.version,
		);
	const ticket =
		(await one(
			"SELECT id FROM purchase_inspections WHERE unit_code='PKS' AND ticket=?",
			[ref("TIMBANG")],
		)) ??
		(await doc("qc", "purchase/inspections", "TIMBANG", {
			ticket: ref("TIMBANG"),
			source: "purchase",
			vendorId: m.V001,
			gross: extra ? "2150" : "3100",
			tare: "1100",
			deduction: extra ? "50" : "0",
			time: "08:00",
			origin: "Kebun pemasok demo",
			vehicle: extra ? "Truk latihan 03" : "Truk demo 01",
			driver: "Petugas demo",
			bunches: extra ? 55 : 100,
			decision: "accept",
		}));
	const bpb = await purchase("BPB", "gudang", "receipts", {
		parentId: po,
		lineId: await firstLine(po),
		lot: ref("TBS"),
		accepted: purchased,
		held: "0",
		rejected: "0",
		inspectionId: ticket.id,
	});
	await postPurchase("gudang", "receipts", bpb, "POST-BPB");
	const bill = await purchase("INV", "akuntansi", "invoices", {
		vendorId: m.V001,
		dueDate: "2026-12-28",
		lines: [{ receiptId: bpb, qty: purchased, price: "3000" }],
	});
	await approve(bill);
	await postPurchase("akuntansi", "invoices", bill, "POST-INV");

	const batch =
		(await one(
			"SELECT b.id FROM production_batches b JOIN payroll_batches p ON p.id=b.id WHERE p.unit_code='PKS' AND p.reference=?",
			[ref("OLAH")],
		)) ??
		(await doc("produksi", "production/batches", "OLAH", {
			centerId: m.OPS,
			minutes: 120,
			shift: "Shift 1",
		}));
	if (!extra) {
		const tech = await one(
			"SELECT l.*,e.number FROM payroll_lines l JOIN employees e ON e.id=l.employee_id WHERE l.run_id=? AND e.number='DEMO-PKS-02'",
			[payroll.id],
		);
		assert.ok(tech, "Slip teknisi demo tidak ditemukan.");
		const allocations = await pool.query(
			"SELECT category,amount,batch_id FROM payroll_allocations WHERE line_id=?",
			[tech.id],
		);
		if (
			!allocations.some((a: { batch_id: number }) => a.batch_id === batch.id)
		) {
			assert.ok(
				payroll.state === "draft" &&
					allocations.length === 1 &&
					allocations[0].category === "overhead" &&
					allocations[0].amount === "5600000.00" &&
					tech.gross === "5600000.00",
				"Alokasi teknisi telah berubah. Periksa alokasi payroll sebelum menghubungkan batch.",
			);
			await post(
				"hrd",
				"payroll/runs/" + payroll.id + "/calculate",
				{
					employeeId: tech.employee_id,
					allowance: tech.allowance,
					withholding: tech.withholding,
					note,
					allocations: [
						{
							category: "batch",
							batchId: batch.id,
							centerId: m.OPS,
							hours: "2",
							amount: "200000",
						},
						{ category: "overhead", centerId: m.OPS, amount: "5400000" },
					],
				},
				payroll.version,
			);
		}
	}
	const change = {
		batchId: batch.id,
		version: 1,
		shift: "Shift 2",
		minutes: 120,
		downtime: 0,
	};
	if (
		(await one("SELECT state FROM production_batches WHERE id=?", [batch.id]))
			.state === "draft"
	)
		await post("produksi", "production/revise", change);
	await assert.rejects(post("produksi", "production/revise", change), /409/);
	await doc("produksi", "production/process", "PROSES", {
		version: 2,
		batchId: batch.id,
		inputs: [
			{ itemId: m.TBS, locationId: m.GD01, lot: ref("TBS"), qty: purchased },
		],
		outputs: [
			{ item: "CPO", qty: cpo },
			{ item: "PK", qty: kernel },
		],
	});
	const cost = { batchId: batch.id, overhead: "0" };
	await doc("produksi", "production/submit", "AJUKAN-HPP", cost);
	await doc("manajer", "production/approve", "SETUJUI-HPP", cost);
	const before = DB.db.prepare("SELECT count(*) n FROM posting_events").get().n;
	await post("akuntansi", "production/preview", { ...cost, date: day });
	assert.equal(
		DB.db.prepare("SELECT count(*) n FROM posting_events").get().n,
		before,
	);
	await doc("akuntansi", "production/finalize", "FINAL-HPP", cost);
	const customer = await doc("manajer", "sales/customers", "PELANGGAN", {
		name: extra ? "PT Lestari Hilir (Latihan)" : "PT Mitra Sawit (Demo)",
		limit: "10000000",
		destination: "Gudang pelanggan demo",
	});
	const bank =
		(await one(
			"SELECT id FROM bank_accounts WHERE unit_code='PKS' AND code=?",
			[ref("BANK")],
		)) ??
		(await post("admin", "finance/banks", {
			code: ref("BANK"),
			name: extra ? "Bank latihan Lestari" : "Bank operasional demo Desember",
		}));
	if (extra) await seedPeople();
	for (const sale of [
		{
			item: "CPO",
			output: cpo,
			qty: extra ? "150" : "300",
			price: extra ? "16000" : "15000",
			cash: extra ? "1500000" : "4500000",
			control: "delivery",
		},
		{
			item: "PK",
			output: extra ? "30" : kernel,
			qty: extra ? "10" : "80",
			price: "7500",
			cash: "75000",
			control: "dispatch",
		},
	].sort((a, b) => (extra ? b.item.localeCompare(a.item) : 0))) {
		const { item, qty, price } = sale;
		const output = await one(
			"SELECT id FROM production_outputs WHERE batch_id=? AND item_id=?",
			[batch.id, m[item]],
		);
		const qc = await doc("qc", "production/qc", "QC-" + item, {
			outputId: output.id,
			decision: "release",
			qty: sale.output,
			grade: "A",
			locationId: m.GD01,
			parameter: "Mutu produk",
			result: "Lulus",
		});
		const contract = await doc("sales", "sales/contracts", "KONTRAK-" + item, {
			customerId: customer.id,
			itemId: m[item],
			agreement: ref("AGR-" + item),
			version: 1,
			price,
			taxRate:"15",
			grade: "A",
			control: sale.control,
			right: "unconditional",
			termDays: 10,
			deposit: "0",
			deliveryPlace: "Gudang pelanggan demo",
		});
		const so = await doc("sales", "sales/orders", "SO-" + item, {
			lines: [{ contractId: contract.id, qty: "1" }],
		});
		if (!extra && item === "PK") continue;
		const revised = await doc("sales", "sales/amend", "UBAH-" + item, {
			orderId: so.id,
			lineId: (
				await one("SELECT id FROM sales_lines WHERE order_id=?", [so.id])
			).id,
			qty,
		});
		await assert.rejects(
			doc("manajer", "sales/approve", "LAMA-" + item, { orderId: so.id }),
			/409/,
		);
		await doc("manajer", "sales/approve", "SETUJUI-" + item, {
			revision: revised.id,
			orderId: so.id,
		});
		const line = await one("SELECT id FROM sales_lines WHERE order_id=?", [
			so.id,
		]);
		const reservation = await doc("gudang", "sales/reserve", "RES-" + item, {
			lineId: line.id,
			lotId: qc.id,
			qty,
		});
		const ship = await doc("gudang", "sales/dispatch", "SJ-" + item, {
			reservationId: reservation.id,
			qty,
			vehicle: "Truk demo 02",
			evidence: ref("MUAT-" + item),
		});
		const delivered = await doc("gudang", "sales/delivery", "BAST-" + item, {
			shipmentId: ship.id,
			qty,
			disputed: "0",
			recipient: "Gudang Mitra Sawit",
			quality: "Sesuai",
			evidence: ref("TERIMA-" + item),
		});
		const invoice = await doc("finance", "sales/invoices", "FAKTUR-" + item, {
			lines: [
				{
					controlId: sale.control === "delivery" ? delivered.id : ship.id,
					qty,
				},
			],
		});
		const cash = await doc("treasury", "sales/receipts", "KAS-" + item, {
			bankId: bank.id,
			bankRef: ref("MUTASI-" + item),
			amount: sale.cash,
			type: "credit",
			customerId: customer.id,
			evidence: ref("BUKTI-" + item),
		});
		await doc("finance", "sales/allocate", "PELUNASAN-" + item, {
			fundId: cash.id,
			invoiceId: invoice.id,
			amount: sale.cash,
		});
	}
	if (extra) {
		console.log("Latihan tambahan empat siklus selesai.", {
			batch: batch.id,
			bpb,
			bill,
		});
		return;
	}
}
await seed();
const n = DB.db.prepare("SELECT COUNT(*) n FROM journal_entries").get().n;
assert.ok(n > 27);
await seed();
assert.equal(
	n,
	DB.db.prepare("SELECT COUNT(*) n FROM journal_entries").get().n,
);
assert.equal(
	DB.db.prepare("select sum(debit-credit) n from journal_lines").get().n,
	0,
);
assert.equal(DB.db.prepare("pragma foreign_key_check").all().length, 0);
console.log("Flow checks passed", n);

await post("hrga", "profile", { displayName: "Latihan lokal" });
assert.equal(
	DB.db.prepare("select count(*) n from profile_preferences").get().n,
	1,
);
const run = DB.db
	.prepare("SELECT id,version FROM payroll_runs WHERE kind='regular'")
	.get();
const route = "payroll/runs/" + run.id + "/";
await post("finance", route + "verify", { note }, run.version);
await post("manajer", route + "approve", { note }, run.version + 1);
for (let i = 0; i < 2; i++)
	await post("finance", route + "post", {}, run.version + 2, "GAJI");
assert.equal(
	DB.db
		.prepare("select count(*) n from posting_events where payroll_id=?")
		.get(run.id).n,
	1,
);
assert.equal(
	DB.db
		.prepare(
			"select sum(original_amount) n from open_items where kind='SALARY'",
		)
		.get().n,
	16150000,
);
assert.equal(
	DB.db.prepare("select sum(debit-credit) n from journal_lines").get().n,
	0,
);
console.log("Payroll disetujui dan diposting sekali.");

// Close a month after submission to reproduce a legacy contract in the demo.
const employeeId = Number(
	DB.db
		.prepare(
			"INSERT INTO employees(unit_code,number,name) VALUES('PKS','TEST-DATES','Uji Tanggal')",
		)
		.run().lastInsertRowid,
);
const draft = {
	day: "2027-01-10",
	reference: "TEST-DATES",
	employeeId,
	title: "Operator",
	grade: "G1",
	contractType: "PKWT",
	centerId: (
		await one(
			"SELECT id FROM master_records WHERE code='OPS' AND kind='cost_center' AND unit_code='PKS'",
		)
	).id,
	salary: "4800000",
	end: "2027-01-31",
};
const trial = await post("hrga", "support/contract", {
	...draft,
	reference: "EDIT-01",
});
const pathEdit = "support/records/" + trial.id + "/amend";
const edit = {
	...draft,
	version: 1,
	actionNote: "Koreksi jabatan",
	title: "Operator II",
};
await assert.rejects(post("hrd", pathEdit, edit), /403/);
await post("hrga", pathEdit, edit);
await assert.rejects(post("hrga", pathEdit, edit), /409/);
assert.equal(
	(await one("SELECT title FROM hr_records WHERE id=?", [trial.id])).title,
	edit.title,
);
const withdrawn = await post("hrga", pathEdit.replace("amend", "withdraw"), {
	...edit,
	version: 2,
});
assert.equal(withdrawn.state, "Dibatalkan");
await assert.rejects(post("hrga", pathEdit, { ...edit, version: 3 }), /409/);
const pending = await post("hrga", "support/contract", draft);
DB.db.exec(
	"INSERT INTO attendance_cutoffs(unit_code,month_key,closed_at,closed_by) VALUES('PKS','2027-01',CURRENT_TIMESTAMP,5)",
);
const pathDates = "support/records/" + pending.id + "/";
const actionDates = {
	day: draft.day,
	actionNote: "Revisi sesuai dokumen",
	version: 1,
};
await assert.rejects(
	post("hrd", pathDates + "approve", { ...actionDates, day: "2026-12-09" }),
	/10\/01\/2027/,
);
const revise = {
	...actionDates,
	effectiveDate: "2027-02-01",
	end: "2027-12-31",
};
await assert.rejects(
	post("hrga", "support/contract", { ...draft, reference: "TEST-BLOCK" }),
	/sudah ditutup/,
);
await assert.rejects(
	post("hrd", pathDates + "approve", actionDates),
	/sudah ditutup/,
);
await assert.rejects(post("hrd", pathDates + "reviseDates", revise), /403/);
await assert.rejects(
	post("hrga", pathDates + "reviseDates", { ...revise, end: "2027-01-31" }),
	/HRGA perlu mengisi Berlaku sampai/,
);
await post("hrga", pathDates + "reviseDates", revise);
await assert.rejects(
	post("hrd", pathDates + "approve", actionDates),
	/Dokumen sudah berubah/,
);
await post("hrd", pathDates + "approve", {
	...actionDates,
	version: 2,
	day: revise.effectiveDate,
});
await assert.rejects(
	post("hrga", pathDates + "reviseDates", { ...revise, version: 3 }),
	/409/,
);
const placed = await pool.query(
	"SELECT starts,ends FROM employee_placements WHERE employee_id=?",
	[employeeId],
);
assert.equal(placed.length, 1);
assert.equal(placed[0].starts, revise.effectiveDate);
assert.equal(placed[0].ends, revise.end);
assert.equal(
	(await one("SELECT reference FROM hr_records WHERE id=?", [pending.id]))
		.reference,
	draft.reference,
);
assert.equal(
	(
		await one("SELECT COUNT(*) n FROM hr_history WHERE record_id=?", [
			pending.id,
		])
	).n,
	3,
);
console.log("Contract revision OK");

// Anti self-payroll & SoD verifier vs approver checks
const userIdOf = (role: string) =>
	DB.db
		.prepare(
			"SELECT user_id FROM user_roles WHERE role_code=? AND unit_code='PKS' LIMIT 1",
		)
		.get(role).user_id;
const hrdId = userIdOf("hrd"),
	financeId = userIdOf("finance"),
	manajerId = userIdOf("manajer");
const testEmp = await one(
	"SELECT e.id, p.center_id FROM employees e JOIN employee_placements p ON p.employee_id=e.id WHERE e.unit_code='PKS' AND p.starts<='2026-12-15' AND (p.ends IS NULL OR p.ends>='2026-12-15') ORDER BY e.id LIMIT 1",
);
const thrRun = await post("hrd", "payroll/runs", {
	kind: "thr",
	postingDate: "2026-12-15",
});
DB.db
	.prepare("UPDATE employees SET user_id=? WHERE id=?")
	.run(hrdId, testEmp.id);
await assert.rejects(
	post(
		"hrd",
		`payroll/runs/${thrRun.id}/calculate`,
		{
			employeeId: testEmp.id,
			thrAmount: "1000000",
			allowance: "0",
			withholding: "0",
			note: "Uji anti self-payroll",
			allocations: [
				{
					category: "admin",
					centerId: testEmp.center_id,
					amount: "1000000",
				},
			],
		},
		1,
	),
	/403/,
);
DB.db.prepare("UPDATE employees SET user_id=NULL WHERE id=?").run(testEmp.id);
await post(
	"hrd",
	`payroll/runs/${thrRun.id}/calculate`,
	{
		employeeId: testEmp.id,
		thrAmount: "1000000",
		allowance: "0",
		withholding: "0",
		note: "Uji hitung payroll",
		allocations: [
			{
				category: "admin",
				centerId: testEmp.center_id,
				amount: "1000000",
			},
		],
	},
	1,
);
DB.db
	.prepare("UPDATE employees SET user_id=? WHERE id=?")
	.run(financeId, testEmp.id);
await assert.rejects(
	post(
		"finance",
		`payroll/runs/${thrRun.id}/verify`,
		{ note: "Uji self-verify" },
		2,
	),
	/403/,
);
DB.db.prepare("UPDATE employees SET user_id=NULL WHERE id=?").run(testEmp.id);
await post(
	"finance",
	`payroll/runs/${thrRun.id}/verify`,
	{ note: "Verifikasi payroll uji" },
	2,
);
assert.equal(
	DB.db
		.prepare("SELECT verified_by FROM payroll_runs WHERE id=?")
		.get(thrRun.id).verified_by,
	financeId,
);
DB.db
	.prepare("UPDATE payroll_runs SET verified_by=? WHERE id=?")
	.run(manajerId, thrRun.id);
await assert.rejects(
	post(
		"manajer",
		`payroll/runs/${thrRun.id}/approve`,
		{ note: "Uji verifier sama dengan approver" },
		3,
	),
	/403/,
);
DB.db
	.prepare("UPDATE payroll_runs SET verified_by=? WHERE id=?")
	.run(financeId, thrRun.id);
DB.db
	.prepare("UPDATE employees SET user_id=? WHERE id=?")
	.run(manajerId, testEmp.id);
await assert.rejects(
	post(
		"manajer",
		`payroll/runs/${thrRun.id}/approve`,
		{ note: "Uji self-approve payroll" },
		3,
	),
	/403/,
);
DB.db.prepare("UPDATE employees SET user_id=NULL WHERE id=?").run(testEmp.id);
await post(
	"manajer",
	`payroll/runs/${thrRun.id}/approve`,
	{ note: "Persetujuan payroll uji" },
	3,
);
assert.equal(DB.db.prepare("pragma foreign_key_check").all().length, 0);
console.log("Anti self-payroll & SoD verifier vs approver OK");

console.log("Replays",retries)