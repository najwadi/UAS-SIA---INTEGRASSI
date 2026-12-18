import type {CellRow,Master} from "../../app/workspace-api";
import {money} from "../../app/workspace-api";
import type {Field,Option} from "../m3/Operations";
import {CONTRACT_TAX} from "../../../../../shared/trade.ts";
type Data=Record<string,CellRow[]>;
type Values=Record<string,string>;
export function contractLabel(d:Data,m:Master[],r:CellRow){
 const customer=d.customers.find(x=>x.id===r.customer_id);
 return [customer?.name,m.find(x=>x.id===r.item_id)?.code,"Mutu "+r.grade,money(String(r.price))+"/kg",r.agreement+" · v"+r.revision].filter(Boolean).join(" · ");
}
export const percentages=["10","20","30","40","50","75","100"];
export function contractFields(v:Values, base:Field[],d:Data,masters:Master[],draft:Values):Field[]{
 const earlier=d.contracts.filter(k=>String(k.customer_id)===v.customerId);
 const latest=earlier.filter(k=>!earlier.some(other=>other.agreement===k.agreement&&Number(other.revision)>Number(k.revision)));
 const revise=v.contractMode==="revise";
 const old=revise?latest.find(k=>"v"+k.id===v.version):undefined;
 const version=Number(old?.revision??0)+1;
 const product=masters.find(m=>String(m.id)===(old?String(old.item_id):v.itemId));
 const key=v.customerId+"-"+v.contractMode+"-"+v.version;
 const versions=latest.map((k):Option=>{
 const m=masters.find(m=>m.id===k.item_id);
 return ["v"+k.id,[k.agreement,"v"+k.revision,m?.code,"Mutu "+k.grade,money(String(k.price))+"/kg",m?.sellPrice&&Number(m.sellPrice)!==Number(k.price)?"Harga berubah":""].filter(Boolean).join(" · ")];
 });
 const modeField:Field={name:"contractMode",label:"Jenis pengajuan",initial:"new",depends:v.customerId,options:[["new","Kontrak baru · Versi 1"],["revise","Revisi harga atau ketentuan"]],help:"Pilih revisi jika pelanggan menyetujui perubahan kontrak lama. Harga di Master data tidak mengubah kontrak secara otomatis."};
 const grades=Array.from(new Set(["A","B",...d.lots.filter(l=>l.item===product?.code).map(l=>String(l.grade)),...d.contracts.filter(k=>k.item_id===product?.id).map(k=>String(k.grade))]));
 const mode=old?String(old.deposit_percent??(Number(old.deposit)>0?"fixed":"none")):"30";
 return base.flatMap(f=>f.name==="version"?(revise?[modeField,f]:[modeField]):[f]).filter(f=>f.name!=="deposit"||(draft.depositMode??mode)==="fixed").map(f=>{
 switch(f.name){
 case "reference":return {...f,label:old?"Nomor dokumen revisi":"Nomor kontrak"};
 case "version":return {...f,label:"Kontrak yang direvisi",initial:"",depends:v.customerId,options:versions,emptyHelp:v.customerId?"Belum ada kontrak pelanggan ini. Pilih Kontrak baru untuk membuat versi 1.":"Pilih pelanggan dahulu.",help:old?"Versi "+old.revision+" → versi "+version+". Periksa harga dan syarat sebelum menyimpan.":"Pilih nomor kontrak asal. Versi berikutnya dihitung otomatis."};
 case "itemId":return old?{...f,depends:key,derived:true,initial:String(old.item_id),display:product?.name}: {...f,depends:key,options:f.options?.map(([id,t])=>[id,masters.find(m=>String(m.id)===id)?.code+" · "+t])};
 case "price":return {...f,derived:true,initial:product?.sellPrice??"",display:product?.sellPrice?money(product.sellPrice):product?"Belum ada harga":"Pilih produk",help:old&&product?.sellPrice?"Sebelumnya "+money(String(old.price))+"/kg. "+(Number(old.price)===Number(product.sellPrice)?"Harga tetap.":"Harga baru dari Admin, sebelum pajak."):"Harga jual sebelum pajak dari Admin → Master data."};
 case "taxRate":return {...f,depends:key,initial:String(old?Number(old.tax_bps)/100:CONTRACT_TAX),min:0,step:"0.01",help:"Tarif pajak/PPN kontrak (0–100%). Default PPN 11%."};
 case "grade":return {...f,depends:key+"-"+product?.id,options:grades.map(s=>[s,"Mutu "+s+(d.lots.some(l=>l.item===product?.code&&l.grade===s)?" · stok QC tersedia":"")]),initial:String(old?.grade??"")};
 case "control":return {...f,depends:key,initial:String(old?.control_point??"delivery"),help:"Menentukan kapan barang berpindah ke pelanggan dan pendapatan dicatat."};
 case "right":return {...f,depends:key,initial:String(old?.billing_right??"unconditional"),help:"Pilih tagih di muka hanya jika kontrak mengizinkan invoice sebelum serah terima."};
 case "deliveryPlace":return {...f,depends:key,initial:old&&old.delivery_place!=="Belum ditentukan"?String(old.delivery_place):""};
 case "termDays":return {...f,depends:key,initial:String(old?.term_days??30),min:0,step:"1",help:"Jumlah hari dari tanggal invoice hingga jatuh tempo."};
 case "depositMode":return {...f,depends:key,initial:mode,help:"Uang muka dihitung dari total pesanan termasuk pajak. Gudang baru bisa mengirim setelah Treasury memverifikasinya."};
 case "deposit":return {...f,depends:key,initial:old&&Number(old.deposit)>0?String(old.deposit):"",min:0.01};
 default:return f;
 }
 });
}
export function contractPayload(v:Values,d:Data,masters:Master[]){
 const old=v.contractMode==="revise"?d.contracts.find(k=>String(k.customer_id)===v.customerId&&"v"+k.id===v.version):undefined;
 if(v.contractMode==="revise"&&!old)throw new Error("Pilih kontrak asal pelanggan ini sebelum menyimpan revisi.");
 const product=masters.find(m=>String(m.id)===v.itemId);
 return {reference:v.reference,date:v.date,agreement:old?.agreement??v.reference,
 previousContractId:old?.id,version:Number(old?.revision??0)+1,customerId:v.customerId,itemId:v.itemId,rateId:product?.sellRateId,
 price:v.price,taxRate:v.taxRate,grade:v.grade,control:v.control,right:v.right,termDays:v.termDays,
 depositPercent:percentages.includes(v.depositMode)?v.depositMode:undefined,
 deposit:v.depositMode==="fixed"?v.deposit:"0",deliveryPlace:v.deliveryPlace?.trim()||undefined};
}
