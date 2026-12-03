import assert from 'node:assert/strict';
import {MessageChannel} from 'node:worker_threads';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {readJson,hashFile,runEngineGate} from './evidence.ts';
import {RuntimePublicationEncoder,applyRuntimePublication} from '../../studio/workspace/native-runtime-publication.ts';
import {packRuntimeControllerPublication} from '../../studio/workspace/native-runtime-controller-transport.ts';
import {subscribeRuntimePublications} from '../../studio/workspace/runtime-publication-subscription.ts';

const baselineMode=process.argv.includes('--baseline');
const basis='artifacts/engine-functional/R15/studio-controller-wire-reuse-before/run-AMGPUz/result.json';
const prior=readJson(basis),frames=prior.cases[0].details.frames;
const snapshots=frames.map(p=>{assert.equal(hashFile(p),prior.hashes[p]);return readJson(p);});
const base=resolve('artifacts/engine-functional/r18-renderer-controller-ownership');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,baselineMode?'baseline-':'checks-')),raw=join(out,'observations.json'),rows=[];
const save=()=>writeFileSync(raw,JSON.stringify(rows,null,2));save();
function summary(index,sequence,generation=1){const frame=structuredClone(snapshots[index]);frame.sequence=sequence;frame.generation=generation;return{status:'running',sessionId:frame.sessionId,executionRevision:frame.payload.controller.observation.revision,tick:frame.tick,generation,sequence,seed:1501,durationMs:null,stateHash:null,renderSnapshot:frame};}
function counted(fn){
 // Saved intrinsic is called with Reflect.apply and the original receiver.
 // eslint-disable-next-line typescript/unbound-method
 const old=Uint8Array.prototype.set;
 let bytes=0;Uint8Array.prototype.set=function(source,...args){bytes+=source.byteLength??source.length;return Reflect.apply(old,this,[source,...args]);};try{return{value:fn(),copiedBytes:bytes};}finally{Uint8Array.prototype.set=old;}}
