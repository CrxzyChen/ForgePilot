import assert from 'node:assert/strict';
import {MessageChannel} from 'node:worker_threads';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {validateNativeMaterialBinding} from '../../studio/resource-validation/native-material-policy.ts';
import {createRuntimeRenderPayloadOwner} from '../../studio/workspace/native-runtime-publication.ts';

const baseline=process.argv.includes('--baseline');
const validate=baseline?validateNativeMaterialBinding:(await import('../../studio/electron/renderer/studio-material-admission.ts')).validatePresentationNativeMaterial;
const basis='artifacts/engine-functional/R15/studio-controller-wire-reuse-before/run-AMGPUz/result.json';
const old=readJson(basis),frames=old.cases[0].details.frames;
const snapshots=frames.map(p=>{assert.equal(hashFile(p),old.hashes[p]);return readJson(p);});
const base=resolve('artifacts/engine-functional/r18-material-admission-reuse');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,baseline?'baseline-':'checks-')),raw=join(out,'observations.json'),rows=[];
const save=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');save();
async function receive(value){const {port1,port2}=new MessageChannel();try{const promise=new Promise((resolve,reject)=>{port2.once('message',resolve);port2.once('messageerror',reject);});port1.postMessage(value);return await promise;}finally{port1.close();port2.close();}}
function measured(fn){const original=Object.keys;let scans=0;Object.keys=value=>{scans++;return original(value);};try{fn();return scans;}finally{Object.keys=original;}}
const payloadFor=value=>({drawables:[{materialBinding:value}]});
async function owned(value){return createRuntimeRenderPayloadOwner('message-port-transfer/1')(await receive(payloadFor(value))).drawables[0].materialBinding;}
const material={mode:'pbr',alpha:'opaque',cutoff:.5,metallic:0,roughness:.7,doubleSided:false};
const result=(f)=>{try{f();return{status:'PASS'};}catch(e){return{status:'ERROR',name:e.name,code:e.code,message:e.message};}};
const cases=[
 {id:'six-original-full-snapshots-private-first-validation-and-zero-repeated-structural-scans',async run(){
  for(const snapshot of snapshots){
   const owner=createRuntimeRenderPayloadOwner('message-port-transfer/1'),payload=owner(await receive(snapshot.payload));
   const materials=payload.drawables.map(d=>d.materialBinding).filter(Boolean);assert(materials.length>=512);
   const cold=measured(()=>materials.forEach(validate)),warm=measured(()=>materials.forEach(validate));
   assert(cold>=new Set(materials).size);rows.push({tick:snapshot.tick,drawables:payload.drawables.length,materials:materials.length,coldScans:cold,warmScans:warm});save();
   assert.equal(warm,0,'UNCHANGED_PRIVATE_MATERIAL_MUST_NOT_REPEAT_STRUCTURAL_VALIDATION');
  }return{snapshots:6,materialVisits:rows.reduce((n,r)=>n+r.materials,0),warmStructuralScans:0};
 }},
 {id:'new-identities-all-original-rejection-families-and-public-input-isolation',async run(){
  const accepted=await owned(material);validate(accepted);assert.equal(measured(()=>validate(accepted)),0);
  const mutations=[m=>m.extra=true,m=>delete m.mode,m=>m.mode='unknown',m=>m.alpha='blend',m=>m.doubleSided=1,
   m=>m.cutoff=NaN,m=>m.roughness=Infinity,m=>m.metallic=-1,m=>m.roughness=2,m=>m.normalTexture={id:'bad'},
   m=>m.metallicRoughnessTexture={id:'image:a',kind:'image',sourceHash:'a'.repeat(64),projectPath:'../bad.png'}];
  let rejected=0;
  for(const mutate of mutations){const input=structuredClone(material);mutate(input);const value=await owned(input);const expected=result(()=>validateNativeMaterialBinding(value));assert.equal(expected.status,'ERROR');assert.deepEqual(result(()=>validate(value)),expected);assert.deepEqual(result(()=>validate(value)),expected);rejected++;}
  const clone=await owned(material);assert.equal(measured(()=>validate(clone)),1);assert.equal(measured(()=>validate(clone)),0);
  const source={...material},copy=await owned(source);source.roughness=99;validate(copy);assert.equal(copy.roughness,.7);assert.equal(measured(()=>validate(accepted)),0);
  const image={id:'image:one',kind:'image',sourceHash:'a'.repeat(64),projectPath:'images/one.png'};
  const textured=await owned({...material,normalTexture:image,metallicRoughnessTexture:image});assert(measured(()=>validate(textured))>=2);assert.equal(measured(()=>validate(textured)),0);
  rows.push({rejected,newIdentityValidated:true,sourceIsolated:true,texturedMaterialValidated:true});save();return rows.at(-1);
 }},
 {id:'ordinary-frozen-accessor-and-proxy-callers-keep-original-observable-validation',run(){
  for(const value of [{...material},Object.freeze({...material}),createRuntimeRenderPayloadOwner()(payloadFor({...material})).drawables[0].materialBinding]){
   assert(measured(()=>validate(value))>=1);assert(measured(()=>validate(value))>=1);
  }
  let value=.7;const accessor=Object.freeze(Object.defineProperty({...material},'roughness',{enumerable:true,get:()=>value}));
  validate(accessor);value=4;assert.deepEqual(result(()=>validate(accessor)),result(()=>validateNativeMaterialBinding(accessor)));assert.equal(result(()=>validate(accessor)).status,'ERROR');
  let reads=0;const proxy=new Proxy(Object.freeze({...material}),{ownKeys(target){reads++;return Reflect.ownKeys(target);}});validate(proxy);validate(proxy);assert.equal(reads,2);
  for(const value of [null,undefined,[],0,'material'])assert.deepEqual(result(()=>validate(value)),result(()=>validateNativeMaterialBinding(value)));
  rows.push({unbrandedVariants:3,frozenAccessorRevalidated:true,frozenProxyScans:reads,primitiveRejections:5});save();return rows.at(-1);
 }}
];
const sources=['studio/workspace/native-runtime-publication.ts','studio/resource-validation/native-material-policy.ts','studio/electron/renderer/webgl3d-renderer.ts'];
if(!baseline)sources.push('studio/electron/renderer/studio-material-admission.ts');
await runEngineGate('R18','r18-engine-qualification/1',baseline?'material-admission-reuse-before':'material-admission-reuse',baseline?'BASELINE':'PRIVATE_IMMUTABLE_MATERIAL_WORK_AND_SEMANTICS',baseline?cases.slice(0,1):cases,[process.argv[1],'docs/testing/R18-MATERIAL-ADMISSION-REUSE-v1.json',basis,...frames,...sources],()=>[raw]);
console.log(JSON.stringify({observations:raw}));
