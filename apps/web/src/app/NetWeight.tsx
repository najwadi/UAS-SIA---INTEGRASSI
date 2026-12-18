import { useEffect, useRef, useState } from "react";
import {units, fixed} from "./fixed";
import { decimal } from "./workspace-api";

type Mass={gross:string;tare:string;unripe:string;otherDeduction:string;decision:string};
const kg=(x:bigint)=>decimal(fixed(x,3).replace(/\.?0+$/,""))+" kg";
const pct=(part:bigint,total:bigint)=>total>0n?decimal(fixed((part*10000n+total/2n)/total,2))+"%":"0,00%";
export function weighPreview(v:Mass){
 if(!v.gross||!v.tare)return {hint:"Isi bruto dan tara untuk melihat netto dan rasio sortasi (%)."};
 if(![v.gross,v.tare,v.unripe||"0",v.otherDeduction||"0"].every(s=>/^\d+(?:\.\d{1,3})?$/.test(s)))return {error:"Semua berat harus nol atau lebih, dengan paling banyak 3 angka desimal."};
 const net=units(v.gross,3)-units(v.tare,3),unripe=units(v.unripe||"0",3),other=units(v.otherDeduction||"0",3),ded=unripe+other;
 if(net<=0n)return {error:"Bruto harus lebih berat dari tara."};
 if(ded>net)return {error:"Total potongan "+kg(ded)+" melebihi netto "+kg(net)+". Periksa berat buah mentah dan potongan lain."};
 if(ded===net && v.decision==="accept")return {error:"Seluruh netto terpotong. Pilih Tolak atau periksa kembali hasil sortasi."};
 const accepted=v.decision==="reject"?0n:net-ded;
 return {net,unripe,other,ded,accepted};
}
export function NetWeight(){
 const ref=useRef<HTMLDivElement>(null);
 const [value,setValue]=useState<Mass>({gross:"",tare:"",unripe:"",otherDeduction:"",decision:""});
 useEffect(()=>{
 const form=ref.current?.closest("form"); if(!form)return;
 const field=(key:string)=>(form.elements.namedItem(key) as HTMLInputElement|null)?.value??"";
 function update(){
 setValue({gross:field("gross"),tare:field("tare"),unripe:field("unripe"),otherDeduction:field("otherDeduction"),decision:field("decision")});
 }
 const reset=()=>queueMicrotask(update);
 update();
 form.addEventListener("input",update);form.addEventListener("change",update);form.addEventListener("reset",reset);
 return ()=>{form.removeEventListener("input",update); form.removeEventListener("change",update);form.removeEventListener("reset",reset)};
 },[]);
 const result=weighPreview(value);
 useEffect(()=>{const input=ref.current?.closest("form")?.elements.namedItem("otherDeduction");if(input instanceof HTMLInputElement)input.setCustomValidity(result.error??"");},[result.error]);
 return <div className="andira-calc" ref={ref} aria-live="polite">
 {result.error?<p role="alert" className="field-error">{result.error}</p>:result.net===undefined?<output aria-label="Netto timbang">{result.hint}</output>:<>
 <div className="calc-values">
 <div><span>Netto timbang</span><output aria-label="Netto timbang">{kg(result.net)}</output></div>
 <div><span>Buah mentah</span><strong>{kg(result.unripe)} ({pct(result.unripe,result.net)})</strong></div>
 <div><span>Potongan lain</span><strong>{kg(result.other)} ({pct(result.other,result.net)})</strong></div>
 <div><span>Total potongan sortasi</span><strong>{kg(result.ded)} ({pct(result.ded,result.net)})</strong></div>
 <div><span>{value.decision?"Buah diterima":"Jika diterima"}</span><strong>{kg(result.accepted)} ({pct(result.accepted,result.net)})</strong></div>
 </div>
 <small>{value.decision==="reject"?"Tiket ditolak. Semua buah dikembalikan dan tidak masuk stok.":"Netto = bruto − tara. Persentase sortasi dihitung otomatis terhadap berat netto. Gudang mencatat stok setelah penerimaan."}</small>
 </>}
 </div>
}
