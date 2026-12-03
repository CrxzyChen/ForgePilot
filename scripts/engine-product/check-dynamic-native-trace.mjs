import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {NativeProjectSession} from '../../studio/runtime-host/native-project-session.ts';
import {sessionProjectionFactories} from '../../studio/presentation/session-projection-factories.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';

const read=p=>JSON.parse(readFileSync(p,'utf8'));
const receiptPath=resolve(process.argv[2]),receipt=read(receiptPath),executable=resolve('target/release/game-runtime.exe');
assert.equal(receipt.status,'PASS');assert.equal(hashFile(executable),receipt.binaries[executable]);
const beforePath=resolve('artifacts/engine-product/N08/dynamic-native-trace-before-pq5xj1ui/result.json'),before=read(beforePath);
const frozen=before.sources.find(r=>r.source===executable);assert(frozen);assert.equal(hashFile(frozen.snapshot),frozen.sha256);
const preparedPath=resolve('artifacts/engine-product/N08/input-composed-marker-prepared-SZVxyL/prepared.json'),p=read(preparedPath);
for(const [path,h]of Object.entries(p.projectHashes))assert.equal(hashFile(path),h);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/dynamic-native-trace-check-')),files=[];
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
function normalize(value){const copy=structuredClone(value);function visit(v){if(!v||typeof v!=='object')return;for(const k of Object.keys(v)){if(k==='session'||k==='sessionId')v[k]='session:comparison';else if(k==='timing')delete v[k];else visit(v[k]);}}visit(copy);return copy;}
await runEngineGate('N08','engine-product-development/1','dynamic-native-trace','BOUNDED_NATIVE_DYNAMIC_TRACE_PARITY_NOT_QUALIFICATION',[
 {id:'180ticks-old-plain-current-plain-current-traced-full-state-presentation-and64record-cap',async run(){
  const sessions=[],children=[],clients=[],stderr=['','',''];let outputs;
  try{
   for(const [i,binary,args]of [[0,frozen.snapshot,[]],[1,executable,[]],[2,executable,['--trace-compound-cost','--trace-compound-after-tick=100']]]){
    const child=spawn(binary,args,{cwd:p.project,windowsHide:true,stdio:['pipe','pipe','pipe']});children.push(child);
    child.stderr.on('data',chunk=>{stderr[i]+=chunk.toString('utf8');assert(Buffer.byteLength(stderr[i])<=65536);});
    const client=new NativeRuntimeClient({projectRoot:p.project,executable:binary,transport:child});clients.push(client);
    sessions.push(await NativeProjectSession.open(p.project,binary,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1',collectCommitLedger:true,client},sessionProjectionFactories));
   }
   for(let tick=0;tick<=180;tick++){
    if(tick){outputs=[];for(const i of tick%2?[0,1,2]:[2,1,0])outputs[i]=await sessions[i].advanceForHost([[]]);assert.deepEqual(normalize(outputs[0].summary),normalize(outputs[1].summary));assert.deepEqual(normalize(outputs[1].summary),normalize(outputs[2].summary));}
    const render=sessions.map(s=>normalize(s.renderSnapshot(1,tick)));assert.deepEqual(render[0],render[1]);assert.deepEqual(render[1],render[2]);
    for(const i of [1,2]){assert.deepEqual(normalize(sessions[0].audioSnapshot()),normalize(sessions[i].audioSnapshot()));for(const doc of sessions[0].uiCatalog.documents)assert.deepEqual(normalize(sessions[0].uiStateSnapshot(doc.id)),normalize(sessions[i].uiStateSnapshot(doc.id)));}
   }
  }finally{for(const s of sessions)await s.close();for(const c of clients)await c.closed;}
  assert.equal(sessions.length,3);assert(sessions.every(s=>Object.values(s.transportResidency).every(v=>v===0)));
  assert.equal(stderr[0],'');assert.equal(stderr[1],'');const records=stderr[2].trim().split('\n').map(JSON.parse);
  assert.equal(records.length,128);assert(records.every(r=>r.version==='native-compound-cost-trace/1'));
  for(const phase of ['compound','frame']){const rows=records.filter(r=>r.phase===phase);assert.equal(rows.length,64);assert.deepEqual(rows.map(r=>r.tick),Array.from({length:64},(_,i)=>101+i));}
  for(const row of records.filter(r=>r.phase==='compound')){const frame=records.find(r=>r.phase==='frame'&&r.sequence===row.sequence);assert.equal(frame.tick,row.tick);assert.equal(row.presentation_failed,false);assert.equal(row.gameplay_failed,false);assert.equal(row.committed_ticks,1);}
  const path=join(out,'trace.json');writeFileSync(path,JSON.stringify(records,null,2));files.push(path);
  return{path,ticks:180,frames:181,actors:32,allStateRenderAudioUiEqual:true,traceTicks:[101,164],records:128,retired:true};
 }},
 {id:'bounded-canonical-diagnostic-cli-invalid-inputs-refused-before-serving',run(){
  const bad=[['--trace-compound-after-tick=100'],['--trace-compound-cost','--trace-compound-after-tick='],['--trace-compound-cost','--trace-compound-after-tick=-1'],['--trace-compound-cost','--trace-compound-after-tick=01'],['--trace-compound-cost','--trace-compound-after-tick=+1'],['--trace-compound-cost','--trace-compound-after-tick=1.5'],['--trace-compound-cost','--trace-compound-after-tick=1000001'],['--trace-compound-cost','--trace-compound-after-tick=18446744073709551616'],['--trace-compound-cost','--trace-compound-after-tick=1','--trace-compound-after-tick=2']];
  const rows=[];
  for(const args of bad){const child=spawnSync(executable,args,{input:'',encoding:'utf8',windowsHide:true,timeout:15000});assert(!child.error);assert.notEqual(child.status,0);assert.equal(child.stdout,'');assert.match(child.stderr,/COMPOUND_TRACE_ARGUMENTS/u);rows.push({args,exit:child.status,stderr:child.stderr});}
  for(const n of [0,1000000]){const child=spawnSync(executable,['--trace-compound-cost',`--trace-compound-after-tick=${n}`],{input:'',encoding:'utf8',windowsHide:true,timeout:15000});assert(!child.error);assert.equal(child.status,0);assert.equal(child.stdout,'');assert.equal(child.stderr,'');}
  const path=join(out,'cli.json');writeFileSync(path,JSON.stringify(rows,null,2));files.push(path);return{negativeControls:bad.length,validBoundaries:[0,1000000],noStdoutOnRejection:true};
 }},
],[...Object.keys(deps.metafile.inputs),receiptPath,beforePath,executable,frozen.snapshot,preparedPath,...Object.keys(p.projectHashes),'crates/engine-runtime/src/bin/game-runtime.rs','docs/development/contracts/N08-DYNAMIC-NATIVE-TRACE.json'],()=>files);
