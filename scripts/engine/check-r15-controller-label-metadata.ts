import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {packNativeControllerRender} from '../../studio/presentation/native-controller-wire.ts';
import {copyNativeControllerResourceCatalog} from '../../studio/resource-validation/native-controller-render.ts';
import {admitNativeControllerNumbers} from '../../studio/resource-validation/native-controller-number-admission.ts';
import {hashFile,runEngineGate} from './evidence.ts';
const contractPath='docs/design/R15-CONTROLLER-LABEL-METADATA-REUSE-CONTRACT.json',contract=JSON.parse(readFileSync(contractPath,'utf8')),source=contract.source;
assert.equal(hashFile(contract.snapshot),contract.sourceSha256);
const reference='artifacts/engine-functional/R15/studio-controller-wire-reuse-before/run-AMGPUz/result.json',referenceData=JSON.parse(readFileSync(reference,'utf8')),framePaths:string[]=referenceData.cases[0].details.frames;
const frames=framePaths.map(p=>{assert.equal(hashFile(p),referenceData.hashes[p]);return JSON.parse(readFileSync(p,'utf8'));});
mkdirSync('artifacts/engine-functional/r15-controller-label-check',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-label-check/run-')),oracle=join(out,'original.mjs');
await build({stdin:{contents:readFileSync(contract.snapshot,'utf8'),loader:'ts',resolveDir:resolve(dirname(source))},bundle:true,platform:'node',format:'esm',packages:'external',outfile:oracle,logLevel:'silent'});
const old=await import(pathToFileURL(oracle).href);
const admit=(wire:any)=>admitNativeControllerNumbers(wire,copyNativeControllerResourceCatalog),previous=(wire:any)=>old.admitNativeControllerNumbers(wire,copyNativeControllerResourceCatalog);
function outcome(call:()=>unknown){try{return{status:'PASS',value:call()};}catch(error){return{status:'FAIL',code:(error as any).code,message:(error as Error).message};}}
await runEngineGate('R15','r15-render-animation/1','controller-label-metadata','CONSTRUCTION_NOT_DEFAULT_RSS_QUALIFICATION',[
 {id:'all-original-epochs-full-byte-header-equality-caller-mutation-isolation-and-stable-owned-label-reuse',run(){let shared=0;
  for(const frame of frames){const wire=packNativeControllerRender(frame.payload.controller),a=admit(structuredClone(wire)),b=admit(structuredClone(wire));assert.deepEqual(a,previous(structuredClone(wire)));assert.deepEqual(a,b);
   for(let i=0;i<a.observation.actors.length;i++)for(const key of ['boneIds','nodeIds','poseIds','morphIds'] as const){assert.equal(a.observation.actors[i]![key],b.observation.actors[i]![key]);shared++;}
   const input=structuredClone(wire),owned=admit(input);assert(Reflect.set(input.observation.actors[31].boneIds,0,'bone:changed'));new DataView(input.values).setFloat64(0,NaN,true);assert.deepEqual(owned,previous(structuredClone(wire)));
  }
  return{epochs:frames.length,actors:32,sharedMetadataLists:shared,completeF64BytesAndHeadersEqual:true,callerMutationIsolated:true};
 }},
 {id:'every-label-lane-boundary-duplicate-hole-iterator-and-cache-eviction-keeps-original-failure-and-acceptance',run(){const good=packNativeControllerRender(frames[0].payload.controller);let comparisons=0;
  for(const field of ['boneIds','nodeIds','poseIds','morphIds'])for(const change of [
   (a:any)=>a[field]=null,(a:any)=>a[field]={},(a:any)=>a[field]=[],(a:any)=>a[field].push(a[field][0]),
   (a:any)=>a[field][0]='wrong:label',(a:any)=>a[field][0]='a'.repeat(161),(a:any)=>a[field][0]=undefined,
   (a:any)=>delete a[field][0],(a:any)=>a[field]=new Array(145).fill('bone:duplicate'),
   (a:any)=>Object.defineProperty(a[field],Symbol.iterator,{value:function*(){yield 'bone:invalid';}}),
   (a:any)=>Object.defineProperty(a[field],Symbol.iterator,{value:function*(){throw Error('ITERATOR_FAILURE');}}),
  ]){const first=structuredClone(good),second=structuredClone(good);change(first.observation.actors[31]);change(second.observation.actors[31]);assert.deepEqual(outcome(()=>admit(first)),outcome(()=>previous(second)));comparisons++;}
  for(let i=0;i<80;i++){const first=structuredClone(good),second=structuredClone(good);assert(Reflect.set(first.observation.actors[31].morphIds,0,'morph:variant-'+i));assert(Reflect.set(second.observation.actors[31].morphIds,0,'morph:variant-'+i));assert.deepEqual(outcome(()=>admit(first)),outcome(()=>previous(second)));comparisons++;}
  assert.deepEqual(admit(structuredClone(good)),previous(structuredClone(good)));return{comparisons,originalErrorCodesAndMessages:true,boundedCacheEvictionPreservesResult:true,customIteratorsNeverEstablishCallerOwnership:true};
 }},
 {id:'warmed-full32actor-admission-retains-all-input-validation-with-fewer-membership-set-constructions',run(){const wire=packNativeControllerRender(frames[0].payload.controller);admit(wire);const Original=globalThis.Set;let before=0,after=0;
  try{globalThis.Set=class extends Original{constructor(...args:any[]){super(...args as [any]);before++;}} as unknown as typeof Set;previous(wire);
   globalThis.Set=class extends Original{constructor(...args:any[]){super(...args as [any]);after++;}} as unknown as typeof Set;admit(wire);
  }finally{globalThis.Set=Original;}
  assert(after<before);return{before,after,allInputDuplicateChecksRetained:true,labelsAndMembershipOnly:'Original numeric lanes/grammar/identity/buffers unchanged',defaultRssQualification:'NOT_RUN'};
 }}
],[source,contractPath,contract.snapshot,reference,...framePaths,'scripts/engine/check-r15-controller-label-metadata.ts'],()=>[oracle]);
