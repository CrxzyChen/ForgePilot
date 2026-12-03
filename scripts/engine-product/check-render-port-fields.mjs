import assert from 'node:assert/strict';
import {MessageChannel} from 'node:worker_threads';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {RuntimePublicationEncoder,applyRuntimePublication,createRuntimeRenderPayloadOwner} from '../../studio/workspace/native-runtime-publication.ts';
import {packRuntimeControllerPublication} from '../../studio/workspace/native-runtime-controller-transport.ts';
import {ControllerPortLayoutEncoder,ControllerPortLayoutDecoder} from '../../studio/electron/runtime-controller-port-layout.ts';
import {RenderPortFieldEncoder,RenderPortFieldDecoder} from './render-port-fields-prototype.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const preparedPath=resolve('artifacts/engine-product/N08/input-composed-marker-prepared-OArjdj/prepared.json'),p=JSON.parse(readFileSync(preparedPath,'utf8'));
for(const[path,h]of Object.entries(p.projectHashes))assert.equal(hashFile(path),h);
const executable=resolve('target/release/game-runtime.exe'),receipt=resolve('artifacts/engine-product/N08/studio-commit-clock-build-qJSmSC/result.json');assert.equal(hashFile(executable),JSON.parse(readFileSync(receipt,'utf8')).binaries[executable]);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/render-port-fields-check-')),files=[];
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
function freeze(v){if(v&&typeof v==='object'&&!Object.isFrozen(v)){for(const c of Object.values(v))freeze(c);Object.freeze(v);}return v;}
const base={status:'paused',sessionId:'session:fields',executionRevision:'revision',generation:1,seed:1,durationMs:null,stateHash:null};
function state(sequence,rows){return{...base,sequence,tick:sequence,renderSnapshot:{version:'runtime-session/1',kind:'render.snapshot',sessionId:base.sessionId,generation:1,sequence,tick:sequence,payload:freeze({activeSceneId:'scene:fields',cameras:[],drawables:rows,lights:[],resources:[]})}};}
const leaf=freeze({asset:'assets/shared.glb',values:[1,2,3]});
function fixture(){
 const publication=new RuntimePublicationEncoder('immutable-transport'),encoder=new RenderPortFieldEncoder(),decoder=new RenderPortFieldDecoder();let previous;
 const send=(seq,rows)=>encoder.encode(publication.encode(state(seq,rows)));
 const accept=wire=>{const value=structuredClone(wire),expanded=decoder.expand(value),next=applyRuntimePublication(previous,expanded,'message-port-transfer/1');decoder.commit(value,next);previous=next;return next;};
 accept(send(0,[{id:'row:a',x:0,leaf,removed:true}]));accept(send(1,[{id:'row:a',x:1,leaf,removed:true}]));
 return{publication,encoder,decoder,send,accept,get previous(){return previous;}};
}
await runEngineGate('N08','engine-product-development/1','render-port-fields','PRIVATE_PORT_FIELD_REUSE_FULL_ADMISSION_AND_450TICK_EQUALITY_NOT_QUALIFICATION',[
 {id:'identical-key-shapes-share-one-private-frozen-array-and-changes-invalidate',run(){
  const f=fixture(),one=f.send(2,[{id:'row:a',x:2,leaf,removed:true}]);f.accept(one);const two=f.send(3,[{id:'row:a',x:3,leaf,removed:true}]);
  assert.equal(one.fields.updates.drawables[0].keys,two.fields.updates.drawables[0].keys);assert(Object.isFrozen(two.fields.updates.drawables[0].keys));f.accept(two);
  const three=f.send(4,[{id:'row:a',x:4,leaf}]);assert.notEqual(three.fields.updates.drawables[0].keys,two.fields.updates.drawables[0].keys);f.accept(three);
  return{sameShapeShared:true,changedShapeFresh:true,retainedKeyArrays:1,maxKeys:256};
 }},
 {id:'field-removal-undefined-signed-zero-and-retained-immutable-identity',run(){
  const f=fixture(),old=f.previous.renderSnapshot.payload.drawables[0],wire=f.send(2,[{id:'row:a',x:-0,leaf,optional:undefined}]);
  assert.equal(wire.version,'runtime-render-fields/1');assert.equal(wire.fields.updates.drawables.length,1);assert(!Object.hasOwn(wire.fields.updates.drawables[0].values,'leaf'));
  const next=f.accept(wire).renderSnapshot.payload.drawables[0];assert.equal(next.leaf,old.leaf);assert(Object.is(next.x,-0));assert(Object.hasOwn(next,'optional'));assert(!Object.hasOwn(next,'removed'));
  f.accept(f.send(3,[{id:'row:b',leaf}]));assert.equal(f.decoder.work.entries,1);assert.equal(f.encoder.work.entries,1);
  f.encoder.clear();f.decoder.clear();assert.equal(f.encoder.work.entries,0);assert.equal(f.decoder.work.entries,0);return{fieldRemoval:true,undefined:true,signedZero:true,immutableLeafIdentity:true,membershipReleased:true};
 }},
 {id:'malformed-fields-late-admission-failure-and-replay-never-commit',run(){
  const mutations=[v=>v.extra=true,v=>v.fields.version='spoof',v=>v.fields.delivery={},v=>v.fields.serial++,v=>v.fields.baseSerial++,v=>v.fields.owner='wrong',v=>v.fields.updates.drawables[0].keys.push('missing'),v=>v.fields.updates.drawables[0].values.id='row:wrong',v=>v.delivery.render.patch.cameras.order=['camera:missing']];
  for(const mutate of mutations){const f=fixture(),wire=f.send(2,[{id:'row:a',x:2,leaf}]),before=f.previous,work=f.decoder.work;const bad=structuredClone(wire);mutate(bad);assert.throws(()=>f.accept(bad));assert.equal(f.previous,before);assert.deepEqual(f.decoder.work,work);f.accept(wire);assert.throws(()=>f.accept(wire));}
  return{negativeControls:mutations.length,lateFailurePreservesBaseline:true,replayRejected:true};
 }},
 {id:'replacement-refresh-and-4096-retained-reference-bound',run(){
  const f=fixture(),large=Array.from({length:4097},(_,i)=>({id:'row:'+i,x:i,leaf}));
  const wire=f.send(2,large);assert.equal(wire.fields,null);f.accept(wire);assert.equal(f.decoder.work.entries,0);assert.equal(f.encoder.work.entries,0);
  const replacement=new RuntimePublicationEncoder('immutable-transport').encode(state(3,[{id:'row:c',leaf}]));f.accept(f.encoder.encode(replacement));assert.equal(f.decoder.work.entries,0);
  const bad=fixture(),next=bad.send(2,[{id:'row:a',x:2,leaf}]);next.fields.updates.drawables=[];next.delivery.render.patch.drawables.changed=large;assert.throws(()=>bad.accept(next),/CAPACITY/);assert.equal(bad.decoder.work.entries,1);
  return{capacity:4096,oversizeFullDeltaAccepted:true,malformedOversizeRejectedBeforeCommit:true,replacementClears:true};
 }},
 {id:'actual-message-channel450ticks32actors-complete-expanded-controller-and-render-equality',async run(){
  const session=await NativeProjectSession.open(p.project,executable,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1'});
  const pub=new RuntimePublicationEncoder('immutable-transport'),layouts=new ControllerPortLayoutEncoder(),fields=new RenderPortFieldEncoder(),decodeLayouts=new ControllerPortLayoutDecoder(),decodeFields=new RenderPortFieldDecoder(),own=createRuntimeRenderPayloadOwner('message-port-transfer/1');
  const {port1,port2}=new MessageChannel();const transport=value=>new Promise(resolve=>{port2.once('message',resolve);port1.postMessage(value);});
  let previous,original;const rows=[];
  try{
   for(let tick=0;tick<=450;tick++){
    if(tick)await session.advanceForHost([[]]);const snapshot=session.renderSnapshot(1,tick+1),runtime={...base,sessionId:snapshot.sessionId,executionRevision:snapshot.payload.controller.observation.revision,sequence:tick+1,tick,renderSnapshot:snapshot,nativeAudioSnapshot:session.audioSnapshot()};
    const delivery=packRuntimeControllerPublication(pub.encode(runtime)),wire=fields.encode(layouts.encode(delivery,tick+1));
    original=applyRuntimePublication(original,structuredClone(delivery),'message-port-transfer/1');
    const received=await transport(wire),expanded=decodeFields.expand(received),decoded=decodeLayouts.expand(expanded,tick+1),next=applyRuntimePublication(previous,decoded,'message-port-transfer/1');
    next.renderSnapshot={...next.renderSnapshot,payload:own(next.renderSnapshot.payload)};
    decodeLayouts.commit(expanded,tick+1,next);decodeFields.commit(received,next);previous=next;
    assert.deepEqual(structuredClone(next),structuredClone(original));
    rows.push({tick,wrapped:wire.version==='runtime-render-fields/1',updates:wire.fields?.updates.drawables.length??0,retained:fields.work.entries});
   }
  }finally{port1.close();port2.close();await session.close();}
  assert.equal(rows.length,451);assert(rows.slice(123).some(r=>r.updates===128));assert(rows.every(r=>r.retained<=4096));assert(Object.values(session.transportResidency).every(v=>v===0));
  const path=join(out,'rows.json');writeFileSync(path,JSON.stringify(rows,null,2));files.push(path);return{path,ticks:450,completeStatesEqual:451,actualNodeMessageChannel:true,actors:32,controls:[121,241,301,331,361,421],qualification:'NOT_RUN'};
 }}],[...Object.keys(deps.metafile.inputs),preparedPath,receipt,executable,...Object.keys(p.projectHashes),'docs/development/contracts/N08-RENDER-PORT-FIELDS.json'],()=>files);
