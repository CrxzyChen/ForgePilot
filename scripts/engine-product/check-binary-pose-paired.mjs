import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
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
const candidate=Object.keys(built.binaries).find(p=>p.endsWith('game-runtime.exe'));assert(candidate);
const preparedPath=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-IvcSmY/prepared.json');
const prepared=JSON.parse(readFileSync(preparedPath,'utf8'));
for(const[p,h]of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h,p);
assert.equal(hashFile(prepared.runtime.path),prepared.runtime.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/binary-pose-check-')),root=join(out,'fixture');
cpSync(prepared.project,root,{recursive:true});
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const contract=JSON.parse(readFileSync('docs/development/contracts/N08-BINARY-POSE-FRAME.json','utf8'));
const frozen=JSON.parse(readFileSync(join(contract.baseline,'baseline-host.json'),'utf8'));
assert.equal(hashFile(frozen.bundle),frozen.sha256);const baseline=await import(pathToFileURL(frozen.bundle).href);
assert.equal(hashFile(contract.baselineRuntime),contract.baselineRuntimeSha256);assert.equal(hashFile(prepared.runtime.path),contract.baselineRuntimeSha256);
const files=[];
function normalize(value){
 const copy=structuredClone(value);
 function visit(v){if(!v||typeof v!=='object'||v instanceof ArrayBuffer||ArrayBuffer.isView(v))return;
  for(const k of Object.keys(v)){if(['session','sessionId'].includes(k))v[k]='session:comparison';else visit(v[k]);}}
 visit(copy);return copy;
}
await runEngineGate('N08','engine-product-development/1','binary-pose-borrow','FULL_STATE_EQUIVALENCE_AND_PAIRED_RECEIPT_NOT_FULL_QUALIFICATION',[
 {id:'1200ticks-full-state-ui-audio-physics-and-receipt',async run(){
  const sessions=[],diagnostics=[],rows=[],store=new PlayerSaveStore(join(out,'saves'),'fixture:binary-pose');
  try{
   for(const [i,path] of [prepared.runtime.path,candidate].entries()){
    const child=spawn(path,[],{cwd:root,windowsHide:true,stdio:['pipe','pipe','pipe']});
    const d={bytes:0};diagnostics.push(d);child.stderr.on('data',chunk=>{d.bytes+=chunk.byteLength;});
    const Client=i===0?baseline.NativeRuntimeClient:NativeRuntimeClient;const Session=i===0?baseline.NativeProjectSession:NativeProjectSession;
    const client=new Client({executable:path,projectRoot:root,transport:child});
    try{sessions.push(await Session.open(root,path,{client,render:true,seed:1801,componentObservation:'presentation-audio2-components/1',collectCommitLedger:true,
     compilerBackend:{imageInspectorExecutable:join(prepared.app,'target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}}));}
    catch(error){await client.dispose();throw error;}
   }
   for(let tick=1;tick<=1200;tick++){
    const replies=[],ms=[];
    for(const i of tick%2?[0,1]:[1,0]){
     const before=sessions[i].transportWork;const started=performance.now();replies[i]=await sessions[i].advanceForHost([[]]);ms[i]=performance.now()-started;assert.equal(sessions[i].transportWork.dispatchedRequests-before.dispatchedRequests,1);
    }
    const values=replies.map(({summary:{timing:_timing,...v}})=>normalize(v));
    assert.deepEqual(values[0],values[1]);
    assert.deepEqual(normalize(sessions[0].renderSnapshot(1,tick)),normalize(sessions[1].renderSnapshot(1,tick)));
    assert.deepEqual(normalize(sessions[0].audioSnapshot()),normalize(sessions[1].audioSnapshot()));
    for(const doc of sessions[0].uiCatalog?.documents??[])assert.deepEqual(normalize(sessions[0].uiStateSnapshot(doc.id)),normalize(sessions[1].uiStateSnapshot(doc.id)));
    rows.push({tick,ms});
   }
   for(let i=0;i<2;i++)await sessions[i].savePersistent(store,String(i));
   assert.equal(store.read('0').dataVersion,3);assert.deepEqual(store.read('0'),store.read('1'));
  }finally{for(const s of sessions)await s.close();}
  assert(sessions.every(s=>Object.values(s.transportResidency).every(v=>v===0)));
  assert.deepEqual(diagnostics.map(d=>d.bytes),[0,0]);
  const measured=rows.slice(600),mean=i=>measured.reduce((s,r)=>s+r.ms[i],0)/measured.length;
  const summary={ticks:1200,actors:32,objects:1198,completeStateAndPoseEqual:true,fullPhysicsSaveEqual:true,
   samples:600,meanReceiptMs:[mean(0),mean(1)],regressionFraction:mean(1)/mean(0)-1,limit:.05,retired:2};
  const file=join(out,'result.json');writeFileSync(file,JSON.stringify({summary,rows},null,2));files.push(file,...[0,1].map(i=>join(out,'saves',i+'.json')));
  assert(summary.regressionFraction<=.05,'PAIRED_NATIVE_RECEIPT_REGRESSION');return summary;
 }}
],[...Object.keys(deps.metafile.inputs),buildPath,...Object.keys(built.binaries),preparedPath,...Object.keys(prepared.projectHashes),
 'docs/development/contracts/N08-BINARY-POSE-FRAME.json',frozen.bundle,join(contract.baseline,'baseline-host.json')],()=>files);
