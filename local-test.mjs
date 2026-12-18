import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'andira-'));
const port=process.env.TEST_PORT||'25198';
const origin='http://127.0.0.1:'+port;
for(const first of [true,false]){
 const child=spawn(process.execPath,['preview.mjs'],{env:{...process.env,PORT:port,DATA_DIR:dir},stdio:['ignore','pipe','inherit']});
 const exit=once(child,'exit');
 try{
 await Promise.race([once(child.stdout,'data'),exit.then(()=>{throw Error('Port uji tidak tersedia')})]);
 let cookie='';
 async function api(path,data){
 const res=await fetch(origin+'/api/v1/'+path,{method:data?'POST':'GET',headers:{origin,cookie,'content-type':'application/json','x-andira-client':'portal'},body:JSON.stringify(data)});
 assert.equal(res.status,200,path);
 if(res.headers.has('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0];
 return res.json()
 }
 assert.equal((await fetch(origin+'/workspace')).status,200);
 assert.equal((await api('demo/cycles')).data.length,4);
 assert.equal((await api('auth/demo-accounts')).roles.length,15);
 const badLogin=await fetch(origin+'/api/v1/auth/login',{method:'POST',headers:{origin,'content-type':'application/json','x-andira-client':'portal'},body:JSON.stringify({demoRole:'admin',password:'salah'})});
 assert.equal(badLogin.status,401);
 await api('auth/login',{demoRole:'admin',password:'Andira2026!'});
 if(first)await api('positions',{title:'Uji persistensi',grade:'G2',salary:'5000000',previousId:-1});
 assert.equal((await api('positions')).filter(r=>r.title==='Uji persistensi').length,1);
 await api('auth/logout',{});
 }finally{child.kill();await exit;}
}
console.log('15 akun, login, simpan dan restart OK');
