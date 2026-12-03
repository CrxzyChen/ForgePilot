import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {cpSync,readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {PlayerSaveStore} from '../../studio/runtime-host/player-save-store.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const beforePath=resolve('artifacts/engine-product/N08/owned-constraint-before-_ukds6_k/result.json'),before=read(beforePath);
const currentPath=resolve('artifacts/engine-product/N08/studio-commit-clock-build-qJSmSC/result.json'),current=read(currentPath);
assert.equal(current.status,'PASS');assert.deepEqual(current.changedInputs,[]);
const currentExe=resolve('target/release/game-runtime.exe'),old=before.files.find(r=>resolve(r.source)===currentExe);assert(old);
assert.equal(hashFile(old.snapshot),old.sha256);assert.equal(hashFile(currentExe),current.binaries[currentExe]);assert.notEqual(old.sha256,current.binaries[currentExe]);
const preparedPath=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-1cTKyl/prepared.json'),prepared=read(preparedPath);
for(const[p,h]of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h,p);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/owned-constraint-paired-')),root=join(out,'fixture');cpSync(prepared.project,root,{recursive:true});
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const files=[],runs=[];
function normalize(value){const owned=structuredClone(value);function visit(row){if(!row||typeof row!=='object'||row instanceof ArrayBuffer||ArrayBuffer.isView(row))return;for(const key of Object.keys(row)){if(['session','sessionId'].includes(key))row[key]='session:comparison';else visit(row[key]);}}visit(owned);return owned;}
const stats=values=>{const a=values.slice().sort((a,b)=>a-b);return{count:a.length,p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],min:a[0],max:a.at(-1)};};
await runEngineGate('N08','engine-product-development/1','owned-constraint-paired','FROZEN_OLD_CURRENT_RELEASE_EQUIVALENCE_AND_PAIRED_COST_NOT_QUALIFICATION',[
 {id:'three-fresh-pairs-300ticks-complete-poses-physics-and-bounded-native-cost',async run(){
  for(let run=0;run<3;run++){
   const sessions=[],diagnostics=[],samples=[],receipts=[];const store=new PlayerSaveStore(join(out,'saves-'+run),'fixture:owned-constraint-paired');
   try{
    for(const side of run%2?[1,0]:[0,1]){
     const executable=side?currentExe:old.snapshot,child=spawn(executable,['--trace-compound-cost'],{cwd:root,windowsHide:true,stdio:['pipe','pipe','pipe']});
     const diagnostic={bytes:0,text:''};diagnostics[side]=diagnostic;child.stderr.on('data',chunk=>{diagnostic.bytes+=chunk.byteLength;if(diagnostic.bytes<=65536)diagnostic.text+=chunk.toString('utf8');});
     const client=new NativeRuntimeClient({executable,projectRoot:root,transport:child});
     try{sessions[side]=await NativeProjectSession.open(root,executable,{client,render:true,seed:1801,componentObservation:'presentation-audio2-components/1',collectCommitLedger:true});}catch(error){await client.dispose();throw error;}
    }
    for(let tick=1;tick<=300;tick++){
     const pair={tick,order:(tick+run)%2?[0,1]:[1,0],ms:[],bytes:[]},result=[];
     for(const side of pair.order){const session=sessions[side],before=session.transportWork,start=performance.now();result[side]=await session.advanceForHost([[]]);pair.ms[side]=performance.now()-start;
      pair.bytes[side]=session.transportWork.receivedBytes-before.receivedBytes;assert.equal(session.transportWork.dispatchedRequests-before.dispatchedRequests,1);}
     const{timing:a,...av}=result[0].summary,{timing:b,...bv}=result[1].summary;assert.equal(a.records.length,1);assert.equal(b.records.length,1);
     assert.deepEqual(normalize(av),normalize(bv));assert.deepEqual(normalize(sessions[0].renderSnapshot(1,tick)),normalize(sessions[1].renderSnapshot(1,tick)));
     assert.deepEqual(normalize(sessions[0].audioSnapshot()),normalize(sessions[1].audioSnapshot()));for(const doc of sessions[0].uiCatalog?.documents??[])assert.deepEqual(normalize(sessions[0].uiStateSnapshot(doc.id)),normalize(sessions[1].uiStateSnapshot(doc.id)));
     samples.push(pair);
    }
    for(const side of [0,1])await sessions[side].savePersistent(store,side?'current':'old');assert.equal(store.read('old').dataVersion,3);assert.deepEqual(store.read('old'),store.read('current'));
   }finally{for(const session of sessions)await session?.close();for(const side of [0,1])if(diagnostics[side]){const path=join(out,`run-${run}-${side}-native.jsonl`);writeFileSync(path,diagnostics[side].text);files.push(path);}const path=join(out,`run-${run}-samples.json`);writeFileSync(path,JSON.stringify(samples));files.push(path);}
   assert.equal(sessions.length,2);assert(sessions.every(s=>Object.values(s.transportResidency).every(v=>v===0)));assert.equal(samples.length,300);
   for(const side of [0,1]){
    const d=diagnostics[side];assert(d.bytes>0&&d.bytes<=65536);const rows=d.text.trim().split('\n').map(JSON.parse),handlers=rows.filter(r=>r.phase==='compound'),frames=rows.filter(r=>r.phase==='frame');
    assert.equal(rows.length,128);assert.equal(handlers.length,64);assert.equal(frames.length,64);
    for(let i=0;i<64;i++){
     const h=handlers[i],f=frames[i];for(const r of[h,f]){assert.equal(r.version,'native-compound-cost-trace/1');assert.equal(r.sequence,i);assert.equal(r.tick,i+1);}
     assert.equal(h.committed_ticks,1);assert.equal(h.presentation_failed,false);assert.equal(h.gameplay_failed,false);assert.equal(f.cost.response_ok,true);assert.equal(f.cost.stdout_bytes,samples[i].bytes[side]);
     for(const v of[h.handler_wall_ms,h.advance_pose_wall_ms,h.step_wall_ms,h.encode_wall_ms,f.cost.frame_prepare_wall_ms,f.cost.pipe_flush_wall_ms,f.cost.frame_release_wall_ms])assert(Number.isFinite(v)&&v>=0);
     assert(h.handler_wall_ms>=h.advance_pose_wall_ms+h.encode_wall_ms);assert(h.advance_pose_wall_ms>=h.step_wall_ms);
    }receipts[side]={handlers,frames};
    files.push(join(out,'saves-'+run,side?'current.json':'old.json'));
   }
   const warm=samples.slice(8),native=receipts[0].handlers.slice(8).map((h,i)=>({tick:h.tick,old:h.advance_pose_wall_ms,current:receipts[1].handlers[i+8].advance_pose_wall_ms}));
   const summary={run,ticks:300,actors:32,coldTicks:[1,8],nativeMeasuredTicks:[9,64],oldMs:stats(warm.map(r=>r.ms[0])),currentMs:stats(warm.map(r=>r.ms[1])),pairedMs:stats(warm.map(r=>r.ms[1]-r.ms[0])),nativeOldMs:stats(native.map(r=>r.old)),nativeCurrentMs:stats(native.map(r=>r.current)),nativePairedMs:stats(native.map(r=>r.current-r.old)),normalRetirement:true};
   runs.push({summary,samples,native});console.log(JSON.stringify(summary));
  }
  const path=join(out,'paired-results.json');writeFileSync(path,JSON.stringify({identity:'n08-owned-constraint-paired/1',qualification:'NOT_RUN',runs},null,2));files.push(path);
  return{path,pairs:3,ticksPerPair:300,completeTickComparisons:900,nativeHandlerFramePairs:384,summaries:runs.map(r=>r.summary),completePresentationAudioUiAndPersistentPhysicsEqual:true};
 }}], [...Object.keys(deps.metafile.inputs),beforePath,currentPath,old.snapshot,currentExe,preparedPath,...Object.keys(prepared.projectHashes),resolve('docs/development/contracts/N08-OWNED-CONSTRAINT-PAIRED.json')],()=>files);
