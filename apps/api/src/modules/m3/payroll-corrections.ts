import type { Pool } from "mariadb";
import {
	audit,
	body,
	fail,
	id,
	str,
	type Actor,
} from "../../core/foundation.ts";
import { checkBatchDate } from "../production/chronology.ts";
import { cents, date, decimal, reference } from "../purchase/common.ts";
import { checkAvailableLiability } from "./finance.ts";
import {
	checkEmptyCommand,
	key,
	lockPeriod,
	scoped,
	writeJournal,
	type App,
	type DB,
	type Input,
} from "./shared.ts";

async function checkChronology(db: DB, line: number, day: string) {
	const [later] = await db.query(
		`SELECT 1 FROM payroll_corrections WHERE line_id=? AND state='posted' AND posting_date>?
 UNION ALL SELECT 1 FROM payment_settlements s JOIN open_items o ON o.id=s.open_item_id
 JOIN bank_transactions b ON b.id=s.bank_tx_id WHERE o.source_line=? AND o.kind IN ('SALARY','DEDUCTION') AND COALESCE(s.posting_date,b.posting_date)>? LIMIT 1`,
		[line, day, line, day],
	);
	if (later)
		fail(
			409,
			"Tanggal koreksi mendahului koreksi atau pelunasan slip yang sudah tercatat.",
		);
}

