import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {inflateRawSync,deflateRawSync} from 'node:zlib';
import {build} from 'esbuild';
import {poseInflatePlugin} from './pose-inflate-candidate.mjs';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const preparedPath=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-Tjn6YB/prepared.json');
const p=JSON.parse(readFileSync(preparedPath,'utf8')),root=p.project,executable=p.runtime.path;
assert.equal(hashFile(executable),p.runtime.sha256);
for(const[f,h]of Object.entries(p.projectHashes))assert.equal(hashFile(f),h,f);
const player=join(p.app,'target/debug/ai-game-player.exe'),font=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const options={render:true,seed:1801,componentObservation:'presentation-audio2-components/1',collectCommitLedger:true,
 compilerBackend:{imageInspectorExecutable:player,uiFontPath:font}};
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pose-inflate-lifecycle-')),files=[],inputs=new Set();
const entry=join(out,'entry.ts');
writeFileSync(entry,[
 ['NativeProjectSession','studio/runtime-host/native-project-session.ts'],
 ['sessionProjectionFactories','studio/presentation/session-projection-factories.ts'],
 ['NativeRuntimeClient','studio/runtime-host/adapters/native-runtime-client.ts'],
 ['decodeCommittedPoseLayoutTransport','studio/runtime-host/adapters/native-pose-layout-transport.ts'],
 ['packNativeControllerRender','studio/presentation/native-controller-wire.ts'],
].map(([s,f])=>`export {${s}} from ${JSON.stringify(resolve(f).replaceAll('\\','/'))};`).join('\n'));
files.push(entry);
const modules=[];
for(const candidate of [false,true]){
 const output=join(out,candidate?'candidate.mjs':'baseline.mjs');
 const b=await build({entryPoints:[entry],outfile:output,bundle:true,platform:'node',format:'esm',packages:'external',metafile:true,logLevel:'silent',
  banner:{js:"import {createRequire as n08LifeRequire} from 'node:module';const require=n08LifeRequire(import.meta.url);"},
  plugins:candidate?[poseInflatePlugin]:[]});
 Object.keys(b.metafile.inputs).forEach(x=>inputs.add(x));files.push(output);modules.push(await import(pathToFileURL(output).href));
}
const outcomes=[];
await runEngineGate('N08','engine-product-development/1','pose-inflate-lifecycle','ORIGINAL_ERROR_PRIORITY_CLOSE_AND_QUEUE_ORDER_NOT_PERFORMANCE',[
 {id:'projection-error-wins-over-prepared-inflate-error-and-poisons-both-sessions',async run(){
  for(const [index,m]of modules.entries()){
   const client=new m.NativeRuntimeClient({projectRoot:root,executable}),request=client.request.bind(client);
   let nativeCalls=0,active=false;
   client.request=async command=>{const value=await request(command);if(command.op==='advance_controller'){nativeCalls++;value.pose.valuesBase64='????';}return value;};
   const factories={...m.sessionProjectionFactories,controllerRender(...args){
    const render=m.sessionProjectionFactories.controllerRender(...args),update=render.update.bind(render);
    render.update=(...values)=>{if(active)throw Object.assign(Error('Injected projection failure'),{code:'N08_PROJECTION_FIRST'});return update(...values);};return render;
   }};
   let session;
   try{
    session=await m.NativeProjectSession.open(root,executable,{...options,client},factories);active=true;
    await assert.rejects(session.advanceForHost([[]]),e=>e.code==='N08_PROJECTION_FIRST');
    await assert.rejects(session.advanceForHost([[]]));assert.equal(nativeCalls,1);
    assert.equal(session.commitLedger.commits.length,1);
   }finally{if(session)await session.close();else await client.dispose();}
   assert(Object.values(session.transportResidency).every(v=>v===0));
   outcomes.push({candidate:!!index,mode:'projection-first',nativeCalls,retired:true});
  }
  return{baselineAndCandidateErrorEqual:true,failedSessionBlocksNext:true,retiredSessions:2};
 }},
 {id:'close-during-projection-joins-pending-preparation-and-rejects-queued-tick',async run(){
  for(const [index,m]of modules.entries()){
   const client=new m.NativeRuntimeClient({projectRoot:root,executable}),request=client.request.bind(client);
   let nativeCalls=0,session,closing,active=false;
   client.request=async command=>{if(command.op==='advance_controller')nativeCalls++;return request(command);};
   const factories={...m.sessionProjectionFactories,controllerRender(...args){
    const render=m.sessionProjectionFactories.controllerRender(...args),update=render.update.bind(render);
    render.update=(...values)=>{const result=update(...values);if(active&&!closing)closing=session.close();return result;};return render;
   }};
   try{
    session=await m.NativeProjectSession.open(root,executable,{...options,client},factories);active=true;
    const results=await Promise.allSettled([session.advanceForHost([[]]),session.advanceForHost([[]])]);
    assert(results.every(r=>r.status==='rejected'));assert(closing);await Promise.resolve(closing);
    assert.equal(nativeCalls,1);
    assert.equal(session.commitLedger.commits.length,1);
    assert.equal(session.renderSnapshot(1,1),undefined);
   }finally{if(session)await session.close();else await client.dispose();}
   assert(Object.values(session.transportResidency).every(v=>v===0));
   outcomes.push({candidate:!!index,mode:'close-during-preparation',nativeCalls,retired:true});
  }
  return{sessions:2,queuedNextRejected:true,noStalePublication:true,closeDrained:true};
 }},
 {id:'negative-zero-byte-preservation-through-prepared-inflate',async run(){
  const m=modules[0],client=new m.NativeRuntimeClient({projectRoot:root,executable}),request=client.request.bind(client);let sample,session;
  client.request=async command=>{const result=await request(command);if(command.op==='advance_controller')sample=structuredClone(result);return result;};
  try{
   session=await m.NativeProjectSession.open(root,executable,{...options,client},m.sessionProjectionFactories);
   await session.advanceForHost([[]]);
   const catalog=session.renderSnapshot(1,1).payload.controller.catalog;
   const values=inflateRawSync(Buffer.from(sample.pose.valuesBase64,'base64'));values.writeDoubleLE(-0,12*8);
   sample.pose.valuesBase64=deflateRawSync(values,{level:1}).toString('base64');
   const helper=await import(pathToFileURL(resolve('artifacts/engine-product/N08/pose-inflate-check-Qk8e4L/helper.mjs')).href);
   const token=await helper.prepareCommittedPoseInflation(sample.pose);
   const identity={session:sample.advance.session,revision:sample.advance.revision,tick:sample.advance.next_tick};
   const packet=helper.decodeCommittedPoseLayoutTransport(sample.pose,catalog,sample.actors,identity,token);
   const wire=helper.packNativeControllerRender(packet);
   assert(Object.is(new DataView(wire.values).getFloat64(12*8,true),-0));
   const original=m.decodeCommittedPoseLayoutTransport(sample.pose,catalog,sample.actors,identity);
   assert.deepEqual(new Uint8Array(wire.values),new Uint8Array(m.packNativeControllerRender(original).values));
  }finally{if(session)await session.close();else await client.dispose();}
  assert(Object.values(session.transportResidency).every(v=>v===0));
  return{allBitsEqual:true,explicitNegativeZero:true,retiredSessions:1};
 }},
],[...inputs,executable,player,font,preparedPath,...Object.keys(p.projectHashes),import.meta.filename,
 'artifacts/engine-product/N08/pose-inflate-check-Qk8e4L/helper.mjs',
 'scripts/engine-product/pose-inflate-candidate.mjs','scripts/engine-product/pose-inflate-preparation.ts.inc',
 'docs/development/contracts/N08-POSE-INFLATE-OVERLAP.json'],()=>{
 const path=join(out,'outcomes.json');writeFileSync(path,JSON.stringify(outcomes,null,2));return [...files,path];
});
