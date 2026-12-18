// Weight in grams, amounts in 1/100 rupiah. Match the posting layer's half-up rounding.
export const CONTRACT_TAX = 11;
export const OFFICIAL_SHIFTS = [
	["Shift 1", "Shift 1 (06.00–14.00)"],
	["Shift 2", "Shift 2 (14.00–22.00)"],
	["Shift 3", "Shift 3 (22.00–06.00)"],
] as const;
export const OFFICIAL_SHIFT_CODES: readonly string[] = OFFICIAL_SHIFTS.map(
	([code]) => code,
);
export function salesValue(grams:bigint,price:bigint,taxBps:number){
 const net=(grams*price+500n)/1000n;
 const tax=(net*BigInt(taxBps)+5000n)/10000n;
 return {net,tax,total:net+tax};
}
export function requiredDeposit(total:bigint,percent:unknown,nominal:bigint){
 if(total===0n)return 0n;
 if(percent==null||percent==="")return nominal;
 return (total*BigInt(String(percent))+50n)/100n;
}
export function jakartaToday(){
 return new Date(Date.now()+7*3600000).toISOString().slice(0,10);
}
