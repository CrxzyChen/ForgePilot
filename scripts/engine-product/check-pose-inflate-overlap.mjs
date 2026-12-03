import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,cpSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {deflateRawSync,inflateRawSync} from 'node:zlib';
import {build} from 'esbuild';
import {poseInflatePlugin,poseInflateFiles,poseInflateTransform} from './pose-inflate-candidate.mjs';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const preparedPath=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-Tjn6YB/prepared.json');
const prepared=read(preparedPath);
for(const[p,h]of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h,p);
const executable=prepared.runtime.path;
assert.equal(hashFile(executable),prepared.runtime.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pose-inflate-check-'));
const root=join(out,'fixture');cpSync(prepared.project,root,{recursive:true});
const entry=join(out,'entry.ts');
const exports=[
 ['NativeProjectSession','studio/workspace/project-session-service.ts'],
 ['NativeRuntimeClient','studio/runtime-host/adapters/native-runtime-client.ts'],
 ['PlayerSaveStore','studio/runtime-host/player-save-store.ts'],
 ['decodeCommittedPoseLayoutTransport','studio/runtime-host/adapters/native-pose-layout-transport.ts'],
 ['packNativeControllerRender','studio/presentation/native-controller-wire.ts'],
];
const source=exports.map(([symbols,p])=>`export {${symbols}} from ${JSON.stringify(resolve(p).replaceAll('\\','/'))};`).join('\n');
writeFileSync(entry,source);
const modules=[],files=[entry],inputs=new Set();
for(const candidate of [false,true]){
 const script=join(out,candidate?'candidate.mjs':'baseline.mjs');
 const result=await build({entryPoints:[entry],outfile:script,bundle:true,platform:'node',format:'esm',packages:'external',metafile:true,logLevel:'silent',
  banner:{js:"import {createRequire as n08InflateRequire} from 'node:module';const require=n08InflateRequire(import.meta.url);"},
  plugins:candidate?[poseInflatePlugin]:[]});
 Object.keys(result.metafile.inputs).forEach(p=>inputs.add(p));files.push(script);
 modules.push(await import(pathToFileURL(script).href));
}
const helperEntry=join(out,'helper-entry.ts'),helperScript=join(out,'helper.mjs');
writeFileSync(helperEntry,`export {prepareCommittedPoseInflation} from ${JSON.stringify(resolve(poseInflateFiles[0]).replaceAll('\\','/'))};\nexport {decodeCommittedPoseLayoutTransport} from ${JSON.stringify(resolve(poseInflateFiles[1]).replaceAll('\\','/'))};\nexport {packNativeControllerRender} from ${JSON.stringify(resolve('studio/presentation/native-controller-wire.ts').replaceAll('\\','/'))};`);
await build({entryPoints:[helperEntry],outfile:helperScript,bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'silent',plugins:[poseInflatePlugin]});
const helper=await import(pathToFileURL(helperScript).href);
files.push(helperEntry,helperScript);
for(const p of poseInflateFiles){const snapshot=join(out,p.split(/[\\/]/u).at(-1));writeFileSync(snapshot,poseInflateTransform(readFileSync(p,'utf8'),p));files.push(snapshot);}
const normalize=value=>{
 const owned=structuredClone(value);
 function visit(v){if(!v||typeof v!=='object'||v instanceof ArrayBuffer||ArrayBuffer.isView(v))return;
  for(const key of Object.keys(v)){if(['session','sessionId'].includes(key))v[key]='session:comparison';else visit(v[key]);}}
 visit(owned);return owned;
};
const player=join(prepared.app,'target/debug/ai-game-player.exe'),font=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const options={render:true,seed:1801,componentObservation:'presentation-audio2-components/1',collectCommitLedger:true,
 compilerBackend:{imageInspectorExecutable:player,uiFontPath:font}};
let sample,catalog,requests;
const identity=v=>({session:v.observation.session,revision:v.observation.revision,tick:v.observation.tick});
await runEngineGate('N08','engine-product-development/1','pose-inflate-overlap','ISOLATED_OVERLAP_SEMANTICS_AND_PAIRED1200_NOT_ORDINARY_QUALIFICATION',[
 {id:'current-runtime1200-complete-equivalence-and-alternating-warm600',async run(){
  const sessions=[],rows=[];
  try{
   for(const [i,m]of modules.entries()){
    const client=new m.NativeRuntimeClient({projectRoot:root,executable});
    if(i===0){const request=client.request.bind(client);client.request=async command=>{
      const reply=await request(command);if(command.op==='advance_controller'&&!sample){sample=structuredClone(reply.pose);requests=structuredClone(reply.actors);}return reply;};}
    try{sessions.push(await m.NativeProjectSession.open(root,executable,{...options,client}));}
    catch(error){await client.dispose();throw error;}
   }
   catalog=structuredClone(sessions[0].renderSnapshot(1,0).payload.controller.catalog);
   for(let tick=1;tick<=1200;tick++){
    const values=[],durations=[];
    for(const index of tick%2?[0,1]:[1,0]){
     const before=sessions[index].transportWork,begin=performance.now();
     values[index]=await sessions[index].advanceForHost([[]]);durations[index]=performance.now()-begin;
     assert.equal(sessions[index].transportWork.dispatchedRequests-before.dispatchedRequests,1);
    }
    const [{timing:ta,...a},{timing:tb,...b}]=values.map(v=>v.summary);
    assert.deepEqual(normalize(a),normalize(b));
    assert.equal(ta.records.length,1);assert.equal(tb.records.length,1);
    const frames=sessions.map(s=>s.renderSnapshot(1,tick));
    assert.deepEqual(normalize(frames[0]),normalize(frames[1]));
    const wires=frames.map((f,i)=>modules[i].packNativeControllerRender(f.payload.controller));
    assert.deepEqual(new Uint8Array(wires[0].values),new Uint8Array(wires[1].values));
    assert.deepEqual(normalize(sessions[0].audioSnapshot()),normalize(sessions[1].audioSnapshot()));
    for(const doc of sessions[0].uiCatalog?.documents??[])assert.deepEqual(normalize(sessions[0].uiStateSnapshot(doc.id)),normalize(sessions[1].uiStateSnapshot(doc.id)));
    rows.push({tick,first:tick%2?'baseline':'candidate',requestMs:durations,nativeMs:[ta.records[0].elapsed_ms,tb.records[0].elapsed_ms]});
   }
   const store=new modules[0].PlayerSaveStore(join(out,'saves'),'fixture:pose-inflate');
   await sessions[0].savePersistent(store,'baseline');await sessions[1].savePersistent(store,'candidate');
   assert.equal(store.read('baseline').dataVersion,3);assert.deepEqual(store.read('baseline'),store.read('candidate'));
   files.push(join(out,'saves/baseline.json'),join(out,'saves/candidate.json'));
  }finally{for(const s of sessions)await s.close();}
  assert(sessions.every(s=>Object.values(s.transportResidency).every(v=>v===0)));
  const summarize=selected=>{
   const mean=[0,1].map(i=>selected.reduce((n,r)=>n+r.requestMs[i],0)/selected.length);
   return{samples:selected.length,requestMeanMs:mean,reduction:1-mean[1]/mean[0]};
  };
  const measured=rows.filter(r=>r.tick>600);
  const summary={all:summarize(measured),baselineFirst:summarize(measured.filter(r=>r.first==='baseline')),candidateFirst:summarize(measured.filter(r=>r.first==='candidate'))};
  const decision=Object.values(summary).every(s=>s.reduction>0)?'PROCEED_TO_ORDINARY_WINDOWS':'DO_NOT_PROMOTE';
  const path=join(out,'comparison.json');writeFileSync(path,JSON.stringify({decision,summary,rows,productionChanged:false,qualification:'NOT_RUN'},null,2));files.push(path);
  return{ticks:1200,actors:32,fullValuesAndF64Equal:true,saveEqual:true,retiredSessions:2,summary,decision};
 }},
 {id:'prepared-inflate-equivalence-faults-signed-zero-and-private-one-use-ownership',async run(){
  const mutations=[
   v=>v.valuesBase64='????',v=>v.rawBytes--,v=>v.rawBytes=963073,
   v=>v.valuesBase64=Buffer.concat([Buffer.from(v.valuesBase64,'base64'),Buffer.from([0])]).toString('base64'),
   v=>v.valuesBase64=v.valuesBase64.slice(0,-4),
   v=>{const b=inflateRawSync(Buffer.from(v.valuesBase64,'base64'));b.writeDoubleLE(NaN,b.length-8);v.valuesBase64=deflateRawSync(b).toString('base64');},
   v=>v.layouts[0].id='pose-layout:'+'0'.repeat(64),
   v=>v.observation.actors.at(-1).committedTick--,
   v=>v.observation.session='session:foreign',v=>v.layouts=[],
  ];
  const errorOf=fn=>{try{fn();return undefined;}catch(e){return{code:e.code,message:e.message};}};
  for(const mutate of mutations){
   const bad=structuredClone(sample);mutate(bad);
   const expected=errorOf(()=>modules[0].decodeCommittedPoseLayoutTransport(bad,catalog,requests,identity(sample)));
   assert(expected);
   const token=await helper.prepareCommittedPoseInflation(bad);
   assert.deepEqual(errorOf(()=>helper.decodeCommittedPoseLayoutTransport(bad,catalog,requests,identity(sample),token)),expected);
  }
  const token=await helper.prepareCommittedPoseInflation(sample);
  const actual=helper.decodeCommittedPoseLayoutTransport(sample,catalog,requests,identity(sample),token);
  const expected=modules[0].decodeCommittedPoseLayoutTransport(sample,catalog,requests,identity(sample));
  assert.deepEqual(actual,expected);
  assert.deepEqual(new Uint8Array(helper.packNativeControllerRender(actual).values),new Uint8Array(modules[0].packNativeControllerRender(expected).values));
  assert.throws(()=>helper.decodeCommittedPoseLayoutTransport(sample,catalog,requests,identity(sample),token));
  assert.throws(()=>helper.decodeCommittedPoseLayoutTransport(sample,catalog,requests,identity(sample),{}));
  const stale=await helper.prepareCommittedPoseInflation(sample),changed=structuredClone(sample);
  changed.valuesBase64=deflateRawSync(inflateRawSync(Buffer.from(sample.valuesBase64,'base64')),{level:9}).toString('base64');
  assert.notEqual(changed.valuesBase64,sample.valuesBase64);
  assert.throws(()=>helper.decodeCommittedPoseLayoutTransport(changed,catalog,requests,identity(sample),stale));
  return{invalidParity:mutations.length,validFullF64Parity:true,oneUseAndForgedAndStaleRejected:3};
 }},
 {id:'real-corrupt-pose-session-fails-before-next-advance-and-retires',async run(){
  const m=modules[1],mutations=[
   r=>r.pose.valuesBase64='????',
   r=>r.pose.layouts[0].id='pose-layout:'+'0'.repeat(64),
   r=>{const b=inflateRawSync(Buffer.from(r.pose.valuesBase64,'base64'));b.writeDoubleLE(NaN,b.length-8);r.pose.valuesBase64=deflateRawSync(b).toString('base64');},
  ];
  for(const mutate of mutations){
   const client=new m.NativeRuntimeClient({projectRoot:root,executable}),request=client.request.bind(client);let calls=0;
   client.request=async command=>{const result=await request(command);if(command.op==='advance_controller'){calls++;mutate(result);}return result;};
   let session;
   try{session=await m.NativeProjectSession.open(root,executable,{...options,client});}
   catch(error){await client.dispose();throw error;}
   try{
    await assert.rejects(session.advanceForHost([[]]));
    assert.equal(session.commitLedger.commits.length,1);
    await assert.rejects(session.advanceForHost([[]]));assert.equal(calls,1);
   }finally{await session.close();}
   assert(Object.values(session.transportResidency).every(v=>v===0));
  }
  return{invalidSessions:3,noFollowingNativeAdvance:true,allRetired:true};
 }},
], [...inputs,executable,player,font,preparedPath,...Object.keys(prepared.projectHashes),import.meta.filename,
 'scripts/engine-product/pose-inflate-candidate.mjs','scripts/engine-product/pose-inflate-preparation.ts.inc',
 'docs/development/contracts/N08-POSE-INFLATE-OVERLAP.json'],()=>files);
