import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {cpSync,readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {PlayerSaveStore} from '../../studio/runtime-host/player-save-store.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const buildPath=resolve(process.argv[2]),built=JSON.parse(readFileSync(buildPath,'utf8'));
assert.equal(built.status,'PASS');
for(const[p,h]of Object.entries({...built.hashes,...built.binaries}))assert.equal(hashFile(p),h,p);
const executable=Object.keys(built.binaries).find(p=>p.endsWith('game-runtime.exe'));assert(executable);
const preparedPath=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-gRN920/prepared.json');
const prepared=JSON.parse(readFileSync(preparedPath,'utf8'));
for(const[p,h]of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h,p);
assert.equal(hashFile(prepared.runtime.path),prepared.runtime.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-thread-cost-check-')),root=join(out,'fixture');
cpSync(prepared.project,root,{recursive:true});
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const files=[];
function normalize(value){
 const copy=structuredClone(value);
 function visit(v){if(!v||typeof v!=='object'||v instanceof ArrayBuffer||ArrayBuffer.isView(v))return;
  for(const k of Object.keys(v)){if(['session','sessionId'].includes(k))v[k]='session:comparison';else visit(v[k]);}}
 visit(copy);return copy;
}
await runEngineGate('N08','engine-product-development/1','native-thread-cost','ISOLATED_OS_COUNTER_EQUIVALENCE_NOT_PERFORMANCE_QUALIFICATION',[
 {id:'600ticks-three-variants-full-state-ui-audio-physics-and-bounded-trace',async run(){
  const sessions=[],diagnostics=[],rows=[],store=new PlayerSaveStore(join(out,'saves'),'fixture:thread-cost');
  try{
   for(const variant of ['ordinary','probe-quiet','probe-observed']){
    const path=variant==='ordinary'?prepared.runtime.path:executable;
    const child=spawn(path,variant==='probe-observed'?['--trace-thread-cost']:[],{cwd:root,windowsHide:true,stdio:['pipe','pipe','pipe']});
    const d={variant,bytes:0,text:''};diagnostics.push(d);
    child.stderr.on('data',chunk=>{d.bytes+=chunk.byteLength;if(d.bytes<=65536)d.text+=chunk.toString('utf8');});
    const client=new NativeRuntimeClient({executable:path,projectRoot:root,transport:child});
    try{sessions.push(await NativeProjectSession.open(root,path,{client,render:true,seed:1801,componentObservation:'presentation-audio2-components/1',collectCommitLedger:true,
     compilerBackend:{imageInspectorExecutable:join(prepared.app,'target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}}));}
    catch(error){await client.dispose();throw error;}
   }
   for(let tick=1;tick<=600;tick++){
    const replies=[],ms=[];
    for(let offset=0;offset<3;offset++){const i=(tick+offset)%3,started=performance.now();replies[i]=await sessions[i].advanceForHost([[]]);ms[i]=performance.now()-started;}
    const values=replies.map(({summary:{timing:_timing,...v}})=>normalize(v));
    for(const i of [1,2]){
     assert.deepEqual(values[0],values[i]);
     assert.deepEqual(normalize(sessions[0].renderSnapshot(1,tick)),normalize(sessions[i].renderSnapshot(1,tick)));
     assert.deepEqual(normalize(sessions[0].audioSnapshot()),normalize(sessions[i].audioSnapshot()));
     for(const doc of sessions[0].uiCatalog?.documents??[])assert.deepEqual(normalize(sessions[0].uiStateSnapshot(doc.id)),normalize(sessions[i].uiStateSnapshot(doc.id)));
    }
    rows.push({tick,ms});
   }
   for(let i=0;i<3;i++)await sessions[i].savePersistent(store,String(i));
   assert.equal(store.read('0').dataVersion,3);
   assert.deepEqual(store.read('0'),store.read('1'));assert.deepEqual(store.read('0'),store.read('2'));
  }finally{for(const s of sessions)await s.close();}
  assert(sessions.every(s=>Object.values(s.transportResidency).every(v=>v===0)));
  assert.equal(diagnostics[0].bytes,0);assert.equal(diagnostics[1].bytes,0);
  assert(diagnostics[2].bytes>0&&diagnostics[2].bytes<=65536);
  const records=diagnostics[2].text.trim().split('\n').map(s=>JSON.parse(s));assert.equal(records.length,10);
  for(const [i,r]of records.entries()){
   assert.equal(r.version,'native-thread-cost/1');assert.equal(r.block,i);assert.equal(r.row.length,10);
   assert.deepEqual(r.row.slice(0,3),[i*60+1,(i+1)*60,60]);
   assert(r.row.every(v=>Number.isSafeInteger(v)&&v>=0));
   assert(r.row[3]>0&&r.row[5]>0&&r.row[6]>0&&r.row[8]>0&&r.row[9]>0);
   assert(r.row[3]>=r.row[9]);
  }
  const measured=rows.slice(300),mean=i=>measured.reduce((s,r)=>s+r.ms[i],0)/measured.length;
  const summary={ticks:600,variants:3,quietBytes:diagnostics.slice(0,2).map(d=>d.bytes),observedBytes:diagnostics[2].bytes,
   blocks:records.length,meanReceiptMs:[mean(0),mean(1),mean(2)],scope:'Paired diagnostic overhead observation only, not stable60Hz or latency qualification',retired:3};
  const file=join(out,'result.json');writeFileSync(file,JSON.stringify({summary,diagnostics,rows},null,2));files.push(file,...[0,1,2].map(i=>join(out,'saves',i+'.json')));return summary;
 }}
],[...Object.keys(deps.metafile.inputs),buildPath,...Object.keys(built.binaries),preparedPath,...Object.keys(prepared.projectHashes),
 'docs/development/contracts/N08-NATIVE-THREAD-COST.json'],()=>files);
