import { linkDoc, type CellRow } from "./workspace-api";
export function focusSection(el: HTMLElement | null) {
	if (el?.id && location.hash === "#" + el.id) {
		el.focus({ preventScroll: true });
		el.scrollIntoView({ block: "start" });
	}
}
export function journalLink(r: CellRow) {
	if (r.hr_issue_id)
		return "/workspace?view=support&kind=ppe&record=" + r.hr_issue_id;
	if (r.purchase_id)
		return "/workspace?view=purchase&purchaseId=" + r.purchase_id;
	if (r.correction_id) {
		const runPart = r.payroll_id ? `&runId=${r.payroll_id}` : "";
		return `/workspace?view=payroll${runPart}#koreksi-${r.correction_id}`;
	}
	if (r.payroll_id) return "/workspace?view=payroll&runId=" + r.payroll_id;
	if (r.settlement_id) {
		const txPart = r.bank_tx_id ? `&bankTxId=${r.bank_tx_id}` : "";
		return `/workspace?view=finance${txPart}#rekonsiliasi`;
	}
	if (r.bank_tx_id)
		return "/workspace?view=finance&bankTxId=" + r.bank_tx_id + "#rekonsiliasi";
	if (r.sale_id) return "/workspace?view=sales&event=" + r.sale_id;
	if (r.production_id)
		return "/workspace?view=production&event=" + r.production_id;
	if (r.document_id !== null && r.document_id !== undefined && r.document_id !== "")
		return linkDoc(String(r.document_id));
	return "/workspace?view=ledger#jurnal";
}
