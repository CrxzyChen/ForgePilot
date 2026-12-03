import assert from 'node:assert/strict';
import {MessageChannel} from 'node:worker_threads';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {RuntimePublicationEncoder,applyRuntimePublication} from '../../studio/workspace/native-runtime-publication.ts';
import {packRuntimeControllerPublication} from '../../studio/workspace/native-runtime-controller-transport.ts';
import {ownNativeControllerRender} from '../../studio/resource-validation/native-controller-render.ts';

const baseline=process.argv.includes('--baseline');
const codec=baseline?undefined:await import('../../studio/electron/runtime-controller-port-layout.ts');
const basis='artifacts/engine-functional/R15/studio-controller-wire-reuse-before/run-AMGPUz/result.json';
const source=readJson(basis),frames=source.cases[0].details.frames;
const snapshots=frames.map(p=>{assert.equal(hashFile(p),source.hashes[p]);return readJson(p);});
const base=resolve('artifacts/engine-functional/r18-controller-port-layout');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,baseline?'baseline-':'checks-')),raw=join(out,'observations.json'),rows=[];
const save=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');save();
async function receive(value){const {port1,port2}=new MessageChannel();try{const promise=new Promise((resolve,reject)=>{port2.once('message',resolve);port2.once('messageerror',reject);});port1.postMessage(value);return await promise;}finally{port1.close();port2.close();}}
function delivery(snapshot,generation=1,sequence=1){
 const controller=ownNativeControllerRender(snapshot.payload.controller),o=controller.observation;
 return packRuntimeControllerPublication(new RuntimePublicationEncoder('immutable-transport').encode({status:'running',sessionId:o.session,executionRevision:o.revision,generation,sequence,tick:o.tick,seed:1501,durationMs:null,stateHash:null,
  renderSnapshot:{...snapshot,sessionId:o.session,generation,sequence,payload:{...snapshot.payload,controller}}}));
}
const encoder=()=>baseline?{encode:v=>v,clear(){}}:new codec.ControllerPortLayoutEncoder();
const decoder=()=>baseline?{expand:v=>v,commit(){},clear(){}}:new codec.ControllerPortLayoutDecoder();
function admit(d,value,serial){const expanded=d.expand(value,serial),expected=structuredClone(expanded);const state=applyRuntimePublication(undefined,expanded,'message-port-transfer/1');d.commit(value,serial,state);return{expected,state};}
const cases=[{id:'six-full32actor-private-channel-exact-bytes-and-zero-repeat-label-transport',async run(){
 for(const snapshot of snapshots){
  const input=delivery(snapshot),e=encoder(),d=decoder();assert.equal(input.controller.observation.actors.length,32);
  const cold=e.encode(input,1),first=admit(d,await receive(cold),1);assert.deepEqual(first.expected,input);
  const warm=e.encode(input,2),repeated=admit(d,await receive(warm),2);assert.deepEqual(repeated.expected,input);
  assert.deepEqual(structuredClone(repeated.state),structuredClone(first.state));
  const labels=(JSON.stringify(warm).match(/"boneIds"/gu)??[]).length;
  rows.push({tick:snapshot.tick,actors:32,fullActorMetadataCodeUnits:JSON.stringify(input.controller.observation).length,numericBytes:input.controller.values.byteLength,repeatedActorLabels:labels});save();
  assert.equal(labels,0,'UNCHANGED_CONTROLLER_LAYOUT_MUST_NOT_REPEAT_LABELS_ON_PRIVATE_PORT');
 }return{snapshots:6,actorsPerSnapshot:32,repeatedActorLabels:0,allOriginalFields:true};
}},
{id:'changed-layout-source-order-and-owner-require-complete-baseline',run(){
 const original=snapshots[0],e=encoder();const first=delivery(original);e.encode(first,1);assert.equal(e.encode(first,2).version,'runtime-controller-layout-reuse/1');
 const variants=[];
 const pins=structuredClone(original);pins.payload.controller.catalog.poseSourceHash='b'.repeat(64);for(const a of pins.payload.controller.observation.actors)a.sourceHash='b'.repeat(64);variants.push(pins);
 const order=structuredClone(original);order.payload.controller.observation.actors.reverse();variants.push(order);
 const labels=structuredClone(original);labels.payload.controller.observation.actors[0].boneWorlds=Object.fromEntries(Object.entries(labels.payload.controller.observation.actors[0].boneWorlds).reverse());variants.push(labels);
 const session=structuredClone(original);session.payload.controller.observation.session='session:other';variants.push(session);
 let serial=3;for(const s of variants){const input=delivery(s);assert.equal(e.encode(input,serial++).version,'runtime-controller-publication/1');assert.equal(e.encode(input,serial++).version,'runtime-controller-layout-reuse/1');}
 const generation=delivery(original,2);assert.equal(e.encode(generation,serial++).version,'runtime-controller-publication/1');assert.equal(e.encode(generation,serial++).version,'runtime-controller-layout-reuse/1');
 e.clear();assert.equal(e.work.layouts,0);assert.equal(e.encode(generation,serial++).version,'runtime-controller-publication/1');
 const foreign=structuredClone(generation);assert.equal(e.encode(foreign,serial++),foreign);assert.equal(e.work.layouts,0);
 const malformed={...generation,controller:undefined};assert.equal(e.encode(malformed,serial++),malformed);
 rows.push({layoutAndIdentityChanges:5,refreshCleared:true,unbrandedCopiedWireRemainsFull:true});save();return rows.at(-1);
}},
{id:'only-successful-admission-commits-layout-and-numeric-errors-remain-original',async run(){
 const input=delivery(snapshots[0]),e=encoder(),d=decoder();const full=e.encode(input,1),warm=e.encode(input,2);
 d.expand(await receive(full),1);assert.throws(()=>d.expand(structuredClone(warm),2),/RUNTIME_PORT_CONTROLLER_LAYOUT/u);
 admit(d,await receive(full),1);const before=d.work;
 const broken=await receive(warm);new DataView(broken.values).setFloat64(broken.values.byteLength-8,NaN,true);
 const expanded=d.expand(broken,2),oracle=structuredClone(input);new DataView(oracle.controller.values).setFloat64(oracle.controller.values.byteLength-8,NaN,true);
 const error=value=>{try{applyRuntimePublication(undefined,value,'message-port-transfer/1');return null;}catch(e){return{code:e.code,message:e.message};}};
 const expected=error(oracle);assert(expected);assert.deepEqual(error(expanded),expected);assert.deepEqual(d.work,before);
 admit(d,await receive(warm),3);d.clear();assert.equal(d.work.layouts,0);assert.throws(()=>d.expand(structuredClone(warm),4),/RUNTIME_PORT_CONTROLLER_LAYOUT/u);
 rows.push({unadmittedBaselineRejected:true,lateNumericError:expected,failedAdmissionRetainedOnlyOldLayout:true,retirementCleared:true});save();return rows.at(-1);
}},
{id:'malformed-reuse-baseline-and-identity-fail-closed',async run(){
 const input=delivery(snapshots[0]),e=encoder(),d=decoder();admit(d,await receive(e.encode(input,1)),1);const warm=e.encode(input,2);
 const mutations=[v=>v.layoutSerial=0,v=>v.layoutSerial=2,v=>v.extra=true,v=>delete v.values,
  v=>v.values=[],v=>v.tick=-1,v=>v.tick++,v=>v.publication.runtime.generation++,
  v=>v.publication.controller={},v=>v.publication.version='invalid',v=>v.publication=null];
 for(const mutate of mutations){const v=structuredClone(warm);mutate(v);assert.throws(()=>d.expand(v,2),/RUNTIME_PORT_CONTROLLER_LAYOUT/u);}
 assert.throws(()=>d.expand(structuredClone(warm),1),/RUNTIME_PORT_CONTROLLER_LAYOUT/u);
 for(const value of [null,0,'invalid',[],{version:'unknown'}])assert.equal(d.expand(value,2),value);
 rows.push({rejected:mutations.length+1});save();return rows.at(-1);
}},
{id:'oversize-valid-layout-bypasses-retention-and-remains-complete',async run(){
 const s=structuredClone(snapshots[0]);
 for(const a of s.payload.controller.observation.actors)for(const field of ['boneWorlds','nodeWorlds','poses'])
  a[field]=Object.fromEntries(Object.entries(a[field]).map(([id,v])=>[id.padEnd(150,'x'),v]));
 const input=delivery(s),e=encoder(),d=decoder();
 assert(JSON.stringify(input.controller.observation).length*2>256*1024);
 for(const serial of [1,2]){const wire=e.encode(input,serial);assert.equal(wire.version,'runtime-controller-publication/1');assert.equal(e.work.layouts,0);const expanded=admit(d,await receive(wire),serial);assert.deepEqual(expanded.expected,input);assert.equal(d.work.layouts,0);assert.equal(d.work.logicalBytes,0);}
 rows.push({maximumRetainedLayouts:1,capacityBytes:262144,oversizeFullPasses:2,oversizeRetainedBytes:0});save();return rows.at(-1);
}}];
const inputs=[process.argv[1],'docs/testing/R18-CONTROLLER-PORT-LAYOUT-v1.json',basis,...frames,
 'studio/electron/runtime-publication-port-owner.ts','studio/electron/renderer/runtime-publication-port.ts',
 'studio/presentation/native-controller-wire.ts','studio/resource-validation/native-controller-render.ts',
 'studio/workspace/native-runtime-publication.ts','studio/workspace/native-runtime-controller-transport.ts'];
if(!baseline)inputs.push('studio/electron/runtime-controller-port-layout.ts');
await runEngineGate('R18','r18-engine-qualification/1',baseline?'controller-port-layout-before':'controller-port-layout',baseline?'BASELINE':'PRIVATE_PORT_LAYOUT_WORK_AND_COMPLETE_VALUES',baseline?cases.slice(0,1):cases,inputs,()=>[raw]);
console.log(JSON.stringify({observations:raw}));