async function submit(db: DB, a: Actor, run: number, b: Input) {
	const line = id(b.lineId),
		seq = id(b.sequence),
		ref = reference(b.reference),
		day = date(b.date),
		reason = str(b.note, 200);
	const amount = cents(b.amount, true),
		tax = cents(b.withholding, true);
	const [source] = await db.query(
		`SELECT r.id,DATE_FORMAT(r.posting_date,'%Y-%m-%d') day,l.gross,l.withholding,al.amount,e.user_id
 FROM payroll_runs r JOIN payroll_lines l ON l.run_id=r.id JOIN employees e ON e.id=l.employee_id JOIN payroll_allocations al ON al.line_id=l.id
 WHERE r.unit_code=? AND r.id=? AND l.id=? AND al.sequence=? AND r.state='posted' FOR UPDATE`,
		[a.unit, run, line, seq],
	);
	if (!source) fail(404, "Alokasi pada payroll terposting tidak ditemukan.");
	if (source.user_id != null && Number(source.user_id) === a.id)
		fail(403, "Petugas tidak dapat mengajukan koreksi gaji untuk dirinya sendiri.");
	const [old] = await db.query(
		"SELECT *,DATE_FORMAT(posting_date,'%Y-%m-%d') day FROM payroll_corrections WHERE run_id=? AND reference=?",
		[run, ref],
	);
	if (old) {
		if (
			old.line_id !== line ||
			old.sequence !== seq ||
			old.day !== day ||
			old.reason !== reason ||
			old.after_amount !== decimal(amount) ||
			old.after_withholding !== decimal(tax)
		)
			fail(409, "Referensi koreksi sudah dipakai dengan rincian lain.");
		return { id: old.id };
	}
	await lockPeriod(db, day);
	if (day < source.day) fail(422, "Tanggal koreksi mendahului payroll asal.");
	await checkChronology(db, line, day);
	const [pending] = await db.query(
		"SELECT id FROM payroll_corrections WHERE line_id=? AND state IN ('submitted','verified','approved') LIMIT 1",
		[line],
	);
	if (pending)
		fail(409, "Selesaikan koreksi yang masih terbuka untuk slip ini.");
	const [base] = await db.query(
		`SELECT CAST(? AS DECIMAL(18,2))+COALESCE(SUM(IF(sequence=?,cost_delta,0)),0) amount,
 CAST(? AS DECIMAL(18,2))+COALESCE(SUM(cost_delta),0) gross,
 CAST(? AS DECIMAL(18,2))+COALESCE(SUM(tax_delta),0) withholding FROM payroll_corrections WHERE line_id=? AND state='posted'`,
		[source.amount, seq, source.gross, source.withholding, line],
	);
	const gross = cents(base.gross, true) + amount - cents(base.amount, true);
	if (gross < tax || gross >= 10n ** 18n)
		fail(
			422,
			"Bruto terkoreksi harus mencukupi potongan dan dalam batas nominal.",
		);
	if (base.amount === decimal(amount) && base.withholding === decimal(tax))
		fail(409, "Tidak ada selisih terhadap slip terkini.");
	const result = await db.query(
		`INSERT INTO payroll_corrections(run_id,line_id,sequence,reference,posting_date,reason,before_amount,after_amount,before_withholding,after_withholding,created_by)
 VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
		[
			run,
			line,
			seq,
			ref,
			day,
			reason,
			base.amount,
			decimal(amount),
			base.withholding,
			decimal(tax),
			a.id,
		],
	);
	await audit(
		db,
		a,
		"payroll.correction.submit",
		run + " " + ref + " " + reason,
	);
	return { id: Number(result.insertId) };
}

interface Liability {
	id: number;
	outstanding_amount: string;
	kind: string;
}
async function adjust(db: DB, item: Liability, delta: bigint) {
	if (!delta) return;
	if (delta < 0n) await checkAvailableLiability(db, item, -delta);
	await db.query(
		"UPDATE open_items SET adjustment_amount=adjustment_amount+CAST(? AS DECIMAL(18,2)),outstanding_amount=outstanding_amount+CAST(? AS DECIMAL(18,2)) WHERE id=?",
		[decimal(delta), decimal(delta), item.id],
	);
}
interface Correction {
	id: number;
	line_id: number;
	run_id: number;
	day: string;
	base_event: number;
	state: string;
	category: string;
	batch_id: number | null;
	reference: string;
	before_amount: string;
	after_amount: string;
	before_withholding: string;
	after_withholding: string;
}
async function post(db: DB, a: Actor, c: Correction) {
	const [seen] = await db.query(
		"SELECT e.id eventId,j.id journalId FROM posting_events e JOIN journal_entries j ON j.event_id=e.id WHERE e.correction_id=?",
		[c.id],
	);
	if (seen) return seen;
	if (c.state !== "approved") fail(409, "Koreksi belum disetujui.");
	await lockPeriod(db, c.day);
	const items: Liability[] = await db.query(
		"SELECT id,kind,outstanding_amount FROM open_items WHERE event_id=? AND source_line=? AND kind IN ('SALARY','DEDUCTION') ORDER BY id FOR UPDATE",
		[c.base_event, c.line_id],
	);
	const salary = items.find((i) => i.kind === "SALARY"),
		deduction = items.find((i) => i.kind === "DEDUCTION");
	if (!salary) fail(409, "Utang gaji asal tidak ditemukan.");
	await checkChronology(db, c.line_id, c.day);
	const [prior] = await db.query(
		"SELECT COALESCE(SUM(claim_delta),0) balance FROM payroll_corrections WHERE line_id=? AND state='posted'",
		[c.line_id],
	);
	const claim = cents(prior.balance, true),
		owed = cents(salary.outstanding_amount, true);
	const cost = cents(c.after_amount, true) - cents(c.before_amount, true),
		tax = cents(c.after_withholding, true) - cents(c.before_withholding, true);
	if (c.batch_id && cost) {
		await db.query("SELECT id FROM payroll_batches WHERE id=? FOR UPDATE", [
			c.batch_id,
		]);
		await checkBatchDate(db, c.batch_id, c.day);
	}
	const netOutstanding = owed - claim + cost - tax;
	const salaryDelta = (netOutstanding > 0n ? netOutstanding : 0n) - owed;
	const claimDelta = (netOutstanding < 0n ? -netOutstanding : 0n) - claim;
	if (tax < -cents(deduction?.outstanding_amount ?? "0", true))
		fail(
			409,
			"Potongan sudah disetor. Selesaikan pemulihan setoran sebelum mengurangi kewajiban.",
		);
	await adjust(db, salary, salaryDelta);
	if (deduction) await adjust(db, deduction, tax);
	else if (tax > 0n)
		await db.query(
			"INSERT INTO open_items(event_id,unit_code,kind,source_line,original_amount,outstanding_amount,adjustment_amount) VALUES(?,?,'DEDUCTION',?,0,?,?)",
			[c.base_event, a.unit, c.line_id, decimal(tax), decimal(tax)],
		);
	const result = await db.query(
		"INSERT INTO posting_events(correction_id) VALUES(?)",
		[c.id],
	);
	const eventId = Number(result.insertId);
	const account =
		c.category === "batch"
			? "1311"
			: c.category === "overhead"
				? "5201"
				: "5202";
	const journalId = await writeJournal(
		db,
		a.unit,
		eventId,
		c.day,
		new Map([
			[account, cost],
			["2201", -salaryDelta],
			["2202", -tax],
			["1131", claimDelta],
		]),
	);
	await db.query(
		"UPDATE payroll_corrections SET state='posted',salary_delta=?,claim_delta=? WHERE id=?",
		[decimal(salaryDelta), decimal(claimDelta), c.id],
	);
	if (c.batch_id && cost)
		await db.query(
			"UPDATE production_batches SET state='returned',version=version+1 WHERE id=? AND state IN ('submitted','approved','final')",
			[c.batch_id],
		);
	await audit(
		db,
		a,
		"payroll.correction.post",
		c.run_id + " " + c.reference + " jurnal " + journalId,
	);
	return { eventId, journalId };
}

export function correctionRoutes(app: App, pool: Pool) {
	const run = scoped(pool);
	app.post("/payroll/runs/:id/corrections", (req) =>
		run(req, "payroll.write", (db, a) => submit(db, a, key(req), body(req))),
	);
	for (const action of ["verify", "approve", "reject", "post"]) {
		app.post("/payroll/corrections/:id/" + action, (req) =>
			run(
				req,
				"payroll." + (action === "reject" ? "approve" : action),
				async (db, a) => {
					const note = action === "reject" ? str(body(req).note, 150) : "";
					if (action !== "reject") checkEmptyCommand(req.body);
					const [c] = await db.query(
						`SELECT c.*,DATE_FORMAT(c.posting_date,'%Y-%m-%d') day,e.id base_event,al.category,al.batch_id,emp.user_id
   FROM payroll_runs r JOIN payroll_corrections c ON c.run_id=r.id JOIN posting_events e ON e.payroll_id=r.id
   JOIN payroll_lines pl ON pl.id=c.line_id JOIN employees emp ON emp.id=pl.employee_id
   JOIN payroll_allocations al ON al.line_id=c.line_id AND al.sequence=c.sequence
   WHERE r.unit_code=? AND c.id=? FOR UPDATE`,
						[a.unit, key(req)],
					);
					if (!c) fail(404, "Koreksi payroll tidak ditemukan.");
					if (action === "post") return post(db, a, c);
					if (c.user_id != null && Number(c.user_id) === a.id)
						fail(403, "Petugas tidak dapat memverifikasi atau menyetujui koreksi gaji dirinya sendiri.");
					if (
						c.created_by === a.id ||
						(action === "approve" && c.verified_by === a.id)
					)
						fail(403, "Pemeriksaan koreksi memerlukan petugas independen.");
					if (action === "reject") {
						if (!["submitted", "verified", "approved"].includes(c.state))
							fail(409, "Koreksi sudah ditutup.");
						await db.query(
							"UPDATE payroll_corrections SET state='rejected' WHERE id=?",
							[c.id],
						);
					} else {
						const verify = action === "verify";
						if (c.state !== (verify ? "submitted" : "verified"))
							fail(409, "Tahap koreksi tidak sesuai.");
						await db.query(
							verify
								? "UPDATE payroll_corrections SET state='verified',verified_by=? WHERE id=?"
								: "UPDATE payroll_corrections SET state='approved',approved_by=? WHERE id=?",
							[a.id, c.id],
						);
					}
					await audit(
						db,
						a,
						"payroll.correction." + action,
						c.run_id + " " + c.reference + " " + note,
					);
					return { id: c.id };
				},
			),
		);
	}
}