async function throughChannel(wire){const {port1,port2}=new MessageChannel();try{const incoming=new Promise((resolve,reject)=>{port2.once('message',resolve);port2.once('messageerror',reject);});const bytes=wire.controller?.values.byteLength??0;port1.postMessage(wire,wire.controller?[wire.controller.values]:[]);if(bytes)assert.equal(wire.controller.values.byteLength,0);return await incoming;}finally{port1.close();port2.close();}}
function subscription(ownership){let receive,value,published=0,refreshes=0;const off=subscribeRuntimePublications(fn=>{receive=fn;return()=>{};},async()=>{refreshes++;},v=>{value=v;published++;},ownership);return{receive,off,get value(){return value;},get published(){return published;},get refreshes(){return refreshes;}};}
const sourceFiles=['studio/workspace/runtime-publication-subscription.ts','studio/workspace/native-runtime-publication.ts','studio/workspace/native-runtime-controller-transport.ts','studio/resource-validation/native-controller-render.ts','studio/resource-validation/native-controller-number-admission.ts','studio/electron/renderer/runtime-publication-port.ts'];
const cases=[
 {id:'actual-messagechannel-private-subscription-consumes-all32actor-numbers-without-second-copy',async run(){
   const expected=summary(0,1),encoder=new RuntimePublicationEncoder('immutable-transport');
   const wire=packRuntimeControllerPublication(encoder.encode(expected));assert.equal(wire.version,'runtime-controller-publication/1');
   const incoming=await throughChannel(structuredClone(wire)),bytes=incoming.controller.values.byteLength;
   const sub=subscription('message-port-transfer/1');try{
    const work=counted(()=>sub.receive(incoming));assert.equal(sub.published,1);assert.deepEqual(sub.value,expected);
    rows.push({case:'private',actors:expected.renderSnapshot.payload.controller.observation.actors.length,numericBytes:bytes,inputBytesAfter:incoming.controller.values.byteLength,copiedBytes:work.copiedBytes});save();
    assert.equal(incoming.controller.values.byteLength,0,'PRIVATE_RECEIVER_MUST_CONSUME_BUFFER');assert.equal(work.copiedBytes,0,'PRIVATE_RECEIVER_MUST_NOT_COPY_NUMBERS');
    return rows.at(-1);
   }finally{sub.off();}
 }},
 {id:'six-original-captures-delta-reuse-reset-stop-match-default-complete-values',async run(){
   const encoder=new RuntimePublicationEncoder('immutable-transport'),sub=subscription('message-port-transfer/1');let old,sequence=0,bytes=0,publicBytes=0;
   try{
    for(let i=0;i<frames.length;i++){
     const expected=summary(i,++sequence,i<3?1:2),wire=packRuntimeControllerPublication(encoder.encode(expected)),publicInput=structuredClone(wire);
     const publicWork=counted(()=>applyRuntimePublication(old,publicInput));old=publicWork.value;publicBytes+=publicWork.copiedBytes;
     const incoming=await throughChannel(structuredClone(wire));bytes+=incoming.controller?.values.byteLength??0;
     const work=counted(()=>sub.receive(incoming));assert.equal(work.copiedBytes,0);assert.deepEqual(sub.value,old);assert.deepEqual(sub.value,expected);
     assert.equal(incoming.controller.values.byteLength,0);assert(publicInput.controller.values.byteLength>0);
     new DataView(publicInput.controller.values).setFloat64(0,NaN,true);assert.deepEqual(old,expected);
    }
    const final=summary(frames.length-1,++sequence,2);const replaceEncoder=new RuntimePublicationEncoder('immutable-transport');sub.receive(await throughChannel(structuredClone(packRuntimeControllerPublication(replaceEncoder.encode(final)))));
    const reuse={...final,sequence:++sequence,renderSnapshot:{...final.renderSnapshot,sequence}};const wire=packRuntimeControllerPublication(replaceEncoder.encode(reuse));assert.equal(wire.render.kind,'reuse');sub.receive(await throughChannel(structuredClone(wire)));assert.deepEqual(sub.value,reuse);
    const stopped={status:'stopped',tick:0,seed:1501,durationMs:null,stateHash:null,renderSnapshot:undefined};sub.receive(await throughChannel(structuredClone(packRuntimeControllerPublication(replaceEncoder.encode(stopped)))));assert.deepEqual(sub.value,stopped);
    rows.push({case:'complete-values',captures:frames.length,privateCopiedBytes:0,publicCopiedBytes:publicBytes,numericBytes:bytes});save();assert.equal(publicBytes,bytes);return rows.at(-1);
   }finally{sub.off();}
 }},
 {id:'signed-zero-private-alias-detachment-and-default-subscription-isolation',async run(){
   const expected=summary(0,1),actor=expected.renderSnapshot.payload.controller.observation.actors[31];
   actor.socketWorld[12]=-0;actor.poses['bone:joint15'].translation[0]=-0;
   const wire=packRuntimeControllerPublication(new RuntimePublicationEncoder('immutable-transport').encode(expected));
   const privateInput=await throughChannel(structuredClone(wire)),alias=new DataView(privateInput.controller.values),publicInput=structuredClone(wire);
   const privateSub=subscription('message-port-transfer/1'),publicSub=subscription();
   try{
    privateSub.receive(privateInput);publicSub.receive(publicInput);assert.equal(privateSub.published,1);assert.equal(publicSub.published,1);
    assert.throws(()=>alias.getFloat64(0,true),TypeError);assert.equal(publicInput.controller.values.byteLength,224256);
    new DataView(publicInput.controller.values).setFloat64(0,NaN,true);publicInput.controller.catalog.parts[0].firstCorner=3;publicInput.controller.observation.actors[31].boneIds[0]='bone:corrupt';
    for(const sub of [privateSub,publicSub]){assert.deepEqual(sub.value,expected);const actual=sub.value.renderSnapshot.payload.controller.observation.actors[31];assert(Object.is(actual.socketWorld[12],-0));assert(Object.is(actual.poses['bone:joint15'].translation[0],-0));}
    rows.push({case:'signed-zero-and-isolation',privateAliasesDetached:true,defaultCallerMutable:true,signedZeroLanes:2});save();return rows.at(-1);
   }finally{privateSub.off();publicSub.off();}
 }},
 {id:'corrupt-private-deliveries-retain-state-and-refresh-without-publishing',async run(){
   const encoder=new RuntimePublicationEncoder('immutable-transport'),first=packRuntimeControllerPublication(encoder.encode(summary(0,1))),next=packRuntimeControllerPublication(encoder.encode(summary(1,2)));
   assert.equal(next.render.kind,'delta');let rejected=0;
   const mutations=[w=>w.extra=true,w=>w.runtime.tick++,w=>w.render.baseSequence++,w=>w.render.snapshot.generation++,w=>w.controller.observation.actors[31].committedTick++,w=>w.controller.observation.actors[31].morphBaseHash='f'.repeat(64),w=>new DataView(w.controller.values).setFloat64(w.controller.values.byteLength-8,NaN,true),w=>w.controller.values=w.controller.values.slice(0,-1),w=>w.controller.values=new SharedArrayBuffer(w.controller.values.byteLength),w=>structuredClone(w.controller.values,{transfer:[w.controller.values]}),w=>{const old=w.controller.values;w.controller.values=new ArrayBuffer(old.byteLength,{maxByteLength:old.byteLength+8});new Uint8Array(w.controller.values).set(new Uint8Array(old));}];
   for(const mutate of mutations){const sub=subscription('message-port-transfer/1');try{sub.receive(await throughChannel(structuredClone(first)));const accepted=sub.value;await new Promise(r=>setImmediate(r));const bad=structuredClone(next);mutate(bad);sub.receive(bad);assert.equal(sub.value,accepted);assert.equal(sub.published,1);assert.equal(sub.refreshes,2);sub.off();sub.receive(structuredClone(next));assert.equal(sub.published,1);rejected++;}finally{sub.off();}}
   assert.throws(()=>subscription('unknown'));rows.push({case:'corruption',rejected});save();return rows.at(-1);
 }},
];
await runEngineGate('R18','r18-engine-qualification/1',baselineMode?'renderer-controller-transfer-before':'renderer-controller-transfer',baselineMode?'BASELINE':'PRIVATE_TRANSFER_WORK_AND_SEMANTICS',baselineMode?cases.slice(0,1):cases,[process.argv[1],'docs/testing/R18-RENDERER-CONTROLLER-OWNERSHIP-v1.json',basis,...frames,...sourceFiles],()=>[raw]);
console.log(JSON.stringify({observations:raw}));
