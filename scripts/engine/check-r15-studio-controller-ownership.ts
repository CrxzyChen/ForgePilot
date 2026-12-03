import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync}from'node:fs';
import {join,resolve,dirname}from'node:path';
import {pathToFileURL}from'node:url';
import {build}from'esbuild';
import {copyNativeControllerRender,ownNativeControllerRender}from'../../studio/resource-validation/native-controller-render.ts';
import {NativeRenderEncoder,NativeRenderDecoder}from'../../studio/presentation/native-render-bridge.ts';
import {runEngineGate,hashFile}from'./evidence.ts';
const baselinePath='artifacts/engine-functional/R15/studio-controller-ownership-before/run-XAGeba/result.json',baseline=JSON.parse(readFileSync(baselinePath,'utf8'));
assert.equal(baseline.status,'PASS');
const original='studio/resource-validation/native-controller-render.ts',source=join(dirname(baselinePath),baseline.sourceSnapshots[original]);assert.equal(hashFile(source),baseline.hashes[original]);
const poseSource='studio/resource-validation/native-animation-pose.ts',frozenPose=join(dirname(baselinePath),baseline.sourceSnapshots[poseSource]);
assert.equal(hashFile(frozenPose),baseline.hashes[poseSource]);
mkdirSync('artifacts/engine-functional/r15-controller-ownership',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-ownership/run-')),oracle=join(out,'original.mjs');
await build({stdin:{contents:readFileSync(source,'utf8'),resolveDir:resolve(dirname(original)),sourcefile:'native-controller-render.ts',loader:'ts'},bundle:true,platform:'node',format:'esm',packages:'external',outfile:oracle,logLevel:'silent',plugins:[{name:'frozen-original-pose-validator',setup(api){api.onLoad({filter:/native-animation-pose\.ts$/},args=>args.path===resolve(poseSource)?{contents:readFileSync(frozenPose,'utf8'),loader:'ts',resolveDir:resolve(dirname(poseSource))}:undefined);}}]});
const old=await import(pathToFileURL(oracle).href);
const referencePath='artifacts/engine-functional/R15/studio-controller-prewarm-before/run-fr4SlR/result.json',reference=JSON.parse(readFileSync(referencePath,'utf8'));
const originalCases=JSON.parse(readFileSync(reference.cases[0].details.path,'utf8'));
const snapshots=reference.cases[0].details.reports.flatMap((report:any)=>[0,1,2].map(i=>join(dirname(report.raw),'frame-'+i+'.json')));
const frames=snapshots.map((path:string)=>{assert.equal(hashFile(path),originalCases.artifactHashes[path]);return JSON.parse(readFileSync(path,'utf8'));});
function deepFrozen(v:unknown):number {if(!v||typeof v!=='object')return 0;assert(Object.isFrozen(v));return 1+Object.values(v).reduce<number>((s,c)=>s+deepFrozen(c),0);}
await runEngineGate('R15','r15-render-animation/1','studio-controller-ownership','CONSTRUCTION',[
{id:'original-complete32actor-packets-and-mutable-copy-semantics-owned-identity-and-detachment',run(){let frozenNodes=0;
 for(const frame of frames){const raw=structuredClone(frame.payload.controller),before=structuredClone(raw),originalCopy=old.copyNativeControllerRender(raw),copy=copyNativeControllerRender(raw),owned=ownNativeControllerRender(raw);
  assert.deepEqual(copy,originalCopy);assert.deepEqual(owned,originalCopy);assert.notEqual(owned,raw);assert.notEqual(ownNativeControllerRender(raw),owned);
  frozenNodes+=deepFrozen(owned);for(let i=0;i<1000;i++)assert.equal(ownNativeControllerRender(owned),owned);
  const transferred=structuredClone(owned),admitted=ownNativeControllerRender(transferred);assert.notEqual(admitted,transferred);assert.notEqual(admitted,owned);assert.deepEqual(admitted,owned);
  assert.equal(Object.isFrozen(copy),false);copy.observation.actors[0]!.socketWorld[12]=987;assert.deepEqual(raw,before);
  raw.observation.actors[31].boneWorlds['bone:joint15'][0]=NaN;assert.deepEqual(owned,originalCopy);assert.throws(()=>ownNativeControllerRender(raw));
  assert.throws(()=>{owned.observation.actors[0]!.socketWorld[12]=654;},TypeError);
 }return{frames:frames.length,actorsPerFrame:32,frozenNodes,repeatedAdmissions:frames.length*1000,completeOriginalEquality:true,legacyCopyMutable:true,crossProcessOwnershipAbsent:true};
}},
{id:'frozen-forged-late-negative-fields-and-identity-do-not-replace-accepted-payload',run(){const frame=frames.at(-1)!,raw=frame.payload.controller,decoder=new NativeRenderDecoder(),encoder=new NativeRenderEncoder();decoder.apply(encoder.encode(frame.payload));const stable=decoder.payload!;let rejected=0;
 for(let actor=0;actor<32;actor++)for(let bone=0;bone<16;bone++){
  for(const field of ['matrix','rotation','weight','pin'] as const){const bad=structuredClone(raw),a=bad.observation.actors[actor],key=Object.keys(a.boneWorlds)[bone];
   if(field==='matrix')a.boneWorlds[key][0]=NaN;if(field==='rotation')a.poses[key].rotation=[0,0,0,0];if(field==='weight')a.deformation.morphWeights[Object.keys(a.deformation.morphWeights)[0]]=2;if(field==='pin')a.deformation.morphBaseHash='a'.repeat(64);
   Object.freeze(bad);assert.throws(()=>old.copyNativeControllerRender(bad));assert.throws(()=>copyNativeControllerRender(bad));assert.throws(()=>ownNativeControllerRender(bad));
   assert.throws(()=>decoder.apply({...encoder.encode(frame.payload)!,controller:bad}));assert.equal(decoder.payload,stable);rejected++;
  }
 }
 for(const identity of [{session:'session:wrong',revision:raw.observation.revision,tick:raw.observation.tick},{session:raw.observation.session,revision:'wrong',tick:raw.observation.tick},{session:raw.observation.session,revision:raw.observation.revision,tick:raw.observation.tick+1}]){
  assert.throws(()=>decoder.apply({...encoder.encode(frame.payload)!,controller:ownNativeControllerRender(raw)},identity));assert.equal(decoder.payload,stable);rejected++;
 }
 const fake={...ownNativeControllerRender(raw),extra:true};Object.freeze(fake);assert.throws(()=>ownNativeControllerRender(fake));rejected++;
 return{rejected,oldPayloadRetained:true,frozenIsNotOwnership:true,identityChecksAfterFastPath:true};
}}],['scripts/engine/check-r15-studio-controller-ownership.ts',original,'studio/resource-validation/native-animation-pose.ts','studio/presentation/native-render-bridge.ts','studio/electron/renderer/webgl-controller-model-resource.ts','docs/design/R15-STUDIO-CONTROLLER-OWNERSHIP-CONTRACT.json',baselinePath,source,frozenPose,referencePath,reference.cases[0].details.path,...snapshots],()=>[oracle]);
