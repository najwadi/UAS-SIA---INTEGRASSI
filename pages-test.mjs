import assert from 'node:assert/strict';
import worker from './dist/server/index.js';
import {database} from './mock-d1.mjs';

const DB=database();
const origin="https://troverint.github.io";
const base="https://andira.invalid/api/v1/";
const call=(path,{method="GET",data,headers={}}={})=>worker.fetch(
  new Request(base+path,{method,headers:{origin,"X-Andira-Client":"portal",...headers},
    body:data ? JSON.stringify(data): undefined}),{DB});
const login={method:"POST",data:{demoRole:"hrd",password:"Andira2026!"}};
const preflight=await call("auth/login",{method:"OPTIONS",headers:{"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"content-type,x-andira-client,x-andira-session"}});
assert.equal(preflight.status,204);
assert.equal(preflight.headers.get("Access-Control-Allow-Origin"),origin);
assert.equal(preflight.headers.has("Access-Control-Allow-Credentials"),false);
for(const method of ["GET","POST","PATCH"])assert.ok(preflight.headers.get("Access-Control-Allow-Methods").includes(method));
for(const header of ["if-match","idempotency-key","x-andira-session"])assert.ok(preflight.headers.get("Access-Control-Allow-Headers").toLowerCase().includes(header));
for(const bad of ["null","https://troverint.github.io.invalid","https://untrusted.invalid"]){
  for(const test of [login,{method:"OPTIONS"}]){
    const res=await call("auth/login",{...test,headers:{origin:bad}});
    assert.equal(res.status,403);
    assert.equal(res.headers.has("access-control-allow-origin"),false);
  }
}
const badPass=await call("auth/login",{method:"POST",data:{demoRole:"hrd",password:"salah"},headers:{origin:new URL(base).origin}});
assert.equal(badPass.status,401);
const same=await call("auth/login",{...login,headers:{origin:new URL(base).origin}});
assert.deepEqual(await same.json(),{ok:true});
const cookie=same.headers.get("set-cookie").split(";")[0];
const meWithCookie=await call("auth/me",{headers:{cookie}});
assert.equal(meWithCookie.status,401);
assert.equal(meWithCookie.headers.get("access-control-allow-origin"),origin);
const valid=await call("auth/login",login);
assert.equal(valid.status,200);
assert.equal(valid.headers.has("set-cookie"),false);
const {session}=await valid.json();
assert.match(session,/^[a-f0-9]{64}$/);
const headers={"X-Andira-Session":session};
assert.equal((await call("auth/me",{headers:{...headers,origin:new URL(base).origin}})).status,401);
assert.equal((await (await call("auth/me",{headers})).json()).role,"hrd");
const reports=await (await call("reports",{headers})).json();
const csv=await call("reports/"+reports[0]+".csv",{headers});
assert.equal(csv.status,200);
assert.match(csv.headers.get("content-type"),/^text\/csv/);
assert.equal(csv.headers.get("access-control-allow-origin"),origin);
const logout=await call("auth/logout",{method:"POST",headers});
assert.equal(logout.status,200);
assert.equal(logout.headers.has("set-cookie"),false);
assert.equal((await call("auth/me",{headers})).status,401);
assert.equal((await call("auth/me",{headers:{origin:new URL(base).origin,cookie}})).status,200);
console.log("Pages OK: exact origin, preflight, independent sessions, CSV and logout");
