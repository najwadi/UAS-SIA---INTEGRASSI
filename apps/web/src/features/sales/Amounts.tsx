import { fixed, units, parseUnits } from "../../app/fixed";
import { money, decimal, type CellRow } from "../../app/workspace-api";
import { requiredDeposit, salesValue, CONTRACT_TAX } from "../../../../../shared/trade";
import {sourceFor,applicable,openWeight} from "./assistance";
import {percentages} from "./Contract";
type Values=Record<string,string>;
type Data=Record<string,CellRow[]>;
const rp=(n:bigint)=>money(fixed(n));
export function lineValues(k:CellRow,grams:bigint){
 const price=units(k.price);
 const {total,net,tax}=salesValue(grams,price,Number(k.tax_bps));
 const deposit=requiredDeposit(total,k.deposit_percent,units(k.deposit));
 return {grams,price,net,tax,total,deposit,percent:Number(k.tax_bps)/100};
}
export function orderTotals(d:Data,order:CellRow){
 const rows=d.lines.filter(l=>l.order_id===order.id).map(l=>{
 const k=d.contracts.find(x=>x.id===l.contract_id)!;
 return lineValues(k,units(l.qty,3)-units(l.cancelled,3));
 });
 const total=rows.reduce((s,r)=>s+r.total,0n);
 const needed=rows.reduce((s,r)=>s+(r.deposit>r.total?r.total:r.deposit),0n);
 const paid=units(order.deposit_paid);
 const due=needed>paid?needed-paid:0n;
 return {rows,total,needed,paid,due};
}
export function paymentRows(d:Data){
 return d.orders.map(o=>{
 const {total,needed,paid,due}=orderTotals(d,o);
 return {reference:o.reference,customer:d.customers.find(c=>c.id===o.customer_id)?.name??"",total:rp(total),needed:rp(needed),paid:rp(paid),due:rp(due),
 progress:!o.approved_by?"Tinjauan Manajemen":due>0n?"Menunggu Treasury":needed>0n?"Uang muka terpenuhi":"Tanpa uang muka"};
 });
}
function chosenOrder(kind:string,v:Values,d:Data){
 const reservation=d.reservations.find(r=>String(r.id)===v.reservationId);
 const l=d.lines.find(r=>kind==="dispatch"?r.id===reservation?.line_id:String(r.id)===v.lineId);
 return d.orders.find(o=>String(o.id)===v.orderId||o.id===l?.order_id);
}
function preview(kind:string,v:Values,d:Data){
 const lines:ReturnType<typeof lineValues>[]=[];
 const add=(k:CellRow|undefined,q:string)=>{
 if(k?.price&&units(q,3)>0n)lines.push(lineValues(k,units(q,3)));
 };
 if(kind==="contracts"){
 const rate=parseUnits(v.taxRate,2);
 const taxBps=rate!==null&&rate>=0n&&rate<=10000n?Number(rate):CONTRACT_TAX*100;
 add({price:v.price,tax_bps:taxBps,deposit_percent:percentages.includes(v.depositMode)?v.depositMode:null,deposit:v.deposit||0},v.estimate);
 }
 if(kind==="quotes")add(d.contracts.find(k=>String(k.id)===v.contractId),v.qty);
 if(kind==="orders"||kind==="invoices"){
 for(let i=0;"source"+i in v;i++){
 const id=v["source"+i];
 if(!id)continue;
 add(kind==="orders"?d.contracts.find(k=>String(k.id)===id):sourceFor(d,id).contract,v["qty"+i]);
 }
 }
 return lines;
}
const kgText=(n:bigint)=>decimal(fixed(n,3).replace(/\.?0+$/,"")||"0")+" kg";
export function shortage(kind:string,v:Values,d:Data,masters:{id:number;code:string}[]){
 const demand=new Map<string,bigint>();
 function add(k:CellRow|undefined,q:unknown){
 const code=masters.find(m=>m.id===k?.item_id)?.code;
 if(!k||!code||units(q,3)<=0n)return;
 const key=code+" · "+String(k.grade).toUpperCase();
 demand.set(key,(demand.get(key)??0n)+units(q,3));
 }
 if(kind==="orders")for(let i=0;"source"+i in v;i++)add(d.contracts.find(k=>String(k.id)===v["source"+i]),v["qty"+i]);
 if(kind==="quotes")add(d.contracts.find(k=>String(k.id)===v.contractId),v.qty);
 if(kind==="contracts")add({item_id:Number(v.itemId),grade:v.grade},v.grade?v.estimate:"");
 if(kind==="approve")for(const l of d.lines.filter(l=>String(l.order_id)===v.orderId))add(d.contracts.find(k=>k.id===l.contract_id),fixed(units(l.qty,3)-units(l.cancelled,3),3));
 return [...demand].flatMap(([key,n])=>{
 const free=d.lots.filter(l=>l.item+" · "+String(l.grade).toUpperCase()===key).reduce((s,l)=>s+units(l.free,3),0n);
 return n>free?[key+" · Kurang "+kgText(n-free)+". Diminta "+kgText(n)+", stok bebas "+kgText(free)+". Koordinasikan tambahan dengan Produksi dan QC atau sepakati pengiriman bertahap."]:[];
 });
}
export function saleWarning(kind:string,v:Values,d:Data){
 if(["allocate","classify","refund-requests","receipts"].includes(kind)&&v.amount){
  const amt=parseUnits(v.amount,2);
  if(amt===null||amt<=0n)return "Nominal harus berupa angka positif maksimal 2 desimal.";
 }
 if(["reserve","dispatch","delivery","returns","return-qc","quotes"].includes(kind)&&v.qty){
  const q=parseUnits(v.qty,3);
  if(q===null||q<=0n)return "Jumlah (kg) harus berupa angka positif maksimal 3 desimal.";
 }
 if(kind==="allocate"){
 const f=d.funds.find(x=>String(x.id)===v.fundId),i=d.invoices.find(x=>String(x.id)===v.invoiceId);
 if(f&&i&&units(v.amount)>applicable(d,f,i))return "Alokasi melebihi batas "+rp(applicable(d,f,i))+" sebesar "+rp(units(v.amount)-applicable(d,f,i))+". Finance perlu mencocokkan sisa dana dan piutang.";
 }
 if(kind==="reserve"){
 const lot=d.lots.find(l=>String(l.id)===v.lotId),line=d.lines.find(l=>String(l.id)===v.lineId);
 if(lot&&units(v.qty,3)>units(lot.free,3))return "Lot kurang "+kgText(units(v.qty,3)-units(lot.free,3))+". Gudang dapat mencadangkan "+kgText(units(lot.free,3))+" lalu memilih lot lain untuk sisanya.";
 if(line&&units(v.qty,3)>openWeight(d,line))return "Melebihi sisa pesanan "+kgText(openWeight(d,line))+". Gudang perlu memeriksa cadangan sebelumnya.";
 }
 if(kind==="orders"||kind==="invoices"){
 for(let i=0;"source"+i in v;i++){
  if(!v["source"+i]||!v["qty"+i])continue;
  const q=parseUnits(v["qty"+i],3);
  if(q===null||q<=0n)return `Kuantitas baris ${i+1} harus berupa angka positif maksimal 3 desimal.`;
 }
 }
 if(kind==="invoices"){
 const totals=new Map<string,bigint>();
 for(let i=0;"source"+i in v;i++){
 const id=v["source"+i];if(!id)continue;
 const q=(totals.get(id)??0n)+units(v["qty"+i],3);totals.set(id,q);
 const limit=sourceFor(d,id).remaining;
 if(q>limit)return "Tagihan melebihi sisa "+kgText(limit)+" sebesar "+kgText(q-limit)+". Finance perlu mencocokkan kembali sumber tagihan dan jumlah per baris.";
 }
 }
 if(kind==="contracts"&&v.taxRate){
  const rate=parseUnits(v.taxRate,2);
  if(rate===null||rate<0n||rate>10000n)return "Tarif pajak kontrak harus berupa angka 0 hingga 100% dengan maksimal 2 desimal.";
 }
 if(kind==="contracts"&&v.estimate){
  const est=parseUnits(v.estimate,3);
  if(est===null||est<0n)return "Estimasi jumlah harus berupa angka 0 atau positif maksimal 3 desimal.";
 }
 if(kind==="contracts"&&v.itemId&&!v.price)return "Harga jual belum tersedia. Minta Admin membuka Master data → Harga jual dan pembelian lalu simpan harga per kg produk ini. Muat ulang Pesanan.";
 if(kind==="contracts"&&v.depositMode==="fixed"&&v.deposit){
  const dep=parseUnits(v.deposit,2);
  if(dep===null||dep<=0n)return "Masukkan uang muka positif maksimal 2 desimal, atau pilih Tanpa uang muka.";
 }
 if(kind==="contracts"&&v.termDays&&Number(v.termDays)>3650)return "Termin maksimal 3.650 hari. Periksa kembali jangka waktu yang disepakati.";
 if(kind==="quotes"&&v.validUntil&&v.validUntil<v.date)return "Berlaku sampai ("+v.validUntil.split("-").reverse().join("/")+") mendahului tanggal penawaran. Pilih "+v.date.split("-").reverse().join("/")+" atau sesudahnya.";
 if(["orders","quotes"].includes(kind)&&preview(kind,v,d).some(x=>x.deposit>x.total))return "Uang muka tetap lebih besar dari nilai barang termasuk pajak. Periksa jumlah kg atau gunakan versi kontrak yang sesuai.";
 const o=chosenOrder(kind,v,d);
 if(o&&kind==="dispatch"&&orderTotals(d,o).due>0n)return "Pengiriman belum bisa disimpan. Treasury perlu memverifikasi uang muka untuk pesanan "+o.reference+" di Invoice dan kas. Periksa dana yang sudah tercatat sebelum menambah penerimaan.";
 return "";
}
export function Amounts({kind,v,d,masters}:{kind:string;v:Values;d:Data;masters:{id:number;code:string}[]}){
 const alerts=shortage(kind,v,d,masters).map(t=><p role="status" key={t}><strong>Stok belum cukup</strong> · {t}</p>);
 const rows=preview(kind,v,d);
 const order=chosenOrder(kind,v,d);
 if(order&&["approve","reserve","dispatch","classify","receipts"].includes(kind)){
 const {needed,paid,due,total,rows:items}=orderTotals(d,order);
 return <div className="andira-calc" aria-live="polite">{alerts}
 <strong>{order.reference} · {d.customers.find(x=>x.id===order.customer_id)?.name}</strong>
 {kind==="approve"&&items.map((l,i)=><small key={i}>{decimal(fixed(l.grams,3).replace(/\.?0+$/,""))} kg × {rp(l.price)} + pajak {l.percent}% ({rp(l.tax)}) = {rp(l.total)}</small>)}
 <div className="calc-values"><div><span>Total pesanan</span><strong>{rp(total)}</strong></div><div><span>Uang muka wajib</span><strong>{rp(needed)}</strong></div><div><span>Terverifikasi</span><strong>{rp(paid)}</strong></div><div><span>Masih kurang</span><strong>{rp(due)}</strong></div></div>
 <small>{!order.approved_by?"Periksa produk, kuantitas, pajak dan uang muka sebelum menyetujui pesanan.":due>0n?"Treasury mencocokkan dana masuk dengan nomor pesanan ini sebelum Gudang mengirim barang.":"Syarat uang muka terpenuhi. Cek cadangan stok sebelum pengiriman."}</small>
 </div>;
 }
 if(!rows.length)return null;
 const sub=rows.reduce((s,x)=>s+x.net,0n),tax=rows.reduce((s,x)=>s+x.tax,0n),total=sub+tax,deposit=rows.reduce((s,x)=>s+x.deposit,0n);
 const taxPct=sub>0n?decimal(fixed((tax*10000n+sub/2n)/sub,2))+"%":"0%";
 const dpPct=total>0n?decimal(fixed((deposit*10000n+total/2n)/total,2))+"%":"0%";
 return <div className="andira-calc" aria-live="polite">{alerts}
 <strong>{kind==="contracts"?"Simulasi nilai pesanan":kind==="invoices"?"Perkiraan tagihan":"Perhitungan dari kontrak"}</strong>
 {rows.map((l,i)=><small key={i}>{rows.length>1?"Baris "+(i+1)+" · ":""}{decimal(fixed(l.grams,3).replace(/\.?0+$/,""))} kg × {rp(l.price)}/kg = {rp(l.net)} + pajak {l.percent}% ({rp(l.tax)})</small>)}
 <div className="calc-values"><div><span>Harga sebelum pajak</span><strong>{rp(sub)}</strong></div><div><span>Pajak kontrak ({taxPct})</span><strong>{rp(tax)}</strong></div><div><span>Total termasuk pajak</span><strong>{rp(total)}</strong></div>
 {kind!=="invoices"&&<div><span>Uang muka wajib ({dpPct})</span><strong>{rp(deposit)}</strong></div>}</div>
 {kind==="contracts"&&<small>{deposit>total?"Nominal uang muka melebihi contoh total ini. ":""}Uang muka dihitung ulang sesuai jumlah kg pada pesanan. Simulasi ini tidak mencatat transaksi.</small>}
 {kind==="invoices"&&<small>Nilai akhir mengikuti akumulasi dan pembulatan setiap penyerahan. Pembayaran yang sudah diterima tetap dialokasikan terpisah.</small>}
 </div>;
}
