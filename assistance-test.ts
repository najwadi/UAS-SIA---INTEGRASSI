// Replay a third synthetic batch only in memory. No requests hit the deployed demo.
import worker from "./dist/server/index.js";
import { database } from "./mock-d1.mjs";
import assert from "node:assert/strict";
const DB = database(),
	origin = "https://demo.invalid";
const cookies = new Map();
const day = "2026-12-13";
async function post(role, path, payload, version?, token?) {
	const headers = {
		origin,
		"x-andira-client": "portal",
		"content-type": "application/json",
	};
	if (!cookies.has(role)) {
		const login = await worker.fetch(
			new Request(origin + "/api/v1/auth/login", {
				method: "POST",
				headers,
				body: JSON.stringify({ demoRole: role, password: "Andira2026!" }),
			}),
			{ DB },
		);
		assert.equal(login.status, 200, role);
		cookies.set(role, login.headers.get("set-cookie").split(";")[0]);
	}
	headers.cookie = cookies.get(role);
	if (version) headers["if-match"] = '"' + version + '"';
	if (token) headers["idempotency-key"] = "TEST-2612-"+token;
	const r = await worker.fetch(
		new Request(origin + "/api/v1/" + path, {
			method: payload===undefined?"GET":"POST",
 headers,
 body:JSON.stringify(payload),
		}),
		{ DB },
	);
	const reply = await r.json();
	if (r.status !== 200)
		throw Error(path + " (" + r.status + ") " + reply.message);
	return reply;
}

import {contractEnd} from "./shared/hr-workflows.ts";
for(const [start,months,end] of [
 ["2027-03-01",12,"2028-02-29"],["2028-02-29",12,"2029-02-28"],["2026-01-31",1,"2026-02-28"],["2026-12-17",6,"2027-06-16"],["2026-12-01",0,""]
]) assert.equal(contractEnd(String(start),Number(months)),end);

const act=(role:string,key:number,action:string,fields={})=>post(role,"support/records/"+key+"/"+action,{day,actionNote:"Diperiksa",version:1,...fields});
const position={title:"Operator 2",salary:"5100000",grade:"G3",previousId:-1};
await assert.rejects(post("hrd","positions",position),/403/);
await post("admin","positions",position);
await assert.rejects(post("admin","positions",{...position,grade:"G4"}),/409/);
const vacancy={day,reference:"HR-NEW",title:"Operator 2",salary:"5100000",grade:"G3",headcount:1};
await assert.rejects(post("hrd","support/vacancy",{...vacancy,headcount:0}),/422/);
for(const mismatch of [{grade:"G1"},{salary:"1"},{title:"Unknown"}])await assert.rejects(post("hrd","support/vacancy",{...vacancy,...mismatch}),/409/);
const {id}=await post("hrd","support/vacancy",vacancy);
const candidate={day,reference:"LMR-01",title:"Pelamar A",parentId:id};
await assert.rejects(post("hrd","support/candidate",candidate),/409/);
await assert.rejects(act("hrga",id,"approve"),/403/);
await act("manajer",id,"consider");
await act("manajer",id,"consider");
assert.equal(DB.db.prepare("SELECT version FROM hr_records WHERE id=?").get(id).version,2);
await act("manajer",id,"approve",{version:2});
const a=await post("hrd","support/candidate",candidate);
const b=await post("hrd","support/candidate",{...candidate,title:"Pelamar B",reference:"LMR-02"});
await assert.rejects(act("hrd",a.id,"offer",{offeredSalary:"4900000"}),/409/);
await act("hrd",a.id,"offer");
await act("hrd",b.id,"offer");
await assert.rejects(act("hrd",a.id,"negotiate",{version:2,requestedSalary:"5100000"}),/422/);
await act("hrd",a.id,"negotiate",{version:2,requestedSalary:"5800000"});
await assert.rejects(act("hrd",a.id,"hire",{version:3}),/409/);
await assert.rejects(act("hrd",a.id,"acceptPay",{version:3}),/403/);
assert((await post("manajer","support",undefined)).rows.some(r=>r.id===a.id));
await act("manajer",a.id,"declinePay",{version:3});
await act("hrd",a.id,"negotiate",{version:4,requestedSalary:"5700000"});
await assert.rejects(act("manajer",a.id,"acceptPay",{version:3}),/409/);
await assert.rejects(act("manajer",a.id,"counterPay",{version:5,counterSalary:"5800000"}),/422/);
await act("manajer",a.id,"counterPay",{version:5,counterSalary:"5500000"});
await act("hrd",a.id,"waitPay",{version:6});
const hired=await act("hrd",a.id,"hire",{version:7});
assert.equal((await act("hrd",a.id,"hire",{version:7})).employeeId,hired.employeeId);
await assert.rejects(act("hrd",b.id,"hire",{version:2}),/Kuota/);
await assert.rejects(post("hrd","support/candidate",{...candidate,reference:"LMR-03"}),/Kuota/);
const result=await post("hrga","support",undefined);
const terms=result.terms.find(t=>t.employeeId===hired.employeeId);
assert.equal(terms.grade,"G3");assert.equal(terms.salary,"5500000.00");
assert.deepEqual((await post("mandor","support",undefined)).terms,[]);
const agreement={reference:"KTR-01",day:"2027-03-01",employeeId:hired.employeeId,centerId:DB.db.prepare("SELECT id FROM master_records WHERE kind='cost_center' AND unit_code='PKS' AND active=1").get().id,grade:terms.grade,title:terms.title,salary:terms.salary,contractType:"PKWT",months:"12"};
for(const data of [{salary:"1"},{title:"Direktur"},{grade:"G4"},{end:"2028-02-28"}])await assert.rejects(post("hrga","support/contract",{...agreement,...data}),/409/);
await assert.rejects(post("hrga","hr/employees/"+hired.employeeId+"/placements",{...agreement,starts:agreement.day}),/409/);
const doc=await post("hrga","support/contract",agreement);
assert.equal((await post("hrga","support/records/"+doc.id,undefined)).details.end,"2028-02-29");
await assert.rejects(act("hrd",a.id,"deactivate",{version:8}),/409/);
await act("hrd",doc.id,"approve",{day:agreement.day});
const place=DB.db.prepare("SELECT * FROM employee_placements WHERE employee_id=?").get(hired.employeeId);
assert.equal(Number(place.monthly_salary),5500000);
assert.equal(place.ends,"2028-02-29");
await assert.rejects(act("hrd",a.id,"deactivate",{version:8}),/409/);
await assert.rejects(act("hrga",a.id,"deactivate",{version:8}),/403/);
await act("hrd",a.id,"deactivate",{version:8,day:"2028-03-01"});
assert(!(await post("hrga","support",undefined)).employees.find(r=>r.id===hired.employeeId));
await assert.rejects(post("hrga","support/contract",{...agreement,reference:"KTR-02"}),/nonaktif/);
assert.equal((await post("hrd","support/records/"+a.id,undefined)).state,"Nonaktif");
console.log("Recruitment, approval, quotas, contract dates, terms, deactivation and history OK");
