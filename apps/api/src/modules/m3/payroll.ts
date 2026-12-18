import type { Pool } from "mariadb";
import { payrollDashboard } from "./payroll-dashboard.ts";
import { correctionRoutes } from "./payroll-corrections.ts";
import { correctionTotals, correctedAmounts } from "./payroll-read-model.ts";
import { digest } from "../../auth/password.ts";
import {
	audit,
	body,
	fail,
	id,
	str,
	version,
	type Actor,
} from "../../core/foundation.ts";
import {
	cents,
	date,
	decimal,
	master,
	multiply,
	portion,
	qty,
	reference,
	rows,
} from "../purchase/common.ts";
import { recordOpenItem } from "../open-items.ts";
import {
	addLeg,
	commandToken,
	checkEmptyCommand,
	key,
	lockPeriod,
	scoped,
	writeJournal,
	type App,
	type DB,
	type Input,
} from "./shared.ts";

async function payroll(db: DB, a: Actor, i: number, lock = false) {
	const [run] = await db.query(
		`SELECT r.*,DATE_FORMAT(r.posting_date,'%Y-%m-%d') day FROM payroll_runs r WHERE id=? AND unit_code=?${lock ? " FOR UPDATE" : ""}`,
		[i, a.unit],
	);
	if (!run) fail(404, "Payroll tidak ditemukan.");
	return run;
}
export async function calculatePayroll(
	db: DB,
	a: Actor,
	run: number,
	expected: number,
	b: Input,
) {
	const r = await payroll(db, a, run, true);
	if (r.version !== expected) fail(412, "Versi payroll berubah.");
	if (!["draft", "returned"].includes(r.state) || r.created_by !== a.id)
		fail(409, "Payroll belum dapat dihitung ulang.");
	const employee = id(b.employeeId);
	const [emp] = await db.query(
		"SELECT id,user_id FROM employees WHERE id=? AND unit_code=?",
		[employee, a.unit],
	);
	if (!emp) fail(404, "Karyawan tidak ditemukan.");
	if (emp.user_id != null && Number(emp.user_id) === a.id)
		fail(403, "Petugas tidak dapat menghitung atau mengubah slip gaji dirinya sendiri.");
	const placements = await db.query(
		`SELECT p.id,p.monthly_salary FROM employee_placements p JOIN employees e ON e.id=p.employee_id
  WHERE p.employee_id=? AND e.unit_code=? AND p.starts<=LAST_DAY(CONCAT(?,'-01'))
   AND (p.ends IS NULL OR p.ends>=CONCAT(?,'-01')) ORDER BY p.starts DESC LIMIT 2`,
		[employee, a.unit, r.month_key, r.month_key],
	);
	const [p] = placements;
	if (!p) fail(422, "Penempatan karyawan tidak sesuai periode.");
	if (r.kind === "regular" && placements.length > 1)
		fail(
			422,
			"Perubahan penempatan dalam satu bulan memerlukan penghitungan per segmen sebelum payroll ini dapat diposting.",
		);
	const [time] = await db.query(
		"SELECT COUNT(*) days,COALESCE(SUM(overtime),0) overtime,COALESCE(SUM(status='unpaid_leave'),0) unpaid FROM attendance_records WHERE employee_id=? AND cutoff_id=?",
		[employee, r.cutoff_id],
	);
	if (!Number(time.days)) fail(422, "Presensi karyawan belum tersedia.");
	const [rule] = await db.query("SELECT * FROM payroll_rules WHERE id=?", [
		r.rule_id,
	]);
	const base =
		r.kind === "regular" ? cents(p.monthly_salary) : cents(b.thrAmount);
	const ot =
		r.kind === "regular"
			? multiply(qty(time.overtime, true), cents(rule.overtime_rate, true))
			: 0n;
	const unpaid =
		r.kind === "regular"
			? portion(base, BigInt(Number(time.unpaid)), BigInt(rule.work_days))
			: 0n;
	const allowance = cents(b.allowance ?? "0", true),
		withheld = cents(b.withholding ?? "0", true);
	const documentation = str(b.note, 200);
	const gross = base + ot + allowance - unpaid,
		takeHome = gross - withheld;
	if (takeHome <= 0n || takeHome >= 10n ** 18n || gross >= 10n ** 18n)
		fail(422, "Periksa total komponen dan potongan.");
	const allocations = rows(b.allocations),
		prepared = [];
	let total = 0n;
	for (const entry of allocations) {
		const category = str(entry.category),
			center = await master(db, a, entry.centerId, "cost_center");
		if (!["batch", "overhead", "admin"].includes(category))
			fail(422, "Kategori biaya tidak sah.");
		const amount = cents(entry.amount);
		total += amount;
		let batchId = null,
			hours = 0n;
		if (category === "batch") {
			hours = qty(entry.hours);
			const [batch] = await db.query(
				"SELECT id FROM payroll_batches WHERE id=? AND unit_code=? AND month_key=? AND center_id=?",
				[id(entry.batchId), a.unit, r.month_key, center.id],
			);
			if (!batch)
				fail(
					422,
					"Batch dan pusat biaya harus terverifikasi di unit serta bulan payroll.",
				);
			batchId = batch.id;
		}
		prepared.push([
			category,
			batchId,
			center.id,
			decimal(hours, 3),
			decimal(amount),
		]);
	}
	if (total !== gross)
		fail(422, "Alokasi biaya harus sama dengan bruto payroll.");
	const snapshot = JSON.stringify({
		rule: rule.version,
		workDays: rule.work_days,
		overtimeRate: rule.overtime_rate,
		time: {
			days: Number(time.days),
			overtime: time.overtime,
			unpaid: Number(time.unpaid),
		},
		documentation,
		allocation: prepared,
	});
	const [old] = await db.query(
		"SELECT id,snapshot FROM payroll_lines WHERE run_id=? AND employee_id=?",
		[run, employee],
	);
	if (old) {
		await db.query(
			"UPDATE payroll_lines SET placement_id=?,base_pay=?,OT_pay=?,allowance=?,unpaid=?,gross=?,withholding=?,take_home=?,snapshot=? WHERE id=?",
			[
				p.id,
				...[base, ot, allowance, unpaid, gross, withheld, takeHome].map((n) =>
					decimal(n),
				),
				snapshot,
				old.id,
			],
		);
		await db.query("DELETE FROM payroll_allocations WHERE line_id=?", [old.id]);
	} else
		await db.query(
			"INSERT INTO payroll_lines(run_id,employee_id,placement_id,base_pay,OT_pay,allowance,unpaid,gross,withholding,take_home,snapshot) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
			[
				run,
				employee,
				p.id,
				...[base, ot, allowance, unpaid, gross, withheld, takeHome].map((n) =>
					decimal(n),
				),
				snapshot,
			],
		);
	const [line] = await db.query(
		"SELECT id FROM payroll_lines WHERE run_id=? AND employee_id=?",
		[run, employee],
	);
	for (const [i, val] of prepared.entries())
		await db.query("INSERT INTO payroll_allocations VALUES(?,?,?,?,?,?,?)", [
			line.id,
			i + 1,
			...val,
		]);
	await db.query(
		"INSERT INTO payroll_line_revisions(line_id,run_version,actor_id,data) VALUES(?,?,?,?)",
		[
			line.id,
			expected + 1,
			a.id,
			JSON.stringify({
				snapshot: JSON.parse(snapshot),
				base: decimal(base),
				overtime: decimal(ot),
				allowance: decimal(allowance),
				unpaid: decimal(unpaid),
				withholding: decimal(withheld),
				gross: decimal(gross),
				takeHome: decimal(takeHome),
			}),
		],
	);
	await db.query(
		"UPDATE payroll_runs SET state='draft',verified_by=NULL,version=version+1 WHERE id=?",
		[run],
	);
	await audit(
		db,
		a,
		"payroll.calculate",
		`${run} v${expected + 1} karyawan ${employee}`,
	);
	return { id: line.id, version: expected + 1 };
}
async function post(
	db: DB,
	a: Actor,
	run: number,
	expected: number,
	token: string,
) {
	await db.query("SELECT code FROM units WHERE code=? FOR UPDATE", [a.unit]);
	const first = await payroll(db, a, run);
	const [period] = await db.query(
		"SELECT closed FROM accounting_periods WHERE month_key=? LOCK IN SHARE MODE",
		[first.month_key],
	);
	const r = await payroll(db, a, run, true);
	const hash = digest(`payroll:${run}:${expected}`);
	const [seen] = await db.query(
		"SELECT payload_hash FROM m3_commands WHERE actor_id=? AND command_key=?",
		[a.id, token],
	);
	if (seen && seen.payload_hash !== hash)
		fail(409, "Kunci permintaan sudah dipakai.");
	const [posted] = await db.query(
		"SELECT e.id eventId,j.id journalId FROM posting_events e JOIN journal_entries j ON j.event_id=e.id WHERE e.payroll_id=?",
		[run],
	);
	if (posted) {
		if (expected !== r.version - 1) fail(412, "Versi persetujuan berbeda.");
		if (!seen)
			await db.query("INSERT INTO m3_commands VALUES(?,?,?,?)", [
				a.id,
				token,
				hash,
				posted.eventId,
			]);
		return posted;
	}
	if (!period || period.closed) fail(409, "Periode akuntansi belum terbuka.");
	if (r.version !== expected) fail(412, "Versi payroll berubah.");
	if (r.state !== "approved") fail(409, "Payroll belum disetujui.");
	const results = await db.query(
		"SELECT id,gross,withholding,take_home FROM payroll_lines WHERE run_id=? ORDER BY id",
		[run],
	);
	if (!results.length) fail(409, "Payroll belum berisi karyawan.");
	const e = await db.query("INSERT INTO posting_events(payroll_id) VALUES(?)", [
			run,
		]),
		eventId = Number(e.insertId);
	const legs = new Map<string, bigint>();
	for (const l of results) {
		const allocations = await db.query(
			"SELECT category,amount FROM payroll_allocations WHERE line_id=?",
			[l.id],
		);
		const sum = allocations.reduce(
			(n: bigint, x: { amount: string }) => n + cents(x.amount),
			0n,
		);
		if (sum !== cents(l.gross))
			fail(409, "Alokasi biaya tidak cocok dengan bruto.");
		for (const x of allocations)
			addLeg(
				legs,
				x.category === "batch"
					? "1311"
					: x.category === "overhead"
						? "5201"
						: "5202",
				cents(x.amount),
			);
		const net = cents(l.take_home),
			tax = cents(l.withholding, true);
		await recordOpenItem(db, eventId, a.unit, "SALARY", l.id, decimal(net));
		if (tax)
			await recordOpenItem(
				db,
				eventId,
				a.unit,
				"DEDUCTION",
				l.id,
				decimal(tax),
			);
		addLeg(legs, "2201", -net);
		addLeg(legs, "2202", -tax);
	}
	const journalId = await writeJournal(db, a.unit, eventId, r.day, legs);
	await db.query(
		"UPDATE payroll_runs SET state='posted',version=version+1 WHERE id=?",
		[run],
	);
	await db.query("INSERT INTO m3_commands VALUES(?,?,?,?)", [
		a.id,
		token,
		hash,
		eventId,
	]);
	await db.query(
		"UPDATE production_batches b JOIN (SELECT DISTINCT a.batch_id FROM payroll_allocations a JOIN payroll_lines l ON l.id=a.line_id WHERE l.run_id=? AND a.batch_id IS NOT NULL) affected ON affected.batch_id=b.id SET b.state='returned',b.version=b.version+1 WHERE b.state IN ('submitted','approved','final')",
		[run],
	);
	await audit(db, a, "payroll.post", `${run} v${expected + 1}`);
	return { eventId, journalId };
}
export function payrollRoutes(app: App, pool: Pool) {
	correctionRoutes(app, pool);
	const run = scoped(pool);
	app.get("/payroll/dashboard", (req) =>
		run(req, "payroll.read", payrollDashboard),
	);
	app.get("/payroll", (req) =>
		run(req, "read", async (db, a) => {
			if (
				!a.permissions.includes("payroll.read") &&
				!a.permissions.includes("payroll.batch")
			)
				fail(403, "Akses payroll tidak tersedia.");
			if (!a.permissions.includes("payroll.read"))
				return {
					runs: [],
					rules: [],
					employees: [],
					batches: await db.query(
						"SELECT id,reference,month_key,center_id FROM payroll_batches WHERE unit_code=? ORDER BY id DESC",
						[a.unit],
					),
				};
			const runs = await db.query(
				"SELECT r.id,r.month_key,r.kind,r.state,r.version,r.created_by,r.verified_by,DATE_FORMAT(r.posting_date,'%Y-%m-%d') posting_date,j.id journal_id FROM payroll_runs r LEFT JOIN posting_events e ON e.payroll_id=r.id LEFT JOIN journal_entries j ON j.event_id=e.id WHERE r.unit_code=? ORDER BY r.id DESC",
				[a.unit],
			);
			const rules = await db.query(
				"SELECT id,version,DATE_FORMAT(effective_from,'%Y-%m-%d') effective_from,work_days,overtime_rate FROM payroll_rules WHERE unit_code=? ORDER BY effective_from DESC",
				[a.unit],
			);
			const batches = await db.query(
				"SELECT id,reference,month_key,center_id FROM payroll_batches WHERE unit_code=? ORDER BY id DESC",
				[a.unit],
			);
			const employees = await db.query(
				"SELECT id,number,name FROM employees WHERE unit_code=? ORDER BY number",
				[a.unit],
			);
			return { runs, rules, batches, employees };
		}),
	);
	app.get("/payroll/runs/:id", (req) =>
		run(req, "payroll.read", async (db, a) => {
			const r = await payroll(db, a, key(req));
			const lines = await db.query(
				`SELECT l.*,${correctedAmounts},e.name,o.outstanding_amount salary_balance,d.outstanding_amount deduction_balance
   FROM payroll_lines l JOIN employees e ON e.id=l.employee_id LEFT JOIN posting_events p ON p.payroll_id=l.run_id
   LEFT JOIN open_items o ON o.event_id=p.id AND o.source_line=l.id AND o.kind='SALARY' LEFT JOIN open_items d ON d.event_id=p.id AND d.source_line=l.id AND d.kind='DEDUCTION' ${correctionTotals} WHERE l.run_id=?`,
				[r.id],
			);
			const allocations = await db.query(
				"SELECT a.*, a.amount+COALESCE((SELECT SUM(c.cost_delta) FROM payroll_corrections c WHERE c.line_id=a.line_id AND c.sequence=a.sequence AND c.state='posted'),0) effective_amount,b.reference batch,m.name center FROM payroll_allocations a JOIN payroll_lines l ON l.id=a.line_id JOIN master_records m ON m.id=a.center_id LEFT JOIN payroll_batches b ON b.id=a.batch_id WHERE l.run_id=? ORDER BY a.line_id,a.sequence",
				[r.id],
			);
			const history = await db.query(
				"SELECT action,details,actor_role role_code,created_at FROM audit_entries WHERE unit_code=? AND action LIKE 'payroll.%' AND (details=? OR details LIKE ?) ORDER BY id",
				[a.unit, String(r.id), `${r.id} %`],
			);
			const revisions = await db.query(
				"SELECT s.line_id,s.run_version,s.data,s.created_at FROM payroll_line_revisions s JOIN payroll_lines l ON l.id=s.line_id WHERE l.run_id=? ORDER BY s.run_version",
				[r.id],
			);
			const corrections = await db.query(
				"SELECT c.*,DATE_FORMAT(c.posting_date,'%Y-%m-%d') day,j.id journal_id FROM payroll_corrections c LEFT JOIN posting_events e ON e.correction_id=c.id LEFT JOIN journal_entries j ON j.event_id=e.id WHERE c.run_id=? ORDER BY c.id DESC",
				[r.id],
			);
			const components=[];
if(a.permissions.includes("payroll.write")&&["draft","returned"].includes(r.state)&&a.id===r.created_by){
 const [rule]=await db.query("SELECT work_days,overtime_rate FROM payroll_rules WHERE id=?",[r.rule_id]);
 const covered=await db.query(`SELECT e.id,p.monthly_salary,p.center_id,t.overtime,t.unpaid FROM employees e JOIN employee_placements p ON p.employee_id=e.id JOIN
 (SELECT employee_id,SUM(overtime) overtime,SUM(status='unpaid_leave') unpaid FROM attendance_records WHERE cutoff_id=? GROUP BY employee_id) t ON t.employee_id=e.id
 WHERE e.unit_code=? AND p.starts<=LAST_DAY(CONCAT(?,'-01')) AND (p.ends IS NULL OR p.ends>=CONCAT(?,'-01')) ORDER BY p.starts DESC`,[r.cutoff_id,a.unit,r.month_key,r.month_key]);
 for(const p of covered){
 const base=cents(p.monthly_salary);
 components.push({employee_id:p.id,center_id:p.center_id,salary:p.monthly_salary,lembur:decimal(multiply(qty(p.overtime,true),cents(rule.overtime_rate,true))),unpaid:decimal(portion(base,BigInt(Number(p.unpaid)),BigInt(rule.work_days)))});
 }
}
return { run: r, lines, allocations, history, revisions, corrections,components };
		}),
	);
	app.get("/payroll/employees/:id/slips", (req) =>
		run(req, "payroll.read", (db, a) =>
			db.query(
				`SELECT r.id run_id,r.kind,r.month_key,e.name,l.base_pay,l.OT_pay,l.allowance,l.unpaid,l.gross,l.withholding,l.take_home,${correctedAmounts},o.outstanding_amount,p.id event_id
 FROM payroll_lines l JOIN payroll_runs r ON r.id=l.run_id JOIN employees e ON e.id=l.employee_id JOIN posting_events p ON p.payroll_id=r.id
 JOIN open_items o ON o.event_id=p.id AND o.kind='SALARY' AND o.source_line=l.id ${correctionTotals} WHERE r.unit_code=? AND l.employee_id=? ORDER BY r.month_key DESC`,
				[a.unit, key(req)],
			),
		),
	);
	app.post("/payroll/rules", (req) =>
		run(req, "payroll.config", async (db, a) => {
			const b = body(req),
				rev = str(b.version, 32),
				days = id(b.workDays);
			if (days > 31) fail(422, "Hari kerja maksimum 31.");
			const r = await db.query(
				"INSERT INTO payroll_rules(unit_code,version,effective_from,work_days,overtime_rate) VALUES(?,?,?,?,?)",
				[
					a.unit,
					rev,
					date(b.effectiveFrom),
					days,
					decimal(cents(b.overtimeRate, true)),
				],
			);
			await audit(db, a, "payroll.rule", rev);
			return { id: Number(r.insertId) };
		}),
	);
	app.post("/payroll/batches", (req) =>
		run(req, "payroll.batch", async (db, a) => {
			const b = body(req),
				center = await master(db, a, b.centerId, "cost_center"),
				month = str(b.month, 7);
			date(`${month}-01`);
			const r = await db.query(
				"INSERT INTO payroll_batches(unit_code,reference,month_key,center_id,verified_by) VALUES(?,?,?,?,?)",
				[a.unit, reference(b.reference), month, center.id, a.id],
			);
			return { id: Number(r.insertId) };
		}),
	);
	app.post("/payroll/runs", (req) =>
		run(req, "payroll.write", async (db, a) => {
			const b = body(req),
				day = date(b.postingDate),
				month = day.slice(0, 7),
				kind = str(b.kind);
			if (!["regular", "thr"].includes(kind))
				fail(422, "Jenis payroll tidak sah.");
			await lockPeriod(db, day);
			const [c] = await db.query(
				"SELECT id FROM attendance_cutoffs WHERE unit_code=? AND month_key=? AND closed_at IS NOT NULL",
				[a.unit, month],
			);
			if (!c) fail(409, "Validasi dan tutup presensi sebelum membuat payroll.");
			const [rule] = await db.query(
				"SELECT id FROM payroll_rules WHERE unit_code=? AND effective_from<=? ORDER BY effective_from DESC LIMIT 1",
				[a.unit, day],
			);
			if (!rule) fail(409, "Aturan payroll belum berlaku.");
			const r = await db.query(
				"INSERT INTO payroll_runs(unit_code,cutoff_id,rule_id,month_key,kind,posting_date,created_by) VALUES(?,?,?,?,?,?,?)",
				[a.unit, c.id, rule.id, month, kind, day, a.id],
			);
			await audit(db, a, "payroll.create", String(r.insertId));
			return { id: Number(r.insertId), version: 1 };
		}),
	);
	app.post("/payroll/runs/:id/calculate", (req) =>
		run(req, "payroll.write", (db, a) =>
			calculatePayroll(db, a, key(req), version(req), body(req)),
		),
	);
	for (const action of ["verify", "approve", "return"]) {
		app.post(`/payroll/runs/:id/${action}`, (req) =>
			run(
				req,
				action === "verify" ? "payroll.verify" : "payroll.approve",
				async (db, a) => {
					const r = await payroll(db, a, key(req), true);
					const expected = version(req),
						note = str(body(req).note, 150);
					if (r.version !== expected) fail(412, "Versi payroll berubah.");
					if (a.id === r.created_by)
						fail(403, "Penyusun tidak dapat mengesahkan payroll sendiri.");
					if (action === "approve" && r.verified_by != null && Number(r.verified_by) === a.id)
						fail(403, "Penyetuju payroll harus berbeda dari verifikator.");
					const [selfSlip] = await db.query(
						"SELECT l.id FROM payroll_lines l JOIN employees e ON e.id=l.employee_id WHERE l.run_id=? AND e.user_id=? LIMIT 1",
						[r.id, a.id],
					);
					if (selfSlip)
						fail(403, "Petugas tidak dapat memverifikasi atau menyetujui payroll yang memuat slip dirinya sendiri.");
					const next =
						action === "verify"
							? "verified"
							: action === "approve"
								? "approved"
								: "returned";
					if (
						(action === "verify" && r.state !== "draft") ||
						(action === "approve" && r.state !== "verified") ||
						(action === "return" &&
							!["draft", "verified", "approved"].includes(r.state))
					)
						fail(409, "Status payroll tidak sesuai.");
					if (action === "verify") {
						const [missing] = await db.query(
							"SELECT employee_id FROM attendance_records a WHERE cutoff_id=? AND NOT EXISTS(SELECT 1 FROM payroll_lines l WHERE l.run_id=? AND l.employee_id=a.employee_id) LIMIT 1",
							[r.cutoff_id, r.id],
						);
						const [any] = await db.query(
							"SELECT id FROM payroll_lines WHERE run_id=? LIMIT 1",
							[r.id],
						);
						if ((r.kind === "regular" && missing) || !any)
							fail(
								409,
								"Masih ada karyawan dengan presensi yang belum dihitung.",
							);
					}
					if (action === "verify")
						await db.query(
							"UPDATE payroll_runs SET state=?,verified_by=?,version=version+1 WHERE id=?",
							[next, a.id, r.id],
						);
					else if (action === "return")
						await db.query(
							"UPDATE payroll_runs SET state=?,verified_by=NULL,version=version+1 WHERE id=?",
							[next, r.id],
						);
					else
						await db.query(
							"UPDATE payroll_runs SET state=?,version=version+1 WHERE id=?",
							[next, r.id],
						);
					await audit(
						db,
						a,
						`payroll.${action}`,
						`${r.id} v${expected + 1} ${note}`,
					);
					return { id: r.id, state: next, version: expected + 1 };
				},
			),
		);
	}
	app.post("/payroll/runs/:id/post", (req) =>
		run(req, "payroll.post", (db, a) => {
			checkEmptyCommand(req.body);
			return post(
				db,
				a,
				key(req),
				version(req),
				commandToken(req.headers["idempotency-key"]),
			);
		}),
	);
}
