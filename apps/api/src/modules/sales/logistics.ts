import { currentRate } from "../item-rates.ts";
import { CONTRACT_TAX, jakartaToday, requiredDeposit,salesValue } from "../../../../../shared/trade.ts";
import { fail, id, str } from "../../core/foundation.ts";
import {
	cents,
	decimal,
	qty,
	portion,
	date,
	rows,
	master,
	reference,
} from "../purchase/common.ts";
import { addLeg } from "../m3/shared.ts";
import { balance, move, code } from "../production/shared.ts";
import { checkLotDate } from "../production/chronology.ts";
import { postProductFlow } from "../inventory/product-pools.ts";
import {
	line,
	order,
	checkCustomer,
	choice,
	whole,
	source,
	journal,
	netAt,
	openQty,
	exposure,
	unbilledAccount,
	type Ctx,
} from "./core.ts";
export const lotsSQL = `SELECT x.id lot_id,x.unit_code,o.item_id,m.location_id,m.lot,JSON_UNQUOTE(JSON_EXTRACT(x.details,'$.grade')) grade,x.day FROM production_actions x JOIN production_outputs o ON o.id=x.output_id JOIN posting_events e ON e.production_id=x.id JOIN stock_movements m ON m.event_id=e.id AND m.line_no=2 WHERE x.kind IN ('release','downgrade')
 UNION ALL SELECT -CAST(r.id AS SIGNED),d.unit_code,r.item_id,r.location_id,CONCAT('QC-S-',r.id),r.grade,d.day FROM sales_release_lots r JOIN sales_documents d ON d.id=r.id`;
