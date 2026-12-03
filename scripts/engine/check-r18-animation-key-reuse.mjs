import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,mkdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {ownNativeControllerResourceCatalog} from '../../studio/resource-validation/native-controller-render.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const baseline=process.argv.includes('--baseline'),base=resolve('artifacts/engine-functional/r18-animation-key-reuse');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'work-')),files=[];
const source='studio/electron/renderer/animation-resource-loader.ts',original=join(base,'original-animation-resource-loader.ts');
async function load(path,instrument){let code=readFileSync(path,'utf8').replaceAll('\r\n','\n');if(instrument){const marker=code.includes('const key = prefix.slice')?"  const key = prefix.slice(0, -1)":"  return JSON.stringify(values.slice(0, 4)).slice(0, -1)";assert.equal(code.split(marker).length,2);code=code.replace(marker,'  testWork.compositions++;\n'+marker)+`\nexport const testWork={compositions:0};export function testCache(catalog){const c=catalogSerializations.get(catalog);return{entries:c?.keys?.size??0,bytes:typeof c==='string'?c.length*2:c?.bytes??0};}\n`;}
 const file=join(out,instrument?'candidate.mjs':'original.mjs');await build({stdin:{contents:code,loader:'ts',resolveDir:resolve('studio/electron/renderer')},outfile:file,bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'silent',plugins:[{name:'shared-catalog-owner',setup(b){b.onResolve({filter:/^\./},a=>({path:pathToFileURL(resolve(a.resolveDir,a.path)).href,external:true}));}}]});files.push(file);return import(pathToFileURL(file).href);}
const candidate=await load(source,true),oracle=await load(original,false),basis='artifacts/engine-functional/R15/studio-controller-wire-reuse-before/run-AMGPUz/result.json',proof=readJson(basis),paths=proof.cases[0].details.frames;
const frames=paths.map(p=>{assert.equal(hashFile(p),proof.hashes[p]);return readJson(p);});
const own=()=>ownNativeControllerResourceCatalog(structuredClone(frames[0].payload.controller.catalog));
const targets=f=>{const controller=ownNativeControllerResourceCatalog(f.payload.controller.catalog);return f.payload.drawables.filter(d=>d.animation).map(d=>({resourceId:d.asset.id,expectedArtifactHash:d.asset.derivedHash??d.asset.sourceHash,binding:d.animation,controller,morph:d.morph,constraints:d.constraints,animationLod:d.animationLod,boneLod:d.boneLod}));};
const cases=[
 {id:'six-real128drawable-captures-eight-passes-only24-full-key-compositions-exact-original-bytes',run(){const start=candidate.testWork.compositions;let reads=0;for(const f of frames){const ts=targets(f);assert.equal(ts.length,128);assert.equal(new Set(ts.map(oracle.animationResourceKey)).size,4);for(let i=0;i<8;i++)for(const t of ts){assert.equal(candidate.animationResourceKey(t),oracle.animationResourceKey(t));reads++;}}
  const compositions=candidate.testWork.compositions-start;assert.equal(compositions,24,'REPEATED_FULL_KEY_COMPOSITION');return{captures:6,animatedDrawables:128,reads,fullKeyCompositions:compositions,exactOriginalKeys:true};}},
 {id:'mutable-nested-getters-errors-catalog-revisions-and-generic-owners-remain-live',run(){const seed=targets(frames[0])[0];let comparisons=0;
  for(const controller of [own(),undefined,structuredClone(seed.controller),Object.freeze({...structuredClone(seed.controller)})]){
   const target={...structuredClone(seed),controller,morph:{tag:'initial'},animationLod:{distance:1},boneLod:{level:0}};
   const check=()=>{assert.equal(candidate.animationResourceKey(target),oracle.animationResourceKey(target));comparisons++;};check();check();
   target.morph.tag='changed';check();target.animationLod.distance=6;check();target.boneLod.level=3;check();target.binding.skinId='skin:changed';check();
   const cycle={};cycle.self=cycle;target.morph=cycle;assert.throws(()=>candidate.animationResourceKey(target),TypeError);assert.throws(()=>oracle.animationResourceKey(target),TypeError);target.morph={tag:'recovered'};check();
  }
  const trace=fn=>{const reads=[],target={...structuredClone(seed),controller:own(),morph:{get tag(){reads.push('morph');return reads.length;}},animationLod:{get distance(){reads.push('lod');return reads.length;}}};const keys=[fn(target),fn(target)];return{reads,keys};};assert.deepEqual(trace(candidate.animationResourceKey),trace(oracle.animationResourceKey));
  const catalog=own(),target={...seed,controller:catalog},key=candidate.animationResourceKey(target),changed=structuredClone(catalog);changed.controllerHash='a'.repeat(64);const next=ownNativeControllerResourceCatalog(changed);
  assert.notEqual(candidate.animationResourceKey({...target,controller:next}),key);assert.equal(candidate.animationResourceKey({...target,controller:next}),oracle.animationResourceKey({...target,controller:next}));assert.equal(candidate.animationResourceKey(target),key);
  return{comparisons,ownershipModes:4,cyclesRejected:true,getterTraceExact:true,catalogRevisionIsolated:true};}},
 {id:'entry-and-byte-cap-bypass-retain-correct-keys-and-failed-serialization-adds-no-entry',run(){const seed=targets(frames[0])[0],catalog=own(),target={...seed,controller:catalog};
  for(let i=0;i<70;i++){target.resourceId='model:capacity-'+i;assert.equal(candidate.animationResourceKey(target),oracle.animationResourceKey(target));}assert.equal(candidate.testCache(catalog).entries,64);assert(candidate.testCache(catalog).bytes<=1024*1024);
  const before=candidate.testWork.compositions;candidate.animationResourceKey(target);candidate.animationResourceKey(target);assert.equal(candidate.testWork.compositions,before+2);
  const largeCatalog=own(),large={...seed,controller:largeCatalog,resourceId:'x'.repeat(600000)};assert.equal(candidate.animationResourceKey(large),oracle.animationResourceKey(large));assert.equal(candidate.testCache(largeCatalog).entries,0);
  const sizedCatalog=own(),sized={...seed,controller:sizedCatalog};for(let i=0;i<30;i++){sized.resourceId='x'.repeat(12000)+i;assert.equal(candidate.animationResourceKey(sized),oracle.animationResourceKey(sized));}const state=candidate.testCache(sizedCatalog);assert(state.entries>0&&state.entries<30);assert(state.bytes<=1024*1024);
  const failedCatalog=own(),bad={...seed,controller:failedCatalog,morph:{get value(){throw Error('GETTER_FAILURE');}}};assert.throws(()=>candidate.animationResourceKey(bad),/GETTER_FAILURE/);assert.equal(candidate.testCache(failedCatalog).entries,0);bad.morph={value:1};assert.equal(candidate.animationResourceKey(bad),oracle.animationResourceKey(bad));
  return{entryCap:64,retainedBytes:candidate.testCache(catalog).bytes,byteCap:1024*1024,bytePressure:state,oversizeEntries:0,failedEntries:0,bypassCompositions:2};}}
];
await runEngineGate('R18','r18-engine-qualification/1',baseline?'animation-key-reuse-baseline':'animation-key-reuse',baseline?'BASELINE':'CANONICAL_KEY_WORK_MUTABILITY_AND_BOUNDS_NOT_QUALIFICATION',baseline?cases.slice(0,1):cases,[process.argv[1],source,original,basis,...paths,'studio/resource-validation/native-controller-render.ts','docs/testing/R18-ANIMATION-KEY-REUSE-v1.json'],()=>files);
