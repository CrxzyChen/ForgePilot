// Mechanism diagnostic only: no product scheduler or OS timer-resolution changes.
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {spawn} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
const base=resolve('artifacts/engine-functional/r16-platform-wait-primitives');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),cases=[];
for(const mode of ['setTimeout','Atomics.wait']){
 const worker=new Worker(`const{parentPort,workerData:mode}=require('node:worker_threads');const a=new Int32Array(new SharedArrayBuffer(4));(async()=>{const rows=[];for(let i=0;i<100;i++){const begin=performance.now();if(mode==='setTimeout')await new Promise(r=>setTimeout(r,17));else Atomics.wait(a,0,0,17);rows.push(performance.now()-begin);}parentPort.postMessage(rows)})()`,{eval:true,workerData:mode});
 try{const rows=await new Promise((yes,no)=>{worker.once('message',yes);worker.once('error',no)});assert.equal(rows.length,100);cases.push({mode,rows});}finally{await worker.terminate();}
}
const python=`import json,time,sys\nrows=[]\nfor i in range(100):\n start=time.perf_counter_ns();time.sleep(.017);rows.append((time.perf_counter_ns()-start)/1e6)\nprint(json.dumps({'version':sys.version,'rows':rows}))`;
const child=spawn('python',['-X','utf8','-c',python],{windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
const exit=await new Promise((yes,no)=>{child.once('close',yes);child.once('error',no)});assert.equal(exit,0,stderr);
cases.push({mode:'Python time.sleep',...JSON.parse(stdout)});
for(const c of cases){const v=[...c.rows].sort((a,b)=>a-b);c.stats={meanMs:v.reduce((a,b)=>a+b,0)/v.length,p95Ms:v[94],minMs:v[0],maxMs:v.at(-1)};}
const result={identity:'r16-platform-wait-primitives/1',status:'MEASURED',qualification:'NOT_RUN',versions:process.versions,cases,requestedMs:17,samplesPerPrimitive:100,
 scope:'Sequential standalone mechanism diagnostic. No ordinary Workbench/voice workload or platform changes. Atomics.wait blocks only its dedicated Worker. Python time.sleep implementation must be verified for recorded version before attributing its result to a particular native primitive.',
 sourceHash:createHash('sha256').update(readFileSync(process.argv[1])).digest('hex')};
writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({path:join(out,'result.json'),cases:cases.map(({mode,stats})=>({mode,stats}))}));
