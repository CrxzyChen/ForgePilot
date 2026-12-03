import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import electron from 'electron';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-VALIDATION-WORKER-FEASIBILITY.json',spec=JSON.parse(readFileSync(contract,'utf8'));for(const r of spec.sources)assert.equal(hashFile(r.path),r.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/validation-worker-feasibility-')),files=[];
const save=(name,text)=>{const p=join(out,name);writeFileSync(p,text);files.push(p);return p;};
const numeric=JSON.stringify(resolve('studio/electron/renderer/skin-output-numeric-kernel.ts').replaceAll('\\','/'));
const shared=`import {validateSkinOutputSegment} from ${numeric};
function validate(values){const bounds=[];let error;try{for(let segment=0;segment<128;segment++){const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];bounds.push({min,max});validateSkinOutputSegment(values,segment*6144,(segment+1)*6144,true,min,max);}}catch(e){error=String(e.message);}return{bounds,error};}`;
const worker=save('worker.ts',shared+`\nonmessage=({data})=>{const start=performance.now(),result=validate(new Float32Array(data.buffer));postMessage({id:data.id,buffer:data.buffer,result,computeMs:performance.now()-start},[data.buffer]);};`);
const workerBuild=await build({entryPoints:[worker],outfile:join(out,'worker.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(join(out,'worker.js'));
const renderer=save('renderer.ts',shared+`
window.run=async()=>{
 const check=(v,m)=>{if(!v)throw Error(m)};
 const equal=(a,b)=>Object.is(a,b)||!!(a&&b&&typeof a==='object'&&typeof b==='object'&&Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]))),same=(a,b,m)=>check(equal(a,b),m);
 const initial=new Float32Array(3*1024*1024/4);for(let i=0;i<initial.length;i+=16){initial[i]=Math.sin(i*.001);initial[i+1]=Math.cos(i*.003);initial[i+2]=(i%1000)*.001;initial[i+3]=1;initial[i+6]=1;initial[i+7]=1;initial[i+8]=1;initial[i+11]=1;initial[i+13]=1;initial[i+15]=1;}
 const reference=validate(initial);check(!reference.error&&reference.bounds.length===128,'Valid neutral fixture');const initialDigest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',initial)));
 const workerUrl=URL.createObjectURL(new Blob([${JSON.stringify(readFileSync(join(out,'worker.js'),'utf8'))}],{type:'text/javascript'})),worker=new Worker(workerUrl);URL.revokeObjectURL(workerUrl);
 let pending,sequence=0,terminated=false,transferDetaches=0,returned=0;
 worker.onmessage=({data})=>{if(!pending||data.id!==pending.id)throw Error('WORKER_IDENTITY');const p=pending;pending=undefined;clearTimeout(p.timer);returned++;p.resolve(data);};
 const send=buffer=>new Promise((resolve,reject)=>{check(!pending,'Only one pending buffer');const id=++sequence,timer=setTimeout(()=>{pending=undefined;reject(Error('WORKER_TIMEOUT'));},5000);pending={id,resolve,reject,timer};worker.postMessage({id,buffer},[buffer]);check(buffer.byteLength===0,'Ownership did not transfer');transferDetaches++;});
 const channel=new MessageChannel();let probe;channel.port1.onmessage=()=>{const p=probe;probe=undefined;p.resolve(performance.now()-p.start);};
 const queued=()=>new Promise(resolve=>{check(!probe,'One probe');probe={resolve,start:performance.now()};channel.port2.postMessage(0);});
 let buffer=initial.buffer;const direct=[],remote=[],workerTimes=[],directProbe=[],remoteProbe=[];const negative=[];
 try{
  for(let i=0;i<12;i++){validate(new Float32Array(buffer));const r=await send(buffer);buffer=r.buffer;same(r.result,reference,'Warmup parity');}
  for(let pair=0;pair<40;pair++)for(const mode of pair%2?['worker','direct']:['direct','worker']){
   const pulse=queued(),start=performance.now();let result;
   if(mode==='direct'){result=validate(new Float32Array(buffer));direct.push(performance.now()-start);directProbe.push(await pulse);}
   else{const r=await send(buffer);remote.push(performance.now()-start);workerTimes.push(r.computeMs);buffer=r.buffer;result=r.result;remoteProbe.push(await pulse);}
   same(result,reference,'Exact128bounds');
  }
  same(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer))),initialDigest,'All transferred bytes unchanged');
  {const values=new Float32Array(buffer);for(let i=0;i<6144;i+=16)values[i]=-0;const expected=validate(values);check(Object.is(expected.bounds[0].min[0],-0)&&Object.is(expected.bounds[0].max[0],-0),'Signed zero fixture');const r=await send(buffer);buffer=r.buffer;same(r.result,expected,'Exact signed-zero bounds');const restored=new Float32Array(buffer);for(let i=0;i<6144;i+=16)restored[i]=Math.sin(i*.001);}
  for(const [name,offset,value]of [['tangent',7,0],['nan-position',16*400,NaN],['normal',16*800+6,2],['tangent-sign',16*1200+11,0],['outline',16*1600+13,3]]){const values=new Float32Array(buffer),old=values[offset];values[offset]=value;const expected=validate(values);check(expected.error,'Negative fixture');const r=await send(buffer);buffer=r.buffer;same(r.result,expected,'Partial bounds/error parity '+name);new Float32Array(buffer)[offset]=old;negative.push({name,error:expected.error,partialBounds:expected.bounds.length});}
  same(validate(new Float32Array(buffer)),reference,'Restored negatives');
  same(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer))),initialDigest,'All bytes restored after negatives');
 }finally{if(pending){clearTimeout(pending.timer);pending=undefined;}worker.terminate();terminated=true;channel.port1.close();channel.port2.close();}
 const stats=values=>{const s=values.toSorted((a,b)=>a-b);return{samples:s.length,p50:(s[19]+s[20])/2,p95:s[37],maximum:s.at(-1)};};
 check(transferDetaches===returned&&terminated&&!pending&&!probe,'Teardown ownership');
 return{status:'PASS',bytes:buffer.byteLength,segments:128,vertices:49152,pairs:40,direct:stats(direct),workerRoundtrip:stats(remote),workerComputeOwnClock:stats(workerTimes),queuedRendererTask:{direct:stats(directProbe),worker:stats(remoteProbe)},samples:{direct,remote,workerTimes,directProbe,remoteProbe},negative,exactSignedZeroAndNonfiniteBounds:true,fullBufferHashBeforeAfter:true,transferDetaches,returned,terminated,pending:0,scope:'Actual Worker feasibility and queued MessageChannel probe only. No GPUreadback, ordinaryinput, fullmemory/lifecycle orperformance qualification.'};
};`);
const deps=await build({entryPoints:[renderer],outfile:join(out,'renderer.js'),bundle:true,platform:'browser',metafile:true,logLevel:'silent'});files.push(join(out,'renderer.js'));
const html=save('index.html','<script src="renderer.js"></script>'),result=join(out,'result.json');
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user-data'))});app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});const r=await w.webContents.executeJavaScript('window.run().catch(e=>({status:"FAIL",error:String(e),stack:e.stack}))');fs.writeFileSync(${JSON.stringify(result)},JSON.stringify(r));w.close();app.exit(r.status==='PASS'?0:1)}catch(e){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(e)}));w?.close();app.exit(1)}});`);
await runEngineGate('N08','engine-product-development/1','validation-worker-feasibility','ACTUAL_WORKER_NUMERIC_AND_OWNERSHIP_FEASIBILITY_NOT_PRODUCTION',[
 {id:'full3mib-128segment-parity-transfer-40paired-timings-negative-errors-and-termination',run(){const run=spawnSync(electron,[main],{encoding:'utf8',windowsHide:true,timeout:30000});save('process.json',JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(result);assert(!run.error);const r=JSON.parse(readFileSync(result,'utf8'));assert.equal(r.status,'PASS',r.error);assert.equal(run.status,0);assert.equal(r.pairs,40);assert.equal(r.negative.length,5);assert.equal(r.pending,0);assert.equal(r.transferDetaches,r.returned);return r;}}
],[import.meta.filename,contract,...Object.keys(workerBuild.metafile.inputs),...Object.keys(deps.metafile.inputs)],()=>files);