export const availableSQL = `SELECT l.*,s.qty-COALESCE(z.reserved,0) free FROM (${lotsSQL}) l JOIN stock_balances s ON s.item_id=l.item_id AND s.location_id=l.location_id AND s.lot=l.lot LEFT JOIN (SELECT item_id,location_id,lot,SUM(remaining) reserved FROM sales_reservations GROUP BY item_id,location_id,lot) z ON z.item_id=l.item_id AND z.location_id=l.location_id AND z.lot=l.lot`;
export async function customer(c: Ctx) {
	await c.db.query("INSERT INTO sales_customers VALUES(?,?,?,?)", [
		c.doc,
		str(c.b.name),
		decimal(cents(c.b.limit, true)),
		str(c.b.destination),
	]);
}
export async function contract(c:Ctx) {
 const {b}=c;
 const active=await currentRate(c.db,c.a.unit,id(b.itemId),"sell");
 if(!active)fail(409,"Harga jual belum ditetapkan. Admin → Master data → Harga jual dan pembelian. Simpan harga produk per kg lalu Sales memuat ulang Pesanan.");
 if((b.price!=null&&cents(b.price)!==cents(active.price))||(b.rateId!=null&&Number(b.rateId)!==active.id))fail(409,"Harga jual tidak sesuai dengan harga Admin. Sales perlu memuat ulang Pesanan dan memeriksa kembali harga per kg.");
 const taxRate = b.taxRate == null || b.taxRate === "" ? String(CONTRACT_TAX) : String(b.taxRate);
 if(cents(taxRate,true)>10000n)fail(422,"Tarif pajak kontrak harus antara 0% sampai 100%.");
 if(b.depositPercent!=null) {
 const percent=whole(b.depositPercent,100);
 if(String(percent)!==String(b.depositPercent)||percent<=0||cents(b.deposit??"0",true)>0n)fail(422,"Gunakan satu aturan uang muka. Pilih persentase 1–100% atau nominal tetap.");
 }
 if(b.depositPercent==null&&b.deposit==null)fail(422,"Pilih ketentuan uang muka. Untuk tanpa uang muka, pilih pembayaran tempo yang perlu disetujui Manajemen.");
 await storeContract({...c,b:{...b,price:active.price,taxRate,version:b.version??1,agreement:b.agreement||b.reference,deposit:b.deposit??"0",deliveryPlace:String(b.deliveryPlace??"").trim()||"Belum ditentukan"}});
}
// Also used by the isolated December 2026 fixture importer to retain original historical figures.
export async function storeContract(c: Ctx) {
	const { b, db } = c,
		customer = await checkCustomer(c, b.customerId),
		item = await master(db, c.a, b.itemId, "item");
	if (!["CPO", "PK"].includes(item.code))
		fail(422, "Kontrak memerlukan CPO atau PK.");
	const ref = reference(b.agreement),
		rev = id(b.version),
		[previous] = await db.query(
			"SELECT k.id,k.item_id,k.revision,DATE_FORMAT(d.day,'%Y-%m-%d') day FROM sales_contracts k JOIN sales_documents d ON d.id=k.id WHERE k.customer_id=? AND agreement=? ORDER BY revision DESC LIMIT 1",
			[customer.id, ref],
		);
	if (
		rev !== (previous?.revision ?? 0) + 1 ||
		(previous && (previous.day > c.day||previous.item_id!==item.id||(b.previousContractId!=null&&previous.id!==id(b.previousContractId))))
	)
		fail(409, "Versi kontrak sudah berubah atau produk berbeda. Sales perlu memilih versi terakhir untuk pelanggan dan produk yang sama. Tanggal awal versi sebelumnya "+(previous?.day??"belum tersedia")+".");
	const rate = cents(b.taxRate, true);
	if (rate > 10000n) fail(422, "Tarif pajak di luar rentang.");
	await db.query(
		"INSERT INTO sales_contracts VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
		[
			c.doc,
			customer.id,
			item.id,
			ref,
			rev,
			decimal(cents(b.price)),
			Number(rate),
			str(b.grade, 32),
			choice(b.control, ["dispatch", "delivery"]),
			choice(b.right, ["conditional", "unconditional", "advance"]),
			whole(b.termDays, 3650),
			decimal(cents(b.deposit, true)),
			str(b.deliveryPlace),
		],
	);
}
export async function quote(c: Ctx) {
	const k = await source(c, c.b.contractId, ["contracts"]),
		until = date(c.b.validUntil);
	if (until < c.day) fail(422, "Berlaku sampai ("+until+") lebih awal dari tanggal penawaran ("+c.day+"). Pilih tanggal yang sama atau sesudahnya.");
	await c.db.query("INSERT INTO sales_quotes VALUES(?,?,?,?,NULL)", [
		c.doc,
		k.id,
		decimal(qty(c.b.qty), 3),
		until,
	]);
}
export async function createOrder(c: Ctx) {
	let cust = 0;
	const contracts = new Set<number>();
	for (const x of rows(c.b.lines)) {
		const s = await source(c, x.contractId, ["contracts"]);
		const [k] = await c.db.query("SELECT * FROM sales_contracts WHERE id=?", [
			s.id,
		]);
		const [newer] = await c.db.query(
			"SELECT k.id FROM sales_contracts k JOIN sales_documents d ON d.id=k.id WHERE customer_id=? AND agreement=? AND revision>? AND d.day<=? LIMIT 1",
			[k.customer_id, k.agreement, k.revision, c.day],
		);
		if (newer || contracts.has(k.id))
			fail(409, "Gunakan versi efektif dan satu baris per kontrak.");
		contracts.add(k.id);
		if (!cust) {
			cust = k.customer_id;
			await c.db.query(
				"INSERT INTO sales_orders(id,customer_id,last_day) VALUES(?,?,?)",
				[c.doc, cust, c.day],
			);
		}
		if (cust !== k.customer_id) fail(422, "Pelanggan harus sama.");
		const q = qty(x.qty);
		if (x.quoteId) {
			const s = await source(c, x.quoteId, ["quotes"]);
			const result = await c.db.query(
				"UPDATE sales_quotes SET accepted_order=? WHERE id=? AND accepted_order IS NULL AND contract_id=? AND qty=? AND valid_until>=?",
				[c.doc, s.id, k.id, decimal(q, 3), c.day],
			);
			if (!result.affectedRows)
				fail(
					409,
					"Periksa masa berlaku, kontrak, jumlah atau status penawaran.",
				);
		}
		if (!netAt(q, k.price)) fail(422, "Nilai pesanan terlalu kecil.");
		await c.db.query(
			"INSERT INTO sales_lines(order_id,contract_id,qty) VALUES(?,?,?)",
			[c.doc, k.id, decimal(q, 3)],
		);
	}
}
async function depositDue(c:Ctx,orderId:number){
 const lines=await c.db.query(`SELECT l.qty,l.cancelled,k.price,k.tax_bps,k.deposit,JSON_VALUE(d.details,'$.depositPercent') deposit_percent
 FROM sales_lines l JOIN sales_contracts k ON k.id=l.contract_id JOIN sales_documents d ON d.id=k.id WHERE l.order_id=?`,[orderId]);
 let deposit=0n;
 for(const l of lines){
 const weight=qty(l.qty)-qty(l.cancelled,true);
 if(weight===0n)continue;
 const {total}=salesValue(weight,cents(l.price),l.tax_bps);
 const needed=requiredDeposit(total,l.deposit_percent,cents(l.deposit,true));
 if(needed>total&&qty(l.cancelled,true)===0n)fail(422,"Uang muka tetap melebihi total baris pesanan termasuk pajak. Periksa jumlah kg atau minta Sales membuat versi kontrak yang sesuai.");
 deposit+=needed>total?total:needed;
 }
 return deposit;
}
async function checkRevision(c: Ctx, key: number) {
	const [r] = await c.db.query(
		"SELECT MAX(h.doc_id) revision FROM sales_fulfillment_history h JOIN sales_lines l ON l.id=h.line_id JOIN sales_documents d ON d.id=h.doc_id WHERE l.order_id=? AND d.kind='amend'",
		[key],
	);
	if (Number(r.revision || 0) !== Number(c.b.revision || 0))
		fail(
			409,
			"Pesanan berubah. Muat ulang Pesanan dan periksa kembali jumlah setiap baris sebelum melanjutkan.",
		);
}
export async function amend(c: Ctx) {
	const o = await order(c, c.b.orderId, false);
	if (o.approved_by || o.maker !== c.a.id)
		fail(
			403,
			"Hanya Sales pembuat pesanan yang belum disetujui dapat mengubah jumlah.",
		);
	await checkRevision(c, o.id);
	const [l] = await c.db.query(
		"SELECT l.*,k.price FROM sales_lines l JOIN sales_contracts k ON k.id=l.contract_id WHERE l.id=? AND l.order_id=?",
		[id(c.b.lineId), o.id],
	);
	if (!l) fail(404, "Sales perlu memilih baris milik pesanan ini.");
	const [quote] = await c.db.query(
		"SELECT id FROM sales_quotes WHERE accepted_order=? AND contract_id=?",
		[o.id, l.contract_id],
	);
	if (quote)
		fail(
			409,
			"Jumlah mengikuti penawaran yang diterima. Sales perlu memeriksa penawaran asal.",
		);
	const q = qty(c.b.qty);
	if (q === qty(l.qty) || !netAt(q, l.price))
		fail(
			422,
			"Sales perlu memasukkan jumlah baru dengan nilai penjualan positif.",
		);
	await c.db.query("UPDATE sales_lines SET qty=? WHERE id=?", [
		decimal(q, 3),
		l.id,
	]);
}
export async function approve(c: Ctx) {
	const o = await order(c, c.b.orderId, false);
	await checkRevision(c, o.id);
 await depositDue(c,o.id);
	if (o.approved_by || o.maker === c.a.id)
		fail(409, "SO memerlukan persetujuan independen.");
	await c.db.query("UPDATE sales_orders SET approved_by=? WHERE id=?", [
		c.a.id,
		o.id,
	]);
	const customer = await checkCustomer(c, o.customer_id);
	const risk = await exposure(c.db, customer.id);
	if (risk > cents(customer.credit_limit, true))
		fail(409, "Limit kredit pelanggan tidak mencukupi.");
	const lines = await c.db.query(
		"SELECT l.*,k.grade,k.item_id FROM sales_lines l JOIN sales_contracts k ON k.id=l.contract_id WHERE l.order_id=? ORDER BY l.id",
		[o.id],
	);
	const available = new Map<string, bigint>();
	for (const l of lines) {
		const key = `${l.item_id}-${l.grade.toUpperCase()}`;
		if (!available.has(key)) {
			const [row] = await c.db.query(
				`SELECT COALESCE(SUM(free),0) free FROM (${availableSQL}) v WHERE v.unit_code=? AND v.grade=? AND v.item_id=? AND v.day<=?`,
				[c.a.unit, l.grade, l.item_id, c.day],
			);
			available.set(key, qty(row.free, true));
		}
		const stock = available.get(key) ?? 0n,
			required = qty(l.qty),
			used = stock < required ? stock : required;
		available.set(key, stock - used);
		await c.db.query("INSERT INTO sales_order_checks VALUES(?,?,?,?,?,?)", [
			l.id,
			c.doc,
			decimal(stock, 3),
			decimal(required - used, 3),
			decimal(risk),
			customer.credit_limit,
		]);
	}
}
export async function reserve(c: Ctx) {
	const l = await line(c, c.b.lineId),
		q = qty(c.b.qty),
		s = await openQty(c.db, l.id);
	if (
		q >
		qty(l.qty) -
			qty(l.cancelled, true) -
			qty(l.controlled, true) -
			s.reserved -
			s.transit
	)
		fail(409, "Melebihi sisa SO yang belum dialokasikan.");
	const [lot] = await c.db.query(
		`SELECT * FROM (${availableSQL}) a WHERE unit_code=? AND item_id=? AND lot_id=? AND grade=? AND day<=?`,
		[c.a.unit, l.item_id, Number(c.b.lotId), l.grade, c.day],
	);
	if (!lot || Number(lot.free) < 0 || q > qty(lot.free, true))
		fail(409, "Stok rilis QC dengan mutu yang sesuai tidak cukup.");
	await checkLotDate(c.db, l.item_id, lot.location_id, lot.lot, c.day);
	await c.db.query("INSERT INTO sales_reservations VALUES(?,?,?,?,?,?,?)", [
		c.doc,
		l.id,
		l.item_id,
		lot.location_id,
		lot.lot,
		decimal(q, 3),
		decimal(q, 3),
	]);
}
export async function cancel(c: Ctx) {
	const l = await line(c, c.b.lineId),
		s = await openQty(c.db, l.id);
	str(c.b.note);
	const keep = qty(l.controlled, true) + s.transit,
		cancel = qty(l.qty) - qty(l.cancelled, true) - keep;
	if (cancel <= 0n || keep < qty(l.advance_qty, true))
		fail(409, "Sisa tidak dapat dibatalkan saat masih ditagih di muka.");
	await c.db.query(
		"UPDATE sales_reservations SET remaining=0 WHERE line_id=?",
		[l.id],
	);
	await c.db.query("UPDATE sales_lines SET cancelled=cancelled+? WHERE id=?", [
		decimal(cancel, 3),
		l.id,
	]);
}
export async function transfer(
	c: Ctx,
	item: number,
	from: number,
	lot: string,
	to: number,
	newLot: string,
	q: bigint,
) {
	const bal = await balance(c.db, item, from, lot);
	if (q > bal.qty) fail(409, "Stok sumber tidak cukup.");
	const v =
		bal.value < 0n
			? -portion(-bal.value, q, bal.qty)
			: portion(bal.value, q, bal.qty);
	await move(c.db, c.event, 1, item, from, lot, -q, -v, true);
	await move(c.db, c.event, 2, item, to, newLot, q, v, true);
	await c.db.query("INSERT INTO sales_transfers VALUES(?,1),(?,2)", [
		c.event,
		c.event,
	]);
}
export async function shipment(c: Ctx, key: unknown) {
	const d = await source(c, key, ["dispatch"]);
	const [s] = await c.db.query(
		"SELECT s.*,r.line_id,r.location_id,r.lot FROM sales_shipments s JOIN sales_reservations r ON r.id=s.reservation_id WHERE s.id=? FOR UPDATE",
		[d.id],
	);
	return { s, l: await line(c, s.line_id) };
}
async function control(
	c: Ctx,
	ship: number,
	q: bigint,
	loc: number,
	lot: string,
) {
	const { l } = await shipment(c, ship);
	const used = qty(l.controlled, true),
		advanced = qty(l.advance_qty, true);
	const pre =
		advanced > used ? (advanced - used < q ? advanced - used : q) : 0n;
	const value = netAt(used + q, l.price) - netAt(used, l.price),
		prior = netAt(used + pre, l.price) - netAt(used, l.price);
	const flow = await postProductFlow(c.db, c.event, 1, l.item_id, loc, lot, q);
	await c.db.query(
		"INSERT INTO sales_controls(id,shipment_id,qty,net,pre_qty,pre_net,flow_id) VALUES(?,?,?,?,?,?,?)",
		[
			c.doc,
			ship,
			decimal(q, 3),
			decimal(value),
			decimal(pre, 3),
			decimal(prior),
			flow.id,
		],
	);
	await c.db.query(
		"UPDATE sales_lines SET controlled=controlled+? WHERE id=?",
		[decimal(q, 3), l.id],
	);
	const legs = new Map<string, bigint>();
	addLeg(legs, "4101", -value);
	addLeg(legs, "2304", prior);
	addLeg(legs, unbilledAccount(l.billing_right), value - prior);
	addLeg(legs, "5302", flow.value);
	addLeg(legs, "1101", -flow.value);
	await journal(c, legs);
}
export async function dispatch(c: Ctx) {
	const s = await source(c, c.b.reservationId, ["reserve"]),
		[r] = await c.db.query(
			"SELECT * FROM sales_reservations WHERE id=? FOR UPDATE",
			[s.id],
		),
		l = await line(c, r.line_id),
		q = qty(c.b.qty);
	str(c.b.vehicle);
	str(c.b.evidence);
	if (q > qty(r.remaining, true)) fail(409, "Pengiriman melampaui reservasi.");
	await checkLotDate(c.db, l.item_id, r.location_id, r.lot, c.day);
	const required=await depositDue(c,l.order_id);
	const [deposits] = await c.db.query(
		"SELECT COALESCE(SUM(f.amount),0) amount FROM sales_funds f JOIN sales_documents d ON d.id=f.id WHERE f.order_id=? AND f.kind='deposit' AND d.day<=?",
		[l.order_id, c.day],
	);
	const paid=cents(String(deposits.amount),true);
 if(paid<required)fail(409,"Uang muka pesanan kurang Rp"+(Number(required-paid)/100).toLocaleString("id-ID",{maximumFractionDigits:2})+". Treasury → Invoice dan kas → Verifikasi penerimaan bank. Pilih Uang muka pesanan untuk pesanan ini, lalu Gudang muat ulang Pengiriman. Jika dana sudah tercatat, gunakan Identifikasi dana.");
	await c.db.query(
		"UPDATE sales_reservations SET remaining=remaining-? WHERE id=?",
		[decimal(q, 3), r.id],
	);
	const immediate = l.control_point === "dispatch";
	await c.db.query(
		"INSERT INTO sales_shipments(id,reservation_id,qty,pending) VALUES(?,?,?,?)",
		[c.doc, r.id, decimal(q, 3), decimal(immediate ? 0n : q, 3)],
	);
	if (immediate) await control(c, c.doc, q, r.location_id, r.lot);
	else
		await transfer(
			c,
			l.item_id,
			r.location_id,
			r.lot,
			await code(c.db, c.a, "location", "TRANSIT"),
			`SJ-${c.doc}`,
			q,
		);
}
export async function delivery(c: Ctx) {
	const { s, l } = await shipment(c, c.b.shipmentId);
	str(c.b.evidence);
	str(c.b.recipient);
	str(c.b.quality);
	const q = qty(c.b.qty, true),
		dispute = qty(c.b.disputed, true);
	const [prior] = await c.db.query(
		"SELECT COALESCE(SUM(accepted+disputed),0) total FROM sales_delivery_evidence WHERE shipment_id=?",
		[s.id],
	);
	if (q + dispute === 0n || q + dispute + qty(prior.total, true) > qty(s.qty))
		fail(409, "Jumlah bukti melampaui sisa pengiriman.");
	await c.db.query("INSERT INTO sales_delivery_evidence VALUES(?,?,?,?)", [
		c.doc,
		s.id,
		decimal(q, 3),
		decimal(dispute, 3),
	]);
	// On dispatch terms the buyer already controls the goods. Proof adds no financial posting.
	if (l.control_point === "dispatch") return;
	await c.db.query(
		"UPDATE sales_shipments SET pending=pending-?,disputed=disputed+?,proof_id=? WHERE id=?",
		[decimal(q + dispute, 3), decimal(dispute, 3), c.doc, s.id],
	);
	if (q)
		await control(
			c,
			s.id,
			q,
			await code(c.db, c.a, "location", "TRANSIT"),
			`SJ-${s.id}`,
		);
}
export async function dispute(c: Ctx) {
	const { s, l } = await shipment(c, c.b.shipmentId),
		q = qty(c.b.qty),
		kind = choice(c.b.decision, ["accept", "quarantine", "loss"]);
	str(c.b.note);
	if (q > qty(s.disputed, true)) fail(409, "Sisa sengketa tidak cukup.");
	const loc = await code(c.db, c.a, "location", "TRANSIT"),
		lot = `SJ-${s.id}`;
	await c.db.query(
		"UPDATE sales_shipments SET disputed=disputed-? WHERE id=?",
		[decimal(q, 3), s.id],
	);
	if (kind === "accept") {
		await control(c, s.id, q, loc, lot);
		return;
	}
	if (kind === "loss") {
		const f = await postProductFlow(c.db, c.event, 1, l.item_id, loc, lot, q);
		await journal(
			c,
			new Map([
				["5301", f.value],
				["1101", -f.value],
			]),
		);
	} else {
		await transfer(
			c,
			l.item_id,
			loc,
			lot,
			await code(c.db, c.a, "location", "RET-Q"),
			`RET-${c.doc}`,
			q,
		);
		await c.db.query("INSERT INTO sales_returns VALUES(?,?,?,?,?,?,?)", [
			c.doc,
			s.id,
			null,
			l.item_id,
			decimal(q, 3),
			decimal(q, 3),
			l.grade,
		]);
	}
}
