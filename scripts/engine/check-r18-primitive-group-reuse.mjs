import assert from 'node:assert/strict';
import {MessageChannel} from 'node:worker_threads';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {primitiveGroupSerialization as original} from '../../studio/electron/renderer/primitive-group-serialization.ts';
import {createRuntimeRenderPayloadOwner} from '../../studio/workspace/native-runtime-publication.ts';

const baseline=process.argv.includes('--baseline');
const serialize=baseline?original:(await import('../../studio/electron/renderer/presentation-primitive-group.ts')).presentationPrimitiveGroupSerialization;
const basis='artifacts/engine-functional/R15/studio-controller-wire-reuse-before/run-AMGPUz/result.json';
const old=readJson(basis),frames=old.cases[0].details.frames;
const snapshots=frames.map(p=>{assert.equal(hashFile(p),old.hashes[p]);return readJson(p);});
const root=resolve('artifacts/engine-functional/r18-primitive-group-reuse');mkdirSync(root,{recursive:true});
const out=mkdtempSync(join(root,baseline?'baseline-':'checks-')),raw=join(out,'observations.json'),rows=[];
const save=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');save();
async function owned(value){const {port1,port2}=new MessageChannel();try{const promise=new Promise((resolve,reject)=>{port2.once('message',resolve);port2.once('messageerror',reject);});port1.postMessage(value);return createRuntimeRenderPayloadOwner('message-port-transfer/1')(await promise);}finally{port1.close();port2.close();}}
function measured(fn){const previous=JSON.stringify;let calls=0;JSON.stringify=(...args)=>{calls++;return previous(...args);};try{return{value:fn(),calls};}finally{JSON.stringify=previous;}}
const args=d=>[d.asset??null,d.texture??null,d.materialBinding??null,d.roughness??null,false];
const key=d=>serialize(...args(d),d);
const result=fn=>{try{return{value:fn()};}catch(e){return{error:e.name,message:e.message};}};
const material={mode:'pbr',alpha:'opaque',cutoff:.5,metallic:0,roughness:.7,doubleSided:false};
const cases=[
 {id:'six-full-snapshots-private-original-key-bytes-zero-repeat-serialization',async run(){
  for(const snapshot of snapshots){
   const payload=await owned(snapshot.payload),drawables=payload.drawables;
   assert.equal(drawables.length,672);
   const expected=drawables.map(d=>original(...args(d)));
   const cold=measured(()=>drawables.map(key)),warm=measured(()=>drawables.map(key));
   assert.deepEqual(cold.value,expected);assert.deepEqual(warm.value,expected);assert.equal(cold.calls,672);
   rows.push({tick:snapshot.tick,drawables:672,coldSerializations:cold.calls,warmSerializations:warm.calls});save();
   assert.equal(warm.calls,0,'UNCHANGED_PRIVATE_GROUP_MUST_NOT_REPEAT_SERIALIZATION');
  }return{snapshots:6,drawablesPerSnapshot:672,originalBytes:true,warmSerializations:0};
 }},
 {id:'new-owner-reference-scalar-prototype-changes-and-public-fallback',async run(){
  const d=await owned({materialBinding:material,roughness:.5});key(d);assert.equal(measured(()=>key(d)).calls,0);
  const replacement=await owned({materialBinding:{...material,roughness:.2}});
  for(const values of [args(replacement),[null,null,d.materialBinding,.6,false],[null,null,d.materialBinding,.6,true]]){
   assert.deepEqual(measured(()=>serialize(...values,d)),{value:original(...values),calls:1});
   assert.equal(measured(()=>serialize(...values,d)).calls,0);
  }
  const another=await owned({materialBinding:material,roughness:.5});assert.equal(measured(()=>key(another)).calls,1);
  const plain={materialBinding:{...material},roughness:.5};
  for(const caller of [plain,Object.freeze({...plain}),createRuntimeRenderPayloadOwner()(plain)]){
   assert.equal(measured(()=>key(caller)).calls,1);assert.equal(measured(()=>key(caller)).calls,1);
  }
  let scalar=.1;const getter=Object.freeze(Object.defineProperty({...material},'roughness',{enumerable:true,get:()=>scalar}));
  for(const n of [.1,.8]){scalar=n;assert.deepEqual(result(()=>serialize(null,null,getter,.5,false,d)),result(()=>original(null,null,getter,.5,false)));}
  let reverse=false;const proxy=new Proxy(Object.freeze({...material}),{ownKeys(target){const keys=Reflect.ownKeys(target);return reverse?keys.reverse():keys;}});
  for(const flag of [false,true]){reverse=flag;assert.deepEqual(result(()=>serialize(null,null,proxy,.5,false,d)),result(()=>original(null,null,proxy,.5,false)));}
  key(d);assert.equal(measured(()=>key(d)).calls,0);
  for(const proto of [Array.prototype,Object.prototype]){
   assert(!Object.hasOwn(proto,'toJSON'));
   Object.defineProperty(proto,'toJSON',{configurable:true,value(){return 'changed-prototype';}});
   try{assert.deepEqual(measured(()=>key(d)),{value:original(...args(d)),calls:1});}finally{delete proto.toJSON;}
   assert.equal(key(d),original(...args(d)));
  }
  rows.push({newIdentitiesMiss:true,changedArgumentsMiss:true,publicVariants:3,accessorAndProxyOriginal:true,prototypeMutations:2});save();return rows.at(-1);
 }},
 {id:'unsupported-private-records-and-original-errors-never-cache',async run(){
  const variants=[{...material,extra:-0},{...material,extra:{nested:1}},{...material,extra:BigInt(1)},
   Object.fromEntries(Array.from({length:17},(_,i)=>['field'+i,i])),{...material,toJSON:'non-function'}];
  for(const m of variants){const d=await owned({materialBinding:m});for(let i=0;i<2;i++)assert.deepEqual(result(()=>key(d)),result(()=>original(...args(d))));assert.equal(measured(()=>result(()=>key(d))).calls,1);}
  const d=await owned({materialBinding:material});
  for(const r of [-0,BigInt(1),Symbol('value'),()=>0,{}]){
   const values=[null,null,d.materialBinding,r,false];assert.deepEqual(result(()=>serialize(...values,d)),result(()=>original(...values)));
   assert.equal(measured(()=>result(()=>serialize(...values,d))).calls,1);
  }
  const cycle={};cycle.self=cycle;
  assert.deepEqual(result(()=>serialize(cycle,null,null,null,false,d)),result(()=>original(cycle,null,null,null,false)));
  rows.push({unsupportedPrivateRecords:5,unsupportedScalars:5,circularErrorPreserved:true});save();return rows.at(-1);
 }},
 {id:'bounded-entry-string-pressure-and-oversized-bypass-preserve-bytes',async run(){
  const owners=await owned(Array.from({length:4097},(_,i)=>({materialBinding:{id:String(i)}})));
  for(const d of owners)assert.equal(key(d),original(...args(d)));
  assert.equal(measured(()=>key(owners.at(-1))).calls,0);assert.equal(measured(()=>key(owners[0])).calls,1);
  const large=await owned(Array.from({length:3},(_,i)=>({materialBinding:{id:String(i)+'x'.repeat(700000)}})));
  for(const d of large)assert.equal(key(d),original(...args(d)));
  assert.equal(measured(()=>key(large.at(-1))).calls,0);assert.equal(measured(()=>key(large[0])).calls,1);
  const huge=await owned({materialBinding:{id:'x'.repeat(2*1024*1024)}});
  for(let i=0;i<2;i++)assert.deepEqual(measured(()=>key(huge)),{value:original(...args(huge)),calls:1});
  rows.push({entryPressure:4097,stringPressureRows:3,stringCodeUnitsPerRow:700001,oversizeCodeUnits:2*1024*1024,originalBytes:true});save();return rows.at(-1);
 }}
];
const sources=['studio/workspace/native-runtime-publication.ts','studio/electron/renderer/primitive-group-serialization.ts','studio/electron/renderer/webgl3d-renderer.ts'];
if(!baseline)sources.push('studio/electron/renderer/presentation-primitive-group.ts');
await runEngineGate('R18','r18-engine-qualification/1',baseline?'primitive-group-reuse-before':'primitive-group-reuse',baseline?'BASELINE':'PRIVATE_IMMUTABLE_GROUP_WORK_BYTES_AND_CAPACITY',baseline?cases.slice(0,1):cases,[process.argv[1],'docs/testing/R18-PRIMITIVE-GROUP-REUSE-v1.json',basis,...frames,...sources],()=>[raw]);
console.log(JSON.stringify({observations:raw}));
