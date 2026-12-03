import {ownNativeControllerRender} from '../../studio/resource-validation/native-controller-render.ts';
import {createViewportFrameSource} from '../../studio/electron/renderer/viewport-frame-source.ts';
import {createViewportContentSource} from '../../studio/electron/renderer/viewport-content-source.ts';
import assert from 'node:assert/strict';
import {MessageChannel} from 'node:worker_threads';
import {isDeepStrictEqual} from 'node:util';
import {readFileSync,writeFileSync,mkdtempSync,cpSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {RuntimePublicationEncoder,applyRuntimePublication,createRuntimeRenderPayloadOwner} from '../../studio/workspace/native-runtime-publication.ts';
import {packRuntimeControllerPublication} from '../../studio/workspace/native-runtime-controller-transport.ts';
import {ControllerPortLayoutEncoder,ControllerPortLayoutDecoder} from '../../studio/electron/runtime-controller-port-layout.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const preparedPath=resolve('artifacts/engine-product/N08/input-capture-page-prepared-3c49Ge/prepared.json'),p=JSON.parse(readFileSync(preparedPath,'utf8'));
for(const[path,h]of Object.entries(p.projectHashes))assert.equal(hashFile(path),h,path);
const executable=resolve('target/release/game-runtime.exe'),receipt=resolve('artifacts/engine-product/N08/studio-commit-clock-build-l5QO0r/result.json');assert.equal(hashFile(executable),JSON.parse(readFileSync(receipt,'utf8')).binaries[executable]);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/viewport-content-unit-')),files=[],project=join(out,'project');cpSync(p.project,project,{recursive:true});
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','viewport-content-unit','ACTUAL_PRIVATE_PORT_CONTENT_VERSION_AND_LIFETIME',[
 {id:'600warmup120ticks-current-frames-stable-dependencies-resource-and-lifetime-invalidation',async run(){
  const session=await NativeProjectSession.open(project,executable,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1'});
  const encoder=new RuntimePublicationEncoder('immutable-transport'),layouts=new ControllerPortLayoutEncoder(),decoder=new ControllerPortLayoutDecoder(),own=createRuntimeRenderPayloadOwner('message-port-transfer/1');
  const {port1,port2}=new MessageChannel();const transmit=v=>new Promise(resolve=>{port2.once('message',resolve);port1.postMessage(v);});
  let previous,frames,content,firstContent;let frameNotifications=0;const fields={},rows=[],samples=[];
  try{for(let tick=0;tick<=720;tick++){
   if(tick){const {summary}=await session.advanceForHost([[]]);assert.equal(summary.failure,null);assert.equal(summary.committedTicks,1);}if(tick<600)continue;
   const snapshot=session.renderSnapshot(1,tick+1),runtime={status:'running',sessionId:snapshot.sessionId,executionRevision:snapshot.payload.controller.observation.revision,generation:1,sequence:tick+1,tick,seed:1801,durationMs:null,stateHash:null,renderSnapshot:snapshot,nativeAudioSnapshot:session.audioSnapshot()};
   const delivery=packRuntimeControllerPublication(encoder.encode(runtime)),wire=layouts.encode(delivery,tick+1),received=await transmit(wire),expanded=decoder.expand(received,tick+1),next=applyRuntimePublication(previous,expanded,'message-port-transfer/1');next.renderSnapshot={...next.renderSnapshot,payload:own(next.renderSnapshot.payload)};decoder.commit(received,tick+1,next);
   assert.deepEqual(structuredClone(next),structuredClone(runtime));
   if(!frames){frames=createViewportFrameSource(next.renderSnapshot);content=createViewportContentSource(frames,true,project);firstContent=content.getSnapshot();assert(firstContent.selection);frames.subscribeFrames(()=>frameNotifications++);}
   else {frames.publish(next.renderSnapshot);assert.equal(content.getSnapshot(),firstContent);assert.equal(frames.getFrame(),next.renderSnapshot);}

   if(previous){
    const a=previous.renderSnapshot.payload,b=next.renderSnapshot.payload;assert.equal(a.drawables.length,b.drawables.length);let changed=0,valueChanged=0;
    for(let i=0;i<b.drawables.length;i++){
     const old=a.drawables[i],entry=b.drawables[i];assert.equal(old.id,entry.id);if(old===entry)continue;changed++;const changes=[];
     for(const key of new Set([...Object.keys(old),...Object.keys(entry)])){
      assert(Object.getOwnPropertyDescriptor(old,key)?.get===undefined&&Object.getOwnPropertyDescriptor(entry,key)?.get===undefined);
      if(Object.is(old[key],entry[key])&&Object.hasOwn(old,key)===Object.hasOwn(entry,key))continue;
      const row=fields[key]??={referenceChanges:0,valueChanges:0,added:0,removed:0};row.referenceChanges++;if(!Object.hasOwn(old,key))row.added++;if(!Object.hasOwn(entry,key))row.removed++;
      if(!isDeepStrictEqual(old[key],entry[key])||Object.hasOwn(old,key)!==Object.hasOwn(entry,key)){row.valueChanges++;changes.push(key);}
     }
     if(changes.length){valueChanged++;if(samples.length<16)samples.push({tick,id:entry.id,primitive:entry.primitive,keys:changes});}
    }
    assert(Object.keys(fields).length<=128);rows.push({tick,drawables:b.drawables.length,changed,valueChanged,catalog:a.controller.catalog===b.controller.catalog,cameras:a.cameras===b.cameras,lights:a.lights===b.lights,resources:a.resources===b.resources});
   }previous=next;
  }}finally{port1.close();port2.close();await session.close();}

  assert.equal(frameNotifications,120);
  const baseline=previous.renderSnapshot, checks=[];
  function changed(name,patch){frames.publish(baseline);const before=content.getSnapshot();frames.publish({...baseline,...patch});assert.notEqual(content.getSnapshot(),before,name);checks.push(name);}
  for(const patch of [{sessionId:'session:other'},{generation:2},{protocolVersion:'other'},{kind:'other'},{correlationId:'other'}])changed(Object.keys(patch)[0],patch);
  for(const key of ['cameras','lights','resources'])changed(key,{payload:own({...baseline.payload,[key]:[...baseline.payload[key]]})});
  changed('catalog',{payload:own({...baseline.payload,controller:ownNativeControllerRender(structuredClone(baseline.payload.controller))})});
  changed('scene',{payload:own({...baseline.payload,activeSceneId:'scene:other'})});
  changed('unknown',{payload:own({...baseline.payload,extra:'new'})});
  const mesh=baseline.payload.drawables.findLast(d=>d.visible&&d.asset?.projectPath.endsWith('.glb'));assert(mesh);
  function drawable(name,patch){changed(name,{payload:own({...baseline.payload,drawables:baseline.payload.drawables.map(d=>d===mesh?{...d,...patch}:d)})});}
  drawable('model-hash',{asset:{...mesh.asset,sourceHash:'f'.repeat(64),derivedHash:undefined}});
  drawable('animation-binding',{animation:{...mesh.animation,speed:2}});
  drawable('texture',{texture:{...mesh.asset,id:'texture:probe',projectPath:'assets/probe.png'}});
  changed('2d-classification',{payload:own({...baseline.payload,drawables:baseline.payload.drawables.map(d=>d.space==='2d'?{...d,space:'ui'}:d)})});
  changed('all-hidden',{payload:own({...baseline.payload,drawables:baseline.payload.drawables.map(d=>({...d,visible:false}))})});
  for(const kind of ['mutable','shallow','accessor']){
   const raw={...baseline,payload:{...baseline.payload}};let reads=0;
   if(kind==='accessor')Object.defineProperty(raw.payload,'controller',{get(){reads++;return baseline.payload.controller;},enumerable:true});
   if(kind!=='mutable')Object.freeze(raw.payload);
   frames.publish(raw);const a=content.getSnapshot();assert.equal(a.selection,undefined);
   frames.publish(raw);assert.notEqual(content.getSnapshot(),a);assert.equal(reads,0);checks.push(kind);
  }
  frames.publish(baseline);assert.equal(createViewportContentSource(frames,false,project).getSnapshot().selection.modelTargets,'[]');
  assert.notEqual(createViewportContentSource(frames,true,'other-project').getSnapshot(),content.getSnapshot());
  assert.equal(frames.getFrame(),baseline);
  const invalid={...baseline,payload:own({...baseline.payload,drawables:baseline.payload.drawables.map(d=>d===mesh?{...d,texture:{...mesh.asset,id:'texture:invalid',projectPath:'assets/invalid.png',invalidNumber:1n}}:d)})};
  frames.publish(invalid);assert.throws(()=>content.getSnapshot(),TypeError);assert.throws(()=>content.getSnapshot(),TypeError);
  frames.publish(baseline);assert(content.getSnapshot().selection);checks.push('failed-selection-rethrows-and-recovers');
  const canvas={...baseline,payload:own({...baseline.payload,drawables:baseline.payload.drawables.map(d=>({...d,space:'2d'}))})};
  frames.publish(canvas);const canvasContent=content.getSnapshot();assert.equal(canvasContent.selection,undefined);
  frames.publish({...canvas,payload:own({...canvas.payload,drawables:[...canvas.payload.drawables]})});assert.notEqual(content.getSnapshot(),canvasContent);checks.push('private-2d-keeps-content-invalidations');

  assert.equal(rows.length,120);assert(Object.values(session.transportResidency).every(v=>v===0));
  assert(!isDeepStrictEqual({n:-0},{n:0}));assert(!isDeepStrictEqual({x:undefined},{}));assert(!isDeepStrictEqual([,1],[undefined,1]));
  const result={stableContentVersions:1,frameNotifications,checks,warmup:600,rows,fields,samples,comparison:'node:isDeepStrictEqual; signedzero/undefined-membership/sparseholes controls',fullStatesEqual:121,portsClosed:true,transportResidency:session.transportResidency};const file=join(out,'census.json');writeFileSync(file,JSON.stringify(result,null,2));files.push(file);return{file,stableContentVersions:1,frameNotifications,checks,fields,samples,rows:rows.length,changedEntries:rows.reduce((n,r)=>n+r.changed,0),valueChangedEntries:rows.reduce((n,r)=>n+r.valueChanged,0),comparison:result.comparison,fullStatesEqual:121,portsClosed:true,transportResidency:session.transportResidency};
 }},
],[...Object.keys(deps.metafile.inputs),preparedPath,receipt,executable,...Object.keys(p.projectHashes),'docs/development/contracts/N08-VIEWPORT-CONTENT-DEPENDENCIES.json'],()=>files);
