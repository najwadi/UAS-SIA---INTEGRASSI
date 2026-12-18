import { fixed,units,lesser} from "../../app/fixed";
import {money,decimal,type CellRow} from "../../app/workspace-api";
import type {Field,Option} from "../m3/Operations";
type Data=Record<string,CellRow[]>;
const weight=(x:unknown)=>units(x,3);
const kg=(n:bigint)=>fixed(n,3);
export function openWeight(d:Data,l:CellRow,cancel=false){
 const held=d.reservations.filter(r=>r.line_id===l.id);
 const transit=d.shipments.filter(s=>held.some(r=>r.id===s.reservation_id));
 return weight(l.qty)-weight(l.cancelled)-weight(l.controlled)
 -(cancel?0n:held.reduce((s,r)=>s+weight(r.remaining),0n))
 -transit.reduce((s,r)=>s+weight(r.pending)+weight(r.disputed),0n)
}
export function sourceFor(d:Data, id:string){
 const control=id.startsWith("C")?d.controls.find(c=>String(c.id)===id.slice(1)):undefined;
 const shipment=control?d.shipments.find(s=>s.id===control.shipment_id):undefined;
 const reservation=shipment?d.reservations.find(r=>r.id===shipment.reservation_id):undefined;
 const line=d.lines.find(l=>String(l.id)===(control?String(reservation?.line_id):id.slice(1)));
 const contract=d.contracts.find(c=>c.id===line?.contract_id);
 const remaining=control?weight(control.qty)-weight(control.billed_qty)-weight(control.pre_qty):
 line&&contract?.billing_right==="advance"&&weight(line.controlled)===0n&&d.orders.some(o=>o.id===line.order_id&&o.approved_by)?weight(line.qty)-weight(line.cancelled)-weight(line.advance_qty):0n;
 return {contract,remaining};
}
export function billingOptions(d:Data):Option[]{
 return [...d.controls.map(c=>["C"+c.id,"Penyerahan "+c.reference]),
 ...d.lines.map(l=>["A"+l.id,"Tagih awal · "+d.orders.find(o=>o.id===l.order_id)?.reference+" · "+l.item])].flatMap(([id,label])=>{
 const {remaining}=sourceFor(d,id);
 return remaining>0n?[[id,label+" · sisa "+decimal(kg(remaining))+" kg"] as Option]:[];
 })
}
function availableFunds(d:Data,f:CellRow){
 return units(f.remaining)-d.refunds.filter(r=>r.fund_id===f.id&&r.approved_doc&&!r.paid_tx).reduce((s,r)=>s+units(r.amount),0n)
}
export function applicable(d:Data,f:CellRow,i:CellRow){
 if(!f.customer_id||f.customer_id!==i.customer_id)return 0n;
 const maximum=lesser(availableFunds(d,f),units(i.outstanding));
 if(f.kind!=="deposit")return maximum;
 const limit=d.invoiceLines.filter(r=>r.invoice_id===i.id&&d.lines.some(l=>l.id===r.line_id&&l.order_id===f.order_id)).reduce((s,r)=>s+units(r.net)+units(r.tax)-units(r.credited_net)-units(r.credited_tax),0n);
 const paid=d.allocations.filter(a=>a.invoice_id===i.id&&!a.reversed_by&&d.funds.some(x=>x.id===a.fund_id&&x.order_id===f.order_id)).reduce((s,a)=>s+units(a.amount),0n);
 return lesser(maximum,limit-paid);
}
export function saleFields(kind:string,v:Record<string,string>,fields:Field[],d:Data,userId?:number):Field[]{
 const row=(key:string,id:string)=>d[key]?.find(x=>String(x.id)===id);
 const selected=row("funds",v.fundId);
 const line=row("lines",v.lineId);
 const dateOf=(id:unknown)=>String(d.documents.find(doc=>doc.id===id)?.date??"");
 const active=(k:CellRow)=>String(k.contract_day??dateOf(k.id))<=v.date&&!d.contracts.some(n=>n.customer_id===k.customer_id&&k.agreement===n.agreement&&Number(n.revision)>Number(k.revision)&&String(n.contract_day??dateOf(n.id))<=v.date);

 return fields.filter(f=>{
 if(kind==="receipts"&&f.name==="customerId")return v.type==="credit"||v.type==="deposit";
 if(["classify","receipts"].includes(kind)&&f.name==="orderId")return v.type==="deposit";
 return true;
 }).map(f=>{
 const filter=(key:string,predicate:(r:CellRow)=>boolean,depends:string,emptyHelp?:string):Field=>({...f,depends,emptyHelp:emptyHelp??f.emptyHelp,options:f.options?.filter(([id])=>{const r=row(key,id);return r&&predicate(r)})});

 if(kind==="receipts"&&f.name==="customerId")return {...f,optional:false};
 if(kind==="quotes"&&f.name==="contractId")return filter("contracts",active,"","Sales perlu mencatat kontrak yang berlaku pada tanggal ini.");
 if(["orders","invoices"].includes(kind)&&/^source\d+$/.test(f.name)){
 const i=Number(f.name.slice(6)),prior=Array.from({length:i},(_,j)=>v["source"+j]).filter(Boolean);
 const depends=prior.join("|");
 const first=(kind==="orders"?row("contracts",v.source0):v.source0?sourceFor(d,v.source0).contract:undefined);
 return {...f,depends,emptyHelp:prior.length?"Gunakan satu baris per sumber untuk pelanggan yang sama. Untuk invoice, termin juga harus sama. Kurangi jumlah baris jika diperlukan.":f.emptyHelp,options:f.options?.filter(([id])=>{
 if(prior.includes(id))return false;
 const contract=kind==="orders"?row("contracts",id):sourceFor(d,id).contract;
 if(!contract)return false;
 if(kind==="orders"&&!active(contract))return false;
 return !i||!first||(first.customer_id===contract.customer_id&&(kind==="orders"||first.term_days===contract.term_days));
 })};
 }

 if(f.name==="orderId"&&["receipts","classify"].includes(kind))return {...filter("orders",o=>!!o.approved_by&&String(o.customer_id)===v.customerId,v.customerId,"Pilih pelanggan dengan pesanan yang sudah disetujui. Manajemen → Pesanan → Setujui pesanan."),optional:false};
 if(["reserve","cancel"].includes(kind)&&f.name==="lineId"){
 const valid=filter("lines",l=>!!row("orders",String(l.order_id))?.approved_by&&openWeight(d,l,kind==="cancel")>0n,"","Tidak ada sisa pesanan yang bisa dipilih. Periksa persetujuan Manajemen, cadangan Gudang dan pengiriman sebelumnya.");
 return {...valid,options:valid.options?.map(([id,label])=>[id,label+" · sisa "+decimal(kg(openWeight(d,row("lines",id)!,kind==="cancel")))+" kg"] as Option)};
 }
 if(kind==="reserve"&&f.name==="qty"){
 const stock=row("lots",v.lotId);
 return {...f,depends:v.lineId+"-"+v.lotId,initial:stock&&line?kg(lesser(openWeight(d,line),weight(stock.free))):"",min:0.001,step:"0.001",help:"Mengikuti sisa pesanan dan stok bebas. Kurangi jika hanya mencadangkan sebagian."};
 }
 if(kind==="dispute"&&f.name==="qty")return {...f,depends:v.shipmentId,initial:String(row("shipments",v.shipmentId)?.disputed??"")};
 if(kind==="return-qc"&&f.name==="returnId")return filter("returns",r=>weight(r.remaining)>0n,kind,"Tidak ada retur yang perlu diperiksa. Gudang perlu mencatat retur fisik.");
 if(kind==="return-qc"&&f.name==="qty")return {...f,depends:v.returnId,initial:String(row("returns",v.returnId)?.remaining??"")};
 if(kind==="credit-notes"&&f.name==="returnId")return filter("returns",r=>{
 const l=row("invoiceLines",v.invoiceLineId),c=row("controls",String(r.control_id));
 return !!c&&!!l&&row("reservations",String(row("shipments",String(c.shipment_id))?.reservation_id))?.line_id===l.line_id;
 },v.invoiceLineId,"Untuk koreksi retur, pilih baris invoice yang sesuai. Lewati bila tidak terkait retur fisik.");
 if(kind==="returns"&&f.name==="controlId")return filter("controls",c=>weight(c.qty)>weight(c.returned_qty),kind,"Semua serah terima sudah diretur atau belum tersedia.");
 if(kind==="reverse"&&f.name==="allocationId")return filter("allocations",a=>!a.reversed_by,kind,"Belum ada alokasi aktif. Finance dapat memeriksa pembayaran pelanggan.");
 if(kind==="refund-pay"&&f.name==="refundId")return filter("refunds",r=>!!r.approved_doc&&!r.paid_tx,kind,"Periksa persetujuan Manajemen dan riwayat pembayaran refund.");
 if(kind==="refund-approve"&&f.name==="refundId")return filter("refunds",r=>!r.approved_doc&&(userId===undefined||r.actor_id!==userId),kind,"Tidak ada permintaan refund yang menunggu persetujuan pihak lain.");
 if(kind==="credit-approve"&&f.name==="noteId")return filter("credits",r=>!r.approved_doc&&(userId===undefined||r.actor_id!==userId),kind,"Finance perlu mengajukan nota kredit yang belum disetujui oleh pihak lain.");
 if(kind==="reserve"&&f.name==="lotId")return filter("lots",l=>!!line&&l.item===line.item&&l.grade===line.grade&&weight(l.free)>0n,v.lineId,!line?"Pilih baris pesanan dahulu.":"QC perlu merilis lot untuk produk dan mutu pada pesanan ini.");
 if(f.name==="shipmentId"&&["delivery","dispute"].includes(kind))return filter("shipments",s=>Number(kind==="delivery"?s.pending:s.disputed)>0,kind,"Gudang perlu memeriksa sisa surat jalan atau sengketa di Pengiriman.");
 if(kind==="dispatch"&&f.name==="qty")return {...f,depends:v.reservationId,initial:String(row("reservations",v.reservationId)?.remaining??""),help:"Sisa reservasi. Sesuaikan jika hanya mengirim sebagian."};
 if(kind==="delivery"&&f.name==="qty")return {...f,depends:v.shipmentId,initial:String(row("shipments",v.shipmentId)?.pending??""),help:"Cocokkan jumlah yang benar-benar diterima dengan bukti serah terima."};
 if(kind==="orders"&&f.name.startsWith("quote")){
 const id=v["source"+f.name.slice(5)];
 return filter("quotes",q=>String(q.contract_id)===id&&String(q.valid_until)>=v.date&&dateOf(q.id)<=v.date,id+"-"+v.date,"Pilih kontrak. Penawaran harus masih berlaku dan belum dipakai. Boleh dilewati untuk pesanan langsung.");
 }
 if(kind==="orders"&&f.name.startsWith("qty")){
 const q=row("quotes",v["quote"+f.name.slice(3)]);
 return q?{...f,derived:true,initial:String(q.qty),help:"Mengikuti penawaran yang dipilih."}:{...f,depends:v["source"+f.name.slice(3)]};
 }
 if(kind==="invoices"&&f.name.startsWith("qty")){
 const id=v["source"+f.name.slice(3)]??"";
 const remaining=id?sourceFor(d,id).remaining:0n;
 return {...f,depends:id,initial:remaining>0n?kg(remaining):"",step:"0.001",min:0.001,help:"Jumlah yang belum ditagih. Sesuaikan untuk tagihan sebagian."};
 }
 if(f.name==="fundId")return filter("funds",r=>availableFunds(d,r)>0n&&(kind==="classify"?r.kind==="unknown":r.kind!=="unknown"),kind,"Treasury perlu memeriksa penerimaan dan identifikasi dana yang masih bersaldo.");
 if(["classify","refund-requests"].includes(kind)&&f.name==="amount")return {...f,depends:v.fundId,initial:selected?fixed(availableFunds(d,selected)):"",step:"0.01",min:0.01,help:"Saldo tersedia. Kurangi jika hanya diproses sebagian."};
 if(kind==="allocate"&&f.name==="invoiceId")return {...f,depends:v.fundId,emptyHelp:!selected?"Pilih dana pelanggan dahulu.":"Tidak ada sisa tagihan yang cocok. Finance perlu memeriksa pelanggan, pesanan dan alokasi sebelumnya.",options:d.invoices.filter(i=>selected&&applicable(d,selected,i)>0n).map((i):Option=>[String(i.id),i.reference+" · "+money(String(i.outstanding))])};
 if(kind==="allocate"&&f.name==="amount"){
 const inv=row("invoices",v.invoiceId);
 return {...f,depends:v.fundId+"-"+v.invoiceId,initial:inv&&selected?fixed(applicable(d,selected,inv)):"",min:0.01,step:"0.01",help:"Cocokkan dengan sisa dana dan piutang. Untuk uang muka, periksa porsi pesanan."};
 }
 return f;
 });
}
