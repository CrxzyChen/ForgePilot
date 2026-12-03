/** Actual pool.prepare in Electron/WebGL, before modifying production. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
import electron from 'electron';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-INSTANCE-FINITE-LOOP.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
assert.equal(hashFile(spec.source),spec.sourceSha256);assert.equal(hashFile(spec.snapshot),spec.sourceSha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/instance-finite-loop-check-')),files=[];
function save(name,content){const p=join(out,name);writeFileSync(p,content);files.push(p);return p;}
const before='values.some(v=>!Number.isFinite(v))';
const helper=`
function hasNonFiniteInstanceValues(values: Float32Array): boolean {
  // Preserve generic/subclass/own-method dispatch outside ordinary engine buffers.
  if (Object.getPrototypeOf(values) !== Float32Array.prototype || Object.hasOwn(values, 'some'))
    return values.some(value => !Number.isFinite(value));
  for (let index = 0; index < values.length; index++)
    if (!Number.isFinite(values[index])) return true;
  return false;
}
`;
const original=readFileSync(spec.snapshot,'utf8');assert.equal(original.split(before).length,2);
const candidate=save('candidate.ts',original.replace(before,'hasNonFiniteInstanceValues(values)')+helper);
const renderer=save('renderer.ts',`import {StudioPrimitiveInstancePool as Original} from ${JSON.stringify(spec.snapshot)};
import {StudioPrimitiveInstancePool as Candidate} from ${JSON.stringify(candidate)};
const check=(v,m)=>{if(!v)throw Error(m)};
const gl=document.querySelector('canvas').getContext('webgl2');check(gl,'Actual GPU required');
const ids=Array.from({length:1152},(_,i)=>'neutral:object:'+i),values=new Float32Array(ids.length*20);
for(let i=0;i<values.length;i++)values[i]=(i%37)/17;
const pools=[new Original(gl),new Candidate(gl)],allowance=16*1024*1024;
window.prepare=(index,frames)=>{const pool=pools[index];for(let frame=0;frame<frames;frame++){pool.begin();pool.prepare('same',ids,values,allowance);pool.finish();}return pool.report();};
window.check=()=>{
 const reports=[];for(let index=0;index<2;index++){
  const pool=pools[index];window.prepare(index,1);const before=JSON.stringify(pool.report());let rejected=0;
  for(const n of [NaN,Infinity,-Infinity])for(let lane=0;lane<20;lane++){
   const invalid=values.slice();invalid[lane]=n;let threw=false;try{pool.prepare('same',ids,invalid,allowance);}catch(e){check(e.message==='INSTANCE_RECORD_INVALID','wrong rejection');threw=true;}
   check(threw,'Nonfinite accepted');rejected++;
  }
  check(JSON.stringify(pool.report())===before,'Rejected input changed pool');
  const custom=values.slice();let calls=0;custom.some=function(callback){calls++;return Float32Array.prototype.some.call(this,callback)};
  pool.prepare('same',ids,custom,allowance);check(calls===1,'Own some dispatch lost');
  class Sub extends Float32Array{some(callback){calls++;return super.some(callback)}}
  pool.prepare('same',ids,new Sub(values),allowance);check(calls===2,'Subclass dispatch lost');
  const signed=values.slice();signed[0]=-0;pool.prepare('same',ids,signed,allowance);const uploaded=pool.report().uploadedBytes;pool.prepare('same',ids,values,allowance);
  check(pool.report().uploadedBytes-uploaded===80,'Signed-zero change lost');
  reports.push({rejected,customDispatch:calls,report:pool.report()});
 }
 check(JSON.stringify(reports[0])===JSON.stringify(reports[1]),'Original/candidate mismatch');return reports;
};
window.timing=()=>{window.prepare(0,60);window.prepare(1,60);const rows=[];for(let round=0;round<9;round++){const times=[];for(const index of round%2?[1,0]:[0,1]){const start=performance.now();window.prepare(index,120);times[index]=performance.now()-start;}rows.push({round,originalMs:times[0],candidateMs:times[1]});}return rows;};
window.done=()=>{const reports=pools.map(p=>{p.dispose();return p.report()});check(reports.every(r=>r.residentBuffers===0&&r.residentGpuBytes===0),'Pool leaked');check(gl.getError()===gl.NO_ERROR,'GL error');return reports;};`);
const bundle=join(out,'renderer.js');await build({entryPoints:[renderer],outfile:bundle,bundle:true,platform:'browser',logLevel:'silent'});files.push(bundle);
const html=save('index.html','<canvas width="16" height="16"></canvas><script src="renderer.js"></script>');
const result=join(out,'result.json');files.push(result);
const main=save('main.cjs',`const{app,BrowserWindow}=require('electron'),fs=require('node:fs');
app.setPath('userData',${JSON.stringify(join(out,'user-data'))});
app.whenReady().then(async()=>{let w;try{
 w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});
 const check=await w.webContents.executeJavaScript('window.check()'),timing=await w.webContents.executeJavaScript('window.timing()');
 w.webContents.debugger.attach('1.3');const sampling={samplingInterval:16384,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true},allocations=[];
 for(const index of [0,1]){await w.webContents.debugger.sendCommand('HeapProfiler.startSampling',sampling);await w.webContents.executeJavaScript('window.prepare('+index+',600)');const profile=(await w.webContents.debugger.sendCommand('HeapProfiler.stopSampling')).profile;allocations.push(profile);}
 w.webContents.debugger.detach();const disposal=await w.webContents.executeJavaScript('window.done()');
 fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'PASS',versions:process.versions,sampling,check,timing,allocations,disposal}));w.close();app.exit(0);
}catch(error){fs.writeFileSync(${JSON.stringify(result)},JSON.stringify({status:'FAIL',error:String(error.stack)}));if(w)w.close();app.exit(1);}});`);
await runEngineGate('N08','engine-product-development/1','instance-finite-loop','LOCAL_ALLOCATION_AND_CORRECTNESS_NOT_ORDINARY_INPUT',[
 {id:'same-real-gpu-complete-pool-admission-timing-and-collected-allocation',run(){
  const proc=spawnSync(electron,[main],{windowsHide:true,encoding:'utf8',timeout:90000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:proc.status,error:proc.error?.message,stdout:proc.stdout,stderr:proc.stderr}));
  assert(!proc.error);const data=JSON.parse(readFileSync(result,'utf8'));assert.equal(proc.status,0,data.error);assert.equal(data.status,'PASS');assert.equal(data.check[0].rejected,60);assert.equal(data.check[1].rejected,60);
  const bytes=data.allocations.map(p=>{assert(p.samples.length>0);let total=0;const walk=n=>{assert(Number.isFinite(n.selfSize)&&n.selfSize>=0);total+=n.selfSize;for(const c of n.children)walk(c);};walk(p.head);return total;});
  const median=rows=>[...rows].sort((a,b)=>a-b)[Math.floor(rows.length/2)];
  const times=[median(data.timing.map(r=>r.originalMs)),median(data.timing.map(r=>r.candidateMs))];
  const analysis={originalAllocationBytes:bytes[0],candidateAllocationBytes:bytes[1],allocationReduction:1-bytes[1]/bytes[0],originalMedianMs:times[0],candidateMedianMs:times[1],timeReduction:1-times[1]/times[0],productionChanged:false};
  analysis.candidateDecision=analysis.allocationReduction>=.30&&analysis.timeReduction>=.10?'ELIGIBLE_FOR_ORDINARY_TRIAL':'REJECT_LOCAL_BENEFIT_NOT_ESTABLISHED';
  save('analysis.json',JSON.stringify(analysis,null,2));return analysis;
 }}],[import.meta.filename,contract,spec.source,spec.snapshot],()=>files);
