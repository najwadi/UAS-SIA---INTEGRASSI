import {positions,setPosition} from "./hr/positions.ts";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool, PoolConnection } from "mariadb";
import {
	actor,
	audit,
	body,
	fail,
	id,
	str,
	transaction,
	version,
	type Actor,
} from "../core/foundation.ts";
import {mastersWithRates,setRate} from "./item-rates.ts";
import { periodHasPurchaseDifferences } from "./purchase/reconcile.ts";
import { productionDifferences } from "./production/reconcile.ts";
import { salesDifferences } from "./sales/reconcile.ts";
import type {Handler} from "./sales/core.ts";
import { salesRoutes } from "./sales/routes.ts";
import { productionRoutes } from "./production/routes.ts";
import { purchaseRoutes } from "./purchase/routes.ts";
import { m3PeriodHasDifferences } from "./m3/reconcile.ts";
import { ppeDifferences } from "./hr/reconcile.ts";
import { supportRoutes } from "./hr/routes.ts";
import { reportingRoutes } from "./reporting/routes.ts";
import { hrRoutes } from "./m3/hr.ts";
import { payrollRoutes } from "./m3/payroll.ts";
import { financeRoutes } from "./m3/finance.ts";
import { authentication } from "../auth/routes.ts";
import { checkFields, lockDoc, openingFields, postOpening } from "./ledger.ts";
export async function foundation(app: FastifyInstance, pool: Pool, createContract?:Handler) {
	app.addHook("onRequest", async (req, reply) => {
		reply.header("Cache-Control", "no-store");
		if (req.method !== "GET" && req.headers["x-andira-client"] !== "portal")
			fail(403, "Header permintaan portal diperlukan.");
	});
	app.setErrorHandler(
		(err: Error & { statusCode?: number; errno?: number }, _req, reply) => {
			const status =
				err.statusCode ??
				(err.errno === 1062
					? 409
					: err.errno === 1213 || err.errno === 1205
						? 503
						: 500);
			reply.code(status).send({
				message: err.statusCode
					? err.message
					: status === 409
						? "Kode atau dokumen sudah ada."
						: status === 503
							? "Transaksi sibuk. Coba kembali."
							: "Operasi gagal. Periksa koneksi dan konfigurasi database.",
			});
		},
	);
	authentication(app, pool);
	purchaseRoutes(app, pool);
	productionRoutes(app, pool);
	salesRoutes(app, pool,createContract);
	hrRoutes(app, pool);
	supportRoutes(app, pool);
	reportingRoutes(app, pool);
	payrollRoutes(app, pool);
	financeRoutes(app, pool);
	const run = <T>(
		req: FastifyRequest,
		p: string,
		fn: (db: PoolConnection, a: Actor) => Promise<T>,
	) => transaction(pool, async (db) => fn(db, await actor(db, req, p)));
	const docId = (req: FastifyRequest) => id((req.params as { id: string }).id);
	app.get("/positions",req=>run(req,"master",(db,a)=>positions(db,a.unit)));
 app.post("/positions",req=>run(req,"master",(db,a)=>setPosition(db,a,body(req))));
 app.get("/masters",(req)=>run(req,"read",mastersWithRates));
 app.post("/masters/:id/rates",(req)=>run(req,"master",(db,a)=>setRate(db,a,docId(req),body(req))));
 app.post("/masters", (req) =>
		run(req, "master", async (db, a) => {
			const b = body(req),
				kind = str(b.kind),
				code = str(b.code, 32).toUpperCase(),
				name = str(b.name);
			if (
				![
					"item",
					"location",
					"account",
					"cost_center",
					"party",
					"uom",
				].includes(kind)
			)
				fail(422, "Jenis master tidak valid.");
			const uom = kind === "item" ? str(b.uom, 32) : null;
			if (
				uom &&
				!(
					await db.query(
						"SELECT id FROM master_records WHERE kind='uom' AND code=? AND unit_code=? AND active=1 LOCK IN SHARE MODE",
						[uom, a.unit],
					)
				).length
			)
				fail(422, "Satuan tidak aktif.");
			const result = await db.query(
				"INSERT INTO master_records(unit_code,kind,code,name,uom) VALUES(?,?,?,?,?)",
				[a.unit, kind, code, name, uom],
			);
			await audit(db, a, "master.create", `${kind} ${code}`);
			return { id: Number(result.insertId) };
		}),
	);
	app.patch("/masters/:id", (req) =>
		run(req, "master", async (db, a) => {
			const b = body(req),
				key = docId(req);
			if (typeof b.active !== "boolean") fail(422, "Status aktif diperlukan.");
			const [record] = await db.query(
				"SELECT kind,code,uom FROM master_records WHERE unit_code=? AND id=? FOR UPDATE",
				[a.unit, key],
			);
			if (!record) fail(404, "Master tidak ditemukan.");
			if (
				!b.active &&
				record.kind === "uom" &&
				(
					await db.query(
						"SELECT id FROM master_records WHERE unit_code=? AND kind='item' AND uom=? AND active=1 LIMIT 1",
						[a.unit, record.code],
					)
				).length
			)
				fail(409, "Satuan masih digunakan oleh barang aktif.");
			if (
				b.active &&
				record.kind === "item" &&
				!(
					await db.query(
						"SELECT id FROM master_records WHERE unit_code=? AND kind='uom' AND code=? AND active=1 LOCK IN SHARE MODE",
						[a.unit, record.uom],
					)
				).length
			)
				fail(422, "Aktifkan satuan barang terlebih dahulu.");
			const result = await db.query(
				"UPDATE master_records SET name=?,active=?,version=version+1 WHERE id=? AND unit_code=? AND version=?",
				[str(b.name), b.active, key, a.unit, version(req)],
			);
			if (!result.affectedRows) fail(412, "Master atau versi tidak sesuai.");
			await audit(db, a, "master.update", String(key));
			return { ok: true };
		}),
	);
	app.get("/accounting/trial-balance", (req) =>
		run(req, "read", (db, a) =>
			db.query(
				`SELECT m.code,m.name,SUM(l.debit) debit,SUM(l.credit) credit,SUM(l.debit-l.credit) balance
 FROM journal_lines l JOIN master_records m ON m.id=l.account_id WHERE m.unit_code=? GROUP BY m.id,m.code,m.name ORDER BY m.code`,
				[a.unit],
			),
		),
	);
	app.get("/documents/:id", (req) =>
		run(req, "read", async (db, a) => {
			const [row] = await db.query(
				`SELECT d.id,COALESCE(d.number,CONCAT('SA-',d.id)) number,d.unit_code unit,d.state,d.version,d.created_by,d.approved_by,DATE_FORMAT(d.effective_date,'%Y-%m-%d') date,d.lot,d.qty,d.amount,d.item_id itemId,d.location_id locationId,d.debit_id debitId,d.credit_id creditId FROM documents d WHERE id=? AND unit_code=?`,
				[docId(req), a.unit],
			);
			if (!row) fail(404, "Dokumen tidak ditemukan.");
			return row;
		}),
	);
	app.get("/documents", (req) =>
		run(req, "read", (db, a) =>
			db.query(
				"SELECT id,COALESCE(number,CONCAT('SA-',id)) number,state,version,DATE_FORMAT(effective_date,'%Y-%m-%d') date,lot,qty,amount,created_by,approved_by FROM documents WHERE unit_code=? ORDER BY id DESC",
				[a.unit],
			),
		),
	);
	app.post("/documents", (req) =>
		run(req, "write", async (db, a) => {
			const fields = openingFields(body(req));
			await checkFields(db, a, fields);
			const month = String(fields[0]).slice(0, 7);
			await db.query(
				"INSERT INTO document_series VALUES(?,?,1) ON DUPLICATE KEY UPDATE last_number=last_number+1",
				[a.unit, month],
			);
			const [series] = await db.query(
				"SELECT last_number FROM document_series WHERE unit_code=? AND month_key=?",
				[a.unit, month],
			);
			const number = [
				"SA",
				a.unit,
				month.replace("-", ""),
				String(series.last_number).padStart(5, "0"),
			].join("-");
			const r = await db.query(
				"INSERT INTO documents(number,unit_code,created_by,effective_date,item_id,location_id,lot,qty,amount,debit_id,credit_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
				[number, a.unit, a.id, ...fields],
			);
			const key = Number(r.insertId);
			await audit(db, a, "create", "Saldo awal", key);
			return { id: key, version: 1 };
		}),
	);
	app.patch("/documents/:id", (req) =>
		run(req, "write", async (db, a) => {
			const key = docId(req),
				d = await lockDoc(db, a, key);
			if (d.state !== "draft" || d.created_by !== a.id)
				fail(409, "Hanya draf milik penyusun yang bisa diubah.");
			if (d.version !== version(req)) fail(412, "Versi dokumen berubah.");
			const fields = openingFields(body(req));
			if (String(fields[0]).slice(0, 7) !== d.period)
				fail(422, "Tanggal revisi harus berada dalam bulan seri dokumen.");
			await checkFields(db, a, fields);
			await db.query(
				"UPDATE documents SET effective_date=?,item_id=?,location_id=?,lot=?,qty=?,amount=?,debit_id=?,credit_id=?,version=version+1 WHERE id=?",
				[...fields, key],
			);
			await audit(db, a, "revise", "Isi draf diperbarui", key);
			return { version: d.version + 1 };
		}),
	);
	for (const [action, permission, from, to] of [
		["submit", "write", "draft", "submitted"],
		["approve", "approve", "submitted", "approved"],
		["return", "approve", "submitted", "draft"],
		["cancel", "write", "draft", "cancelled"],
	]) {
		app.post(`/documents/:id/${action}`, (req) =>
			run(req, permission, async (db, a) => {
				const key = docId(req),
					d = await lockDoc(db, a, key);
				if (d.version !== version(req)) fail(412, "Versi dokumen berubah.");
				if (d.state !== from) fail(409, "Transisi status tidak tersedia.");
				if (
					permission === "approve"
						? d.created_by === a.id
						: d.created_by !== a.id
				)
					fail(403, "Tindakan ini memerlukan pengguna yang sesuai.");
				const reason =
					action === "return" || action === "cancel"
						? str(body(req).reason, 240)
						: to;
				await db.query(
					"UPDATE documents SET state=?,approved_by=?,version=version+1 WHERE id=?",
					[to, action === "approve" ? a.id : null, key],
				);
				await audit(db, a, action, reason, key);
				return { state: to, version: d.version + 1 };
			}),
		);
	}
	app.post("/documents/:id/post", (req) =>
		run(req, "post", (db, a) => postOpening(db, a, req, docId(req))),
	);
	app.get("/documents/:id/history", (req) =>
		run(req, "read", async (db, a) => {
			await lockDoc(db, a, docId(req));
			return db.query(
				"SELECT e.id,e.actor_role,e.document_version,e.action,e.details,e.created_at,u.name actor FROM audit_entries e JOIN users u ON u.id=e.actor_id WHERE document_id=? AND unit_code=? ORDER BY e.id",
				[docId(req), a.unit],
			);
		}),
	);
	app.get("/inventory/balances", (req) =>
		run(req, "read", (db, a) =>
			db.query(
				"SELECT i.name item,i.uom,l.name location,b.lot,b.qty,b.amount FROM stock_balances b JOIN master_records i ON i.id=b.item_id JOIN master_records l ON l.id=b.location_id WHERE i.unit_code=? ORDER BY i.code,l.code,b.lot",
				[a.unit],
			),
		),
	);
	app.get("/inventory/movements", (req) =>
		run(req, "read", (db, a) =>
			db.query(
				"SELECT m.*,d.id document_id,p.id purchase_id,e.production_id,e.sale_id,e.hr_issue_id,COALESCE(d.number,p.reference,x.reference,sd.reference,hr.reference) document_number FROM stock_movements m JOIN posting_events e ON e.id=m.event_id LEFT JOIN documents d ON d.id=e.document_id LEFT JOIN purchase_documents p ON p.id=e.purchase_id LEFT JOIN production_actions x ON x.id=e.production_id LEFT JOIN sales_documents sd ON sd.id=e.sale_id LEFT JOIN hr_records hr ON hr.id=e.hr_issue_id WHERE COALESCE(d.unit_code,p.unit_code,x.unit_code,sd.unit_code,hr.unit_code)=? ORDER BY e.id DESC,m.line_no",
				[a.unit],
			),
		),
	);
	app.get("/accounting/journals", (req) =>
		run(req, "read", (db, a) =>
			db.query(
				"SELECT j.id,j.event_id,d.id document_id,p.id purchase_id,r.id payroll_id,e.settlement_id,e.correction_id,e.production_id,e.sale_id,e.hr_issue_id,COALESCE(b.id,c.id) bank_tx_id,COALESCE(d.number,p.reference,pc.reference,CONCAT('Payroll ',r.month_key,' ',r.kind),b.reference,c.reference,x.reference,sd.reference,hr.reference) document_number,m.code account,m.name,l.debit,l.credit FROM journal_entries j JOIN journal_lines l ON l.journal_id=j.id JOIN master_records m ON m.id=l.account_id JOIN posting_events e ON e.id=j.event_id LEFT JOIN documents d ON d.id=e.document_id LEFT JOIN purchase_documents p ON p.id=e.purchase_id LEFT JOIN payroll_corrections pc ON pc.id=e.correction_id LEFT JOIN payroll_runs r ON r.id=COALESCE(e.payroll_id,pc.run_id) LEFT JOIN bank_transactions b ON b.id=e.bank_tx_id LEFT JOIN payment_settlements s ON s.id=e.settlement_id LEFT JOIN bank_transactions c ON c.id=s.bank_tx_id LEFT JOIN bank_accounts bank ON bank.id=COALESCE(b.bank_id,c.bank_id) LEFT JOIN production_actions x ON x.id=e.production_id LEFT JOIN sales_documents sd ON sd.id=e.sale_id LEFT JOIN hr_records hr ON hr.id=e.hr_issue_id WHERE COALESCE(d.unit_code,p.unit_code,r.unit_code,bank.unit_code,x.unit_code,sd.unit_code,hr.unit_code)=? AND (r.id IS NULL OR ?) AND (bank.id IS NULL OR ?) ORDER BY j.id DESC,l.line_no",
				[
					a.unit,
					a.permissions.includes("payroll.read"),
					a.permissions.includes("finance.read"),
				],
			),
		),
	);
	app.get("/accounting/periods", (req) =>
		run(req, "read", (db) =>
			db.query(
				"SELECT month_key,closed FROM accounting_periods ORDER BY month_key DESC",
			),
		),
	);
	for (const action of ["open", "close", "reopen"]) {
		app.post(`/accounting/periods/:month/${action}`, (req) =>
			run(req, "period", async (db, a) => {
				const month = str((req.params as { month: string }).month),
					reason = str(body(req).reason, 200);
				if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
					fail(422, "Bulan tidak valid.");
				if (action === "open")
					await db.query("INSERT INTO accounting_periods VALUES(?,0)", [month]);
				else {
					const r = await db.query(
						"UPDATE accounting_periods SET closed=? WHERE month_key=? AND closed=?",
						[action === "close" ? 1 : 0, month, action === "close" ? 0 : 1],
					);
					if (!r.affectedRows) fail(409, "Periode atau status tidak sesuai.");
					if (action === "close") {
						const differences = await db.query(
							`SELECT e.id,s.qty stock_qty,d.qty doc_qty,s.amount stock_value,d.amount doc_value FROM posting_events e JOIN documents d ON d.id=e.document_id
                      LEFT JOIN stock_movements s ON s.event_id=e.id LEFT JOIN journal_entries j ON j.event_id=e.id
                      LEFT JOIN journal_lines l ON l.journal_id=j.id WHERE DATE_FORMAT(d.effective_date,'%Y-%m')=?
                      GROUP BY e.id,d.qty,d.amount,s.qty,s.amount HAVING stock_qty IS NULL OR stock_qty<>doc_qty OR stock_value<>doc_value
                       OR COUNT(l.line_no)<>2 OR SUM(l.debit)<>doc_value OR SUM(l.credit)<>doc_value LIMIT 1`,
							[month],
						);
						if (
							differences.length ||
							(await periodHasPurchaseDifferences(db, month)) ||
							(await ppeDifferences(db, month)) ||
							(await m3PeriodHasDifferences(db, month)) ||
							(await productionDifferences(db, month)) ||
							(await salesDifferences(db, month))
						)
							fail(
								409,
								"Stok dan jurnal belum cocok dengan dokumen periode ini.",
							);
					}
				}
				await audit(db, a, `period.${action}`, `${month} ${reason}`);
				return { ok: true };
			}),
		);
	}
}
