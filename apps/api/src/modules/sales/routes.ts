import type { FastifyInstance } from "fastify";
import type { Pool } from "mariadb";
import { body, id } from "../../core/foundation.ts";
import { scoped } from "../m3/shared.ts";
import { date, decimal } from "../purchase/common.ts";
import { command, exposure, type Handler } from "./core.ts";
import {
	customer,
	contract,
	quote,
	amend,
	createOrder,
	approve,
	reserve,
	cancel,
	dispatch,
	delivery,
	dispute,
	availableSQL,
} from "./logistics.ts";
import {
	invoice,
	receiveReturn,
	returnQC,
	creditNote,
	approveCredit,
} from "./billing.ts";
import {
	receipt,
	classify,
	allocate,
	reverse,
	refundRequest,
	refund,
} from "./cash.ts";
export function salesRoutes(app: FastifyInstance, pool: Pool, createContract:Handler=contract) {
	const run = scoped(pool);
	const commands: [string, string, Handler][] = [
		["customers", "approve", customer],
		["contracts", "sales.write", createContract],
		["quotes", "sales.write", quote],
		["amend", "sales.write", amend],
		["orders", "sales.write", createOrder],
		["approve", "approve", approve],
		["reserve", "write", reserve],
		["cancel", "approve", cancel],
		["dispatch", "write", dispatch],
		["delivery", "write", delivery],
		["dispute", "approve", dispute],
		["invoices", "finance.write", invoice],
		["returns", "write", receiveReturn],
		["return-qc", "inspect", returnQC],
		["credit-notes", "finance.write", creditNote],
		["credit-approve", "approve", approveCredit],
		["receipts", "finance.reconcile", receipt],
		["classify", "finance.reconcile", classify],
		["allocate", "finance.write", allocate],
		["reverse", "approve", reverse],
		["refund-requests", "finance.write", refundRequest],
		["refund-approve", "approve", (c) => refund(c, true)],
		["refund-pay", "finance.reconcile", (c) => refund(c, false)],
	];
	for (const [kind, permission, handler] of commands)
		app.post(`/sales/${kind}`, (req) =>
			run(req, permission, (db, a) => command(db, a, kind, body(req), handler)),
		);
	app.get("/sales", (req) =>
		run(req, "sales.read", async (db, a) => {
			const result: Record<
				string,
				Array<{ id: number; exposure?: string }>
			> = {};
			for (const [key, table] of Object.entries({
				customers: "sales_customers",
				contracts: "sales_contracts",
				quotes: "sales_quotes",
				orders: "sales_orders",
				reservations: "sales_reservations",
				shipments: "sales_shipments",
				controls: "sales_controls",

				funds: "sales_funds",
				allocations: "sales_allocations",
				returns: "sales_returns",
				credits: "sales_credit_notes",
				refunds: "sales_refunds",
			})) {
				const bankAccess =
					a.permissions.includes("finance.read") ||
					a.permissions.includes("post");
				if (
					!bankAccess &&
					["refunds", "funds", "allocations", "credits"].includes(key)
				) {
					result[key] = [];
					continue;
				}
				const columns = key==="contracts"?"s.*,DATE_FORMAT(d.day,'%Y-%m-%d') contract_day, JSON_VALUE(d.details,'$.depositPercent') deposit_percent":key==="orders"?"s.*,(SELECT COALESCE(SUM(f.amount),0) FROM sales_funds f JOIN sales_documents fd ON fd.id=f.id WHERE f.order_id=s.id AND f.kind='deposit' AND fd.day<=DATE(UTC_TIMESTAMP()+INTERVAL 7 HOUR)) deposit_paid":key === "customers" && !bankAccess
						? "s.id,s.name,s.credit_limit"
						: "s.*";
				result[key] = await db.query(
					`SELECT ${columns},d.reference,d.actor_id FROM ${table} s JOIN sales_documents d ON d.id=s.id WHERE d.unit_code=? ORDER BY s.id DESC`,
					[a.unit],
				);
			}
			result.invoices = await db.query(
				"SELECT i.*,d.reference,o.outstanding_amount outstanding FROM sales_invoices i JOIN sales_documents d ON d.id=i.id JOIN open_items o ON o.id=i.open_item_id WHERE d.unit_code=? ORDER BY i.id DESC",
				[a.unit],
			);
			for (const c of result.customers)
				c.exposure = decimal(await exposure(db, c.id));
			result.checks = await db.query(
				"SELECT c.*,l.order_id FROM sales_order_checks c JOIN sales_lines l ON l.id=c.line_id JOIN sales_documents d ON d.id=c.approval_id WHERE d.unit_code=? ORDER BY c.line_id DESC",
				[a.unit],
			);
			result.lines = await db.query(
				"SELECT l.*,d.actor_id maker,(SELECT MAX(h.doc_id) FROM sales_fulfillment_history h JOIN sales_documents z ON z.id=h.doc_id WHERE h.line_id=l.id AND z.kind='amend') revision,(SELECT MAX(q.id) FROM sales_quotes q WHERE q.accepted_order=l.order_id AND q.contract_id=l.contract_id) quote_id,m.code item,k.grade FROM sales_lines l JOIN sales_documents d ON d.id=l.order_id JOIN sales_contracts k ON k.id=l.contract_id JOIN master_records m ON m.id=k.item_id WHERE d.unit_code=? ORDER BY l.id DESC",
				[a.unit],
			);
			result.invoiceLines = await db.query(
				`SELECT l.*, so.reference order_reference, item.code product, r.lot qc_lot,
                c.shipment_id, sj.reference shipment_reference, basis.kind basis_kind,
                basis.reference basis_reference, proof.reference proof_reference
               FROM sales_invoice_lines l
               JOIN sales_documents d ON d.id=l.invoice_id
               JOIN sales_lines sl ON sl.id=l.line_id
               JOIN sales_documents so ON so.id=sl.order_id
               JOIN sales_contracts contract ON contract.id=sl.contract_id
               JOIN master_records item ON item.id=contract.item_id
               LEFT JOIN sales_controls c ON c.id=l.control_id
               LEFT JOIN sales_documents basis ON basis.id=c.id
               LEFT JOIN sales_shipments s ON s.id=c.shipment_id
               LEFT JOIN sales_documents sj ON sj.id=s.id
               LEFT JOIN sales_reservations r ON r.id=s.reservation_id AND r.line_id=l.line_id
               LEFT JOIN sales_delivery_evidence e ON e.id=c.id AND e.shipment_id=s.id
               LEFT JOIN sales_documents proof ON proof.id=e.id
               WHERE d.unit_code=? ORDER BY l.id DESC`,
				[a.unit],
			);
			result.lots = await db.query(
				`SELECT CAST(v.lot_id AS CHAR) id,v.lot,m.code item,g.code location,v.grade,v.free FROM (${availableSQL}) v JOIN master_records m ON m.id=v.item_id JOIN master_records g ON g.id=v.location_id WHERE v.unit_code=? AND v.free>0 AND v.day<=DATE(UTC_TIMESTAMP()+INTERVAL 7 HOUR) ORDER BY v.day,v.lot`,
				[a.unit],
			);
			result.proofs = await db.query(
				"SELECT z.*,d.reference,sj.reference shipment_reference,JSON_VALUE(d.details,\u0027$.evidence\u0027) evidence,JSON_VALUE(d.details,\u0027$.recipient\u0027) recipient FROM sales_delivery_evidence z JOIN sales_documents d ON d.id=z.id JOIN sales_documents sj ON sj.id=z.shipment_id WHERE d.unit_code=? ORDER BY z.id DESC",
				[a.unit],
			);
			result.banks = await db.query(
				"SELECT id,code FROM bank_accounts WHERE unit_code=?",
				[a.unit],
			);
			result.documents = await db.query(
				"SELECT id,kind,reference,DATE_FORMAT(day,'%Y-%m-%d') date FROM sales_documents WHERE unit_code=? ORDER BY id DESC LIMIT 200",
				[a.unit],
			);
			const requested = (req.query as { event?: string }).event;
			const event = requested === undefined ? undefined : id(requested);
			if (event && !result.documents.some((row) => row.id === event)) {
				const [selected] = await db.query(
					"SELECT id,kind,reference,DATE_FORMAT(day,'%Y-%m-%d') date FROM sales_documents WHERE unit_code=? AND id=?",
					[a.unit, event],
				);
				if (selected) result.documents.push(selected);
			}
			return result;
		}),
	);
	app.get("/sales/reports", (req) =>
		run(req, "sales.read", async (db, a) => {
			const day = date((req.query as { asOf: string }).asOf);
			const aging = await db.query(
				"SELECT i.id,d.reference,c.name customer,i.net+i.tax total,SUM(t.delta) outstanding,DATE_FORMAT(i.due,'%Y-%m-%d') due,GREATEST(DATEDIFF(?,i.due),0) days_overdue FROM sales_invoices i JOIN sales_customers c ON c.id=i.customer_id JOIN sales_documents d ON d.id=i.id JOIN sales_ar_changes t ON t.invoice_id=i.id JOIN sales_documents h ON h.id=t.doc_id WHERE d.unit_code=? AND h.day<=? GROUP BY i.id ORDER BY i.due,i.id",
				[day, a.unit, day],
			);
			const funds = await db.query(
				"SELECT f.kind,COALESCE(c.name,'Belum teridentifikasi') customer,SUM(t.delta) balance FROM sales_fund_changes t JOIN sales_funds f ON f.id=t.fund_id LEFT JOIN sales_customers c ON c.id=f.customer_id JOIN sales_documents d ON d.id=t.doc_id WHERE d.unit_code=? AND d.day<=? GROUP BY f.kind,c.id",
				[a.unit, day],
			);
			const ledger = await db.query(
				"SELECT m.code,m.name,SUM(l.debit) debit,SUM(l.credit) credit FROM journal_lines l JOIN master_records m ON m.id=l.account_id JOIN journal_entries j ON j.id=l.journal_id JOIN posting_events e ON e.id=j.event_id LEFT JOIN sales_documents d ON d.id=e.sale_id LEFT JOIN bank_transactions b ON b.id=e.bank_tx_id LEFT JOIN bank_accounts k ON k.id=b.bank_id WHERE (d.unit_code=? OR (k.unit_code=? AND b.direction IN ('in','refund'))) AND j.effective_date<=? GROUP BY m.id ORDER BY m.code",
				[a.unit, a.unit, day],
			);
			const fulfillment = await db.query(
				`SELECT o.reference,l.qty,m.code item,h.reserved,h.pending_delivery,h.disputed,h.controlled,h.cancelled,h.billed FROM sales_fulfillment_history h JOIN sales_lines l ON l.id=h.line_id JOIN sales_documents o ON o.id=l.order_id JOIN sales_contracts k ON k.id=l.contract_id JOIN master_records m ON m.id=k.item_id WHERE o.unit_code=? AND h.doc_id=(SELECT MAX(z.doc_id) FROM sales_fulfillment_history z JOIN sales_documents d ON d.id=z.doc_id WHERE z.line_id=l.id AND d.day<=?) ORDER BY l.id DESC`,
				[a.unit, day],
			);
			const showBank =
				a.permissions.includes("finance.read") ||
				a.permissions.includes("post");
			const cash = showBank
				? await db.query(
						"SELECT b.reference,b.direction,b.amount,k.code bank,DATE_FORMAT(b.posting_date,'%Y-%m-%d') date FROM bank_transactions b JOIN bank_accounts k ON k.id=b.bank_id WHERE k.unit_code=? AND b.direction IN ('in','refund') AND b.posting_date<=? ORDER BY b.posting_date DESC,b.id DESC",
						[a.unit, day],
					)
				: [];
			return {
				day,
				aging,
				funds: showBank ? funds : [],
				ledger: showBank ? ledger : [],
				fulfillment,
				cash,
			};
		}),
	);
}
