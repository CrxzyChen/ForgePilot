import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const baseline=process.argv.includes('--baseline'),contract='docs/development/contracts/N08-PALETTE-INVERSE-SCRATCH.json';
const spec=JSON.parse(readFileSync(contract,'utf8')),frozen=new Map(spec.sources.map(r=>[resolve(r.path),r]));
for(const r of frozen.values())assert.equal(hashFile(r.snapshot),r.sha256);
const prerequisite='artifacts/engine-functional/R15/controller-project-admission/run-kuv0IQ/result.json',receipt=JSON.parse(readFileSync(prerequisite,'utf8'));
assert.equal(receipt.status,'PASS');assert.equal(receipt.cases.length,6);
const substitutions=[];
for(const[p,h]of Object.entries({...receipt.hashes,...receipt.artifactHashes})){
  if(hashFile(p)===h)continue;
  const row=frozen.get(resolve(p));assert(row&&row.sha256===h,p);assert.equal(hashFile(row.snapshot),h);substitutions.push({path:p,snapshot:row.snapshot,sha256:h});
}
const journeyPath=Object.keys(receipt.artifactHashes).find(p=>p.endsWith('journey.json'));
const sourcePath=Object.keys(receipt.artifactHashes).find(p=>/[\\/]animations[\\/]source.animation.json$/u.test(p));
const journey=JSON.parse(readFileSync(journeyPath,'utf8')),source=JSON.parse(readFileSync(sourcePath,'utf8'));
const controllerPath=join(dirname(sourcePath),'controllers.json'),controller=JSON.parse(readFileSync(controllerPath,'utf8'));
assert.equal(journey.samples.length,10);assert(journey.samples.every(s=>s.actors.length===32));
const pins={poseSourceHash:journey.catalog.poseSourceHash,constraintHash:journey.catalog.constraintHash,morphHash:journey.catalog.morphHash,baseHash:journey.catalog.baseHash,targetIds:['morph:lift','morph:spread']};
const actors=controller.runtimeSource.bindings.map(b=>b.id),skins=source.skins;
const out=mkdtempSync(resolve('artifacts/engine-product/N08/palette-inverse-scratch-check-')),files=[],sources=new Set(),apis=[];
for(let index=0;index<2;index++){
 const useFrozen=index===0||baseline,output=join(out,'compare-'+index+'.mjs');
 const built=await build({stdin:{contents:`export {NativeControllerPalettePlan} from './studio/animation/native-controller-palette.ts';export {invertAnimationMatrix,__inverseWork} from './studio/engine-math/animation-math.ts';`,loader:'ts',resolveDir:resolve('.')},bundle:true,platform:'node',format:'esm',packages:'external',outfile:output,metafile:true,logLevel:'silent',plugins:[{name:'frozen-inverse',setup(b){b.onLoad({filter:/(animation-math|native-controller-palette)\.ts$/},args=>{
  const old=frozen.get(resolve(args.path));assert(old);let code=readFileSync(useFrozen?old.snapshot:args.path,'utf8');
  if(args.path.endsWith('animation-math.ts')){
   const target=code.includes('const result = output ??')?'const result = output ??':'const result: AnimationMatrix = [';
   assert.equal(code.split(target).length,2);code=code.replace(target,(target.startsWith('const result =')?'if(output)__work.reused++;else __work.allocated++; ':'__work.allocated++; ')+target);
   code+='\nconst __work={allocated:0,reused:0};export function __inverseWork(){const r={...__work};__work.allocated=0;__work.reused=0;return r;}\n';
  }return{contents:code,loader:'ts',resolveDir:dirname(args.path)};
 });}}]});
 Object.keys(built.metafile.inputs).filter(p=>p!=='<stdin>').forEach(p=>sources.add(p));files.push(output);apis.push(await import(pathToFileURL(output).href));
}
const outcome=fn=>{try{return{value:fn()};}catch(e){return{error:{name:e.name,message:e.message,issues:e.issues}};}};
await runEngineGate('N08','engine-product-development/1',baseline?'palette-inverse-scratch-baseline':'palette-inverse-scratch','EXACT_INVERSE_AND_PALETTE_EQUIVALENCE_NOT_LATENCY_QUALIFICATION',[
 {id:'actual32actors-fourparts-tencommits-exactbytes-and-inverse-allocation-work',run(){
  const plans=apis.map(api=>new api.NativeControllerPalettePlan(skins,actors,pins));let comparisons=0;const work=[];
  for(const sample of journey.samples){const frames=apis.map((api,i)=>{api.__inverseWork();const frame=plans[i].prepare(sample.actors,sample.tick);work.push({tick:sample.tick,index:i,...api.__inverseWork()});return frame;});
   assert.deepEqual(frames[0].report(),frames[1].report());for(const actor of actors)for(const skin of skins){assert.deepEqual(frames[0].packedPalette(actor,skin.id),frames[1].packedPalette(actor,skin.id));comparisons++;}
  }
  assert(work.every(r=>r.index===0||baseline?r.allocated===512&&r.reused===0:r.allocated===0&&r.reused===512));
  const path=join(out,'work.json');writeFileSync(path,JSON.stringify({work,substitutions},null,2));files.push(path);return{comparisons,frames:10,actors:32,boneInversesPerFrame:512,temporaryInverseArraysPerFrame:baseline?[512,512]:[512,0],scratchPerFrame:baseline?[0,0]:[0,1],work:path};
 }},
 {id:'inverse-original-values-errors-signedzero-overflow-and-near-singular-thresholds',run(){
  const identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],cases=[];
  for(const s of journey.samples)for(const a of s.actors)cases.push(...Object.values(a.boneWorlds));
  for(let lane=0;lane<16;lane++)for(const v of [NaN,Infinity,-Infinity,-0]){const m=[...identity];m[lane]=v;cases.push(m);}
  for(const v of [0,1e-320,1e-13,1e-12,1.0000001e-12,1e-11,1e150,1e308]){const m=[...identity];m[0]=v;cases.push(m);const n=[...m];n[12]=1e308;cases.push(n);}
  let failures=0;const scratch=new Float64Array(16);
  for(const m of cases){const before=structuredClone(m),old=outcome(()=>apis[0].invertAnimationMatrix(m,'/fixture'));const current=outcome(()=>apis[1].invertAnimationMatrix(m,'/fixture',...(baseline?[]:[scratch])));
   if(old.error){failures++;assert.deepEqual(current,old);}else{assert(!current.error);assert.deepEqual(Array.from(current.value),old.value);if(!baseline)assert.equal(current.value,scratch);}
   assert.deepEqual(m,before);
   const regular=apis[1].invertAnimationMatrix(identity);assert(Array.isArray(regular));assert.notEqual(regular,apis[1].invertAnimationMatrix(identity));
  }return{matrices:cases.length,failures,exactSignedZero:true};
 }},
 {id:'palette-invalid-input-mutation-detachment-failure-recovery-and-scratch-lifetime',run(){
  const sample=journey.samples[0],plans=apis.map(api=>new api.NativeControllerPalettePlan(skins,actors,pins));let errors=0;
  for(const mutation of [p=>p[0].boneWorlds[Object.keys(p[0].boneWorlds)[0]][0]=NaN,p=>p[0].boneWorlds[Object.keys(p[0].boneWorlds)[0]][3]=1,p=>p[0].boneWorlds[Object.keys(p[0].boneWorlds)[0]].fill(0,0,3),p=>p[0].committedTick++,p=>p[1].instance=p[0].instance]){
   const results=plans.map(p=>{const poses=structuredClone(sample.actors);mutation(poses);return outcome(()=>p.prepare(poses,sample.tick));});assert(results[0].error);assert.deepEqual(results[1],results[0]);errors++;
  }
  const frames=plans.map(p=>{const poses=structuredClone(sample.actors),f=p.prepare(poses,sample.tick);for(const a of poses)for(const m of Object.values(a.boneWorlds))m.fill(0);return f;});
  for(let n=0;n<5;n++)plans.forEach(p=>p.prepare(journey.samples[1].actors,journey.samples[1].tick));
  for(const actor of actors)for(const skin of skins){const before=frames[1].packedPalette(actor,skin.id);assert.deepEqual(before,frames[0].packedPalette(actor,skin.id));before.fill(0);assert.deepEqual(frames[1].packedPalette(actor,skin.id),frames[0].packedPalette(actor,skin.id));}
  if(!baseline){for(const target of [new Float64Array(15),new Float32Array(16),[],null])assert.throws(()=>apis[1].invertAnimationMatrix([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],'/fixture',target));}
  return{errors,retainedFrameUnaffected:true,callerMutationDetached:true,scratchBudget:128};
 }},
],[import.meta.filename,contract,prerequisite,journeyPath,sourcePath,controllerPath,...spec.sources.flatMap(r=>[r.path,r.snapshot]),...sources],()=>files);
