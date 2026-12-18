import { checkLotDate, claimRawLot } from "./chronology.ts";
import { OFFICIAL_SHIFT_CODES } from "../../../../../shared/trade.ts";
import { lockPeriod } from "../m3/shared.ts";
import { audit, fail, id, str, type Actor } from "../../core/foundation.ts";
import {
	qty,
	cents,
	decimal,
	date,
	portion,
	slice,
	master,
	rows,
	reference,
	type DB,
	type Input,
} from "../purchase/common.ts";
import { writeJournal, addLeg } from "../m3/shared.ts";
import { action, balance, batch, code, move, quarantineLot } from "./shared.ts";
export async function weigh(db: DB, a: Actor, b: Input) {
	const gross = qty(b.gross),
		tare = qty(b.tare, true),
		unripe = b.unripe == null ? null : qty(b.unripe,true),
 other = qty(b.otherDeduction ?? b.deduction ?? "0", true),
 ded = other + (unripe ?? 0n),
		net = gross - tare;
	const rejected = b.decision === "reject";
 if(b.otherDeduction!=null && b.deduction!=null)fail(422,"Gunakan satu jenis isian potongan. Muat ulang formulir timbang.");
 if(net<=0n)fail(422,"Bruto harus lebih berat daripada tara. Periksa kembali hasil timbang kendaraan dalam kg.");
 if(ded>net || !rejected && ded===net)fail(422,"Buah mentah dan potongan lain tidak boleh melebihi netto "+decimal(net,3)+" kg. Pilih Tolak jika seluruh buah dikembalikan.");
	if(!["accept","reject"].includes(String(b.decision)))fail(422,"Pilih keputusan Terima atau Tolak untuk tiket timbang ini.");
	const source = str(b.source);
	if (!["purchase", "internal"].includes(source))
		fail(422, "Pilih sumber TBS.");
	const day = date(b.date),
		time = str(b.time, 5);
	if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
		fail(422, "Jam timbang tidak valid.");
	const vendor =
		source === "purchase"
			? (await master(db, a, b.vendorId, "party")).id
			: null;
	const r = await db.query(
		"INSERT INTO purchase_inspections(unit_code,ticket,source_kind,vendor_id,inspected_on,net_qty,deduction,approved_by) VALUES(?,?,?,?,?,?,?,?)",
		[
			a.unit,
			reference(b.ticket),
			source,
			vendor,
			day,
			decimal(net, 3),
			decimal(rejected ? net : ded, 3),
			a.id,
		],
	);
	await db.query(
		"INSERT INTO production_weighing(inspection_id,gross,tare,origin,vehicle,driver,weighed_at,bunches,grade_note,measured_deduction,decision,return_reference,unripe_qty) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
		[
			r.insertId,
			decimal(gross, 3),
			decimal(tare, 3),
			str(b.origin),
			str(b.vehicle, 50),
			str(b.driver, 100),
			`${day} ${time}`,
			id(b.bunches),
			str(b.note, 200),
			decimal(ded, 3),
			rejected ? "reject" : "accept",
			rejected ? reference(b.returnReference) : null,
 unripe===null?null:decimal(unripe,3),
		],
	);
	return {
		id: Number(r.insertId),
		accepted: decimal(rejected ? 0n : net - ded, 3),
	};
}
export async function receive(db: DB, a: Actor, b: Input) {
	const inspection = id(b.inspectionId),
		day = date(b.date);
	const [r] = await db.query(
		"SELECT net_qty,deduction FROM purchase_inspections WHERE id=? AND unit_code=? AND source_kind='internal' AND inspected_on<=? FOR UPDATE",
		[inspection, a.unit, day],
	);
	if (!r) fail(422, "Tiket internal tidak tersedia.");
	const q = qty(r.net_qty) - qty(r.deduction, true),
		v = cents(b.amount);
	if (q <= 0n) fail(409, "Tiket ditolak.");
	return action(
		db,
		a,
		"internal",
		b,
		day,
		{ inspection, q, value: v },
		async (_x, e) => {
			const loc = await master(db, a, b.locationId, "location");
			if (["KAR", "ULANG"].includes(loc.code))
				fail(422, "Pilih lokasi bahan baku.");
			await claimRawLot(
				db,
				await code(db, a, "item", "TBS"),
				loc.id,
				str(b.lot, 60),
				inspection,
			);
			await db.query("INSERT INTO tbs_receipt_claims VALUES(?,?)", [
				inspection,
				e,
			]);
			await move(
				db,
				e,
				1,
				await code(db, a, "item", "TBS"),
				loc.id,
				str(b.lot, 60),
				q,
				v,
			);
			await writeJournal(
				db,
				a.unit,
				e,
				day,
				new Map([
					["1101", v],
					["1313", -v],
				]),
			);
		},
	);
}
function validShift(value: unknown) {
	const shift = str(value, 32);
	if (!OFFICIAL_SHIFT_CODES.includes(shift))
		fail(
			422,
			"Pilih shift resmi PKS Karang Anyar: Shift 1, Shift 2, atau Shift 3.",
		);
	return shift;
}
function shiftTiming(b:Input) {
 const minutes=Number(b.minutes),down=Number(b.downtime??0);
 if(!Number.isInteger(minutes)||minutes<1||minutes>1440)fail(422,"Durasi kerja harus 1–1.440 menit. Untuk 8 jam, isi 480.");
 if(!Number.isInteger(down)||down<0||down>=minutes)fail(422,"Waktu henti harus 0–"+(minutes-1)+" menit agar masih ada waktu kerja efektif.");
 if(down>0&&!String(b.stopReason??"").trim())fail(422,"Pilih alasan waktu henti mesin di Pengolahan batch. Jika mesin tidak berhenti, isi 0 menit.");
 return {minutes,down,reason:down?str(b.stopReason,120):null};
}
export async function createBatch(db: DB, a: Actor, b: Input) {
	const day = date(b.date),
		ref = reference(b.reference),
		center = await master(db, a, b.centerId, "cost_center");
	const {minutes,down,reason}=shiftTiming(b),shift=validShift(b.shift);
	const [found] = await db.query(
		"SELECT * FROM payroll_batches WHERE unit_code=? AND reference=? FOR UPDATE",
		[a.unit, ref],
	);
	if (
		found &&
		(found.month_key !== day.slice(0, 7) || found.center_id !== center.id)
	)
		fail(409, "Bulan atau pusat biaya referensi payroll berbeda.");
	const key =
		found?.id ??
		Number(
			(
				await db.query(
					"INSERT INTO payroll_batches(unit_code,reference,month_key,center_id,verified_by) VALUES(?,?,?,?,?)",
					[a.unit, ref, day.slice(0, 7), center.id, a.id],
				)
			).insertId,
		);
	await db.query(
		"INSERT INTO production_batches(id,day,shift_name,shift_minutes,downtime,stop_reason) VALUES(?,?,?,?,?,?)",
		[key, day, shift, minutes, down, reason],
	);
	return { id: key };
}
export async function reviseBatch(db: DB, a: Actor, b: Input) {
	const d = await batch(db, a, id(b.batchId));
	if (d.state !== "draft" || id(b.version) !== d.version)
		fail(
			409,
			"Batch sudah berubah. Produksi perlu membuka ulang Pengolahan batch dan memilih draf terbaru.",
		);
	await lockPeriod(db, d.business_day);
	const {minutes,down,reason}=shiftTiming(b),shift=validShift(b.shift);
	await db.query(
		"UPDATE production_batches SET shift_name=?, shift_minutes=?, downtime=?,stop_reason=?,version=version+1 WHERE id=?",
		[shift, minutes, down, reason,d.id],
	);
	await audit(
		db,
		a,
		"production.revise",
		JSON.stringify([
			d.id,
			d.version,
			d.shift_name,
			d.shift_minutes,
			d.downtime,d.stop_reason,
			shift,
			minutes,
			down,reason,
		]),
	);
	return { id: d.id, version: d.version + 1 };
}
export async function processBatch(db: DB, a: Actor, b: Input) {
	const k = id(b.batchId),
		d = await batch(db, a, k),
		day = d.business_day;
	return action(db, a, "process", b, day, { batch: k }, async (_x, e) => {
		if (d.version > 1 && Number(b.version) !== d.version)
			fail(
				409,
				"Shift sudah berubah. Produksi perlu memuat ulang batch dan memeriksa durasi sebelum mengolah.",
			);
		if (d.state !== "draft") fail(409, "Batch sudah diolah.");
		let raw = 0n,
			rework = 0n,
			material = 0n,
			stockCost = 0n,
			line = 0;
		const inputs = rows(b.inputs);
		for (const [index, input] of inputs.entries()) {
			const item = await master(db, a, input.itemId, "item"),
				loc = await master(db, a, input.locationId, "location"),
				lot = str(input.lot, 60),
				q = qty(input.qty);
			if (["KAR", "TRANSIT", "RET-Q"].includes(loc.code))
				fail(422, "Hasil masih di karantina.");
			const s = await balance(db, item.id, loc.id, lot);
			await checkLotDate(db, item.id, loc.id, lot, day);
			if (q > s.qty) fail(409, "Saldo lot tidak mencukupi.");
			let value = portion(s.value, q, s.qty),
				origin = null;
			if (loc.code === "ULANG") {
				const [src] = await db.query(
					"SELECT x.id,x.quantity,x.amount+COALESCE((SELECT SUM(delta) FROM disposition_cost_changes WHERE disposition_id=x.id),0) amount FROM production_actions x JOIN production_outputs o ON o.id=x.output_id WHERE x.kind='rework' AND x.unit_code=? AND CONCAT('M4-D-',x.id)=? AND o.item_id=? AND x.day<=?",
					[a.unit, lot, item.id, day],
				);
				if (!src) fail(422, "Sumber olah ulang tidak valid.");
				origin = src.id;
				const [previous] = await db.query(
					"SELECT COALESCE(SUM(qty),0) used FROM production_inputs WHERE rework_id=?",
					[origin],
				);
				value = slice(
					cents(src.amount, true),
					qty(previous.used, true),
					q,
					qty(src.quantity),
				);
				rework += q;
			} else {
				if (["CPO", "PK"].includes(item.code))
					fail(422, "Gunakan disposisi olah ulang untuk produk.");
				if (item.code === "TBS") raw += q;
				stockCost += value;
			}
			material += value;
			await move(db, e, ++line, item.id, loc.id, lot, -q, origin ? 0n : -value);
			await db.query("INSERT INTO production_inputs VALUES(?,?,?,?,?,?,?,?)", [
				k,
				index + 1,
				item.id,
				loc.id,
				lot,
				decimal(q, 3),
				decimal(value),
				origin,
			]);
		}
		if (
			raw + rework === 0n ||
			raw + rework > BigInt(d.shift_minutes - d.downtime) * 500000n
		)
			fail(422, "Masukan melampaui kapasitas 30.000 kg per jam atau kosong.");
		const output = rows(b.outputs);
		if (
			output.length !== 2 ||
			new Set(output.map((x) => x.item)).size !== 2 ||
			output.some((x) => !["CPO", "PK"].includes(String(x.item)))
		)
			fail(422, "Catat hasil CPO dan PK.");
		const total = output.reduce((sum, x) => sum + qty(x.qty, true), 0n);
		if (!total || total > raw + rework)
			fail(422, "Jumlah hasil tidak sesuai neraca massa.");
		const oh = cents(b.overhead ?? "0", true),
			cost = material + oh;
		let used = 0n;
		for (const row of output) {
			const q = qty(row.qty, true),
				item = await code(db, a, "item", String(row.item)),
				v = slice(cost, used, q, total);
			const o = await db.query(
				"INSERT INTO production_outputs(batch_id,item_id,qty,amount,reason) VALUES(?,?,?,?,?)",
				[k, item, decimal(q, 3), decimal(v), q ? "" : str(row.reason, 200)],
			);
			if (q)
				await move(
					db,
					e,
					++line,
					item,
					await code(db, a, "location", "KAR"),
					quarantineLot(Number(o.insertId)),
					q,
					0n,
				);
			used += q;
		}
		const legs = new Map<string, bigint>();
		addLeg(legs, "1312", stockCost + oh);
		addLeg(legs, "1101", -stockCost);
		addLeg(legs, "5203", -oh);
		if (stockCost + oh) await writeJournal(db, a.unit, e, day, legs);
		await db.query(
			"UPDATE production_batches SET state='processed',material=?,overhead=?,version=version+1 WHERE id=?",
			[decimal(material), decimal(oh), k],
		);
	});
}
