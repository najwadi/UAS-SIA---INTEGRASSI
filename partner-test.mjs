import assert from "node:assert/strict"
import worker from "./dist/server/index.js"
import {database} from "./mock-d1.mjs"
const DB=database(),partner="https://sia-andira.tantoon.my.id"
const call=(path,method,session="",data,origin=partner)=>worker.fetch(new Request("https://andira.invalid/api/v1/"+path,{method,headers:{origin,"x-andira-client":"portal","x-andira-session":session,"content-type":"application/json","access-control-request-method":"PATCH"},body:data&&JSON.stringify(data)}),{DB})
assert.equal((await call("auth/login","OPTIONS")).headers.get("access-control-allow-origin"),partner)
assert.equal((await call("sales","GET","",undefined,partner+".invalid")).status,403)
const roles=(await (await call("auth/demo-accounts","GET")).json()).roles
assert.equal(roles.length,15)
const password="Andira2026!"
assert.equal((await call("auth/login","POST","",{demoRole:"owner",password})).status,403)
assert.equal((await call("auth/login","POST","",{demoRole:"admin"})).status,401)
const checks={hrd:["hr","support","payroll"],hrga:["support"],mandor:["support"],hse:["support"],finance:["finance","payroll"],manajer:["sales"],pengadaan:["purchase"],gudang:["inventory/balances"],produksi:["production"],qc:["production"],sales:["sales"],treasury:["sales"],akuntansi:["accounting/journals","accounting/trial-balance"],auditor:["sales"],admin:["masters","positions"]}
for(const demoRole of roles){
const {session}=await (await call("auth/login","POST","",{demoRole,password})).json()
assert(session)
for(const path of ["auth/me",...checks[demoRole]]){
const response=await call(path,"GET",session)
assert.equal(response.status,200,demoRole+" "+path)
assert.equal(response.headers.get("access-control-allow-origin"),partner)
}
assert.equal((await call("auth/me","GET",session,undefined,"https://troverint.github.io")).status,401)
if(demoRole==="sales")assert.equal((await call("payroll","GET",session)).status,403)
if(demoRole==="auditor")assert.equal((await call("sales/orders","POST",session,{})).status,403)
await call("auth/logout","POST",session,{})
assert.equal((await call("auth/me","GET",session)).status,401)
}
assert.match((await call("masters/1","OPTIONS")).headers.get("access-control-allow-methods"),/PATCH/)
const owner=await worker.fetch(new Request("https://andira.invalid/owner/data",{method:"OPTIONS",headers:{origin:partner}}),{DB})
assert.equal(owner.headers.get("access-control-allow-origin"),null)
console.log("15 roles OK")
