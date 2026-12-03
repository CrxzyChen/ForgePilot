import assert from 'node:assert/strict';
import {ControllerFrameBoundsCache} from '../../studio/electron/renderer/controller-frame-bounds-cache.ts';
import {NativeControllerBounds} from '../../studio/animation/native-controller-bounds.ts';
import {NativeControllerPalettePlan} from '../../studio/animation/native-controller-palette.ts';
import {compileNativeControllerMorphGpuInput,nativeControllerMorphGpuPart} from '../../studio/animation/native-controller-morph-gpu.ts';
import {controllerProjectEvidence} from './controller-project-evidence.ts';
import {runEngineGate} from './evidence.ts';
const actual=controllerProjectEvidence('artifacts/engine-functional/R15/controller-project-admission/run-H94lNr/result.json'),skins=actual.source.skins;
const pins={poseSourceHash:actual.journey.catalog.poseSourceHash,constraintHash:actual.journey.catalog.constraintHash,morphHash:actual.journey.catalog.morphHash,baseHash:actual.journey.catalog.baseHash,targetIds:['morph:lift','morph:spread'] as [string,string]},actors=actual.controller.runtimeSource.bindings.map((b:any)=>b.id);
const plan=new NativeControllerPalettePlan(skins,actors,pins);
const morph=compileNativeControllerMorphGpuInput({version:'native-controller-morph/1',baseSourceHash:'a'.repeat(64),cornerIds:Array.from({length:1536},(_,i)=>'vertex:c'+i),targets:[{id:'morph:lift',name:'Lift',defaultWeight:0,deltas:[{vertexId:'vertex:c0',position:[1,2,3]}]},{id:'morph:spread',name:'Spread',defaultWeight:0,deltas:[]}]},'b'.repeat(64),'a'.repeat(64));
const vertices=new Uint8Array(384*128),view=new DataView(vertices.buffer);
for(let i=0;i<384;i++){for(const[slot,value]of [[0,Math.sin(i)],[1,i*.01],[2,Math.cos(i)],[3,1],[20,1]])view.setFloat32(i*128+slot*4,value,true);view.setUint32(i*128+64,i%16,true);}
const cold=()=>new NativeControllerBounds(vertices,nativeControllerMorphGpuPart(morph,0,384));
await runEngineGate('R15','r15-render-animation/1','controller-frame-bounds-reuse','OWNED_ACTUAL_PALETTE_FRAME_EXACT_ORIGINAL_BOUND_EQUIVALENCE_NOT_PARENT_PERFORMANCE',[
 {id:'ten-actual32actor-four-skin-frames-private-bounds-reuse-mutation-isolation-invalidation-pressure-and-foreign-rejection',run(){
  const parts=Array.from({length:4},cold),cache=new ControllerFrameBoundsCache();let comparisons=0,computed=0,reused=0;
  for(const sample of actual.journey.samples){
   const frame=plan.prepare(sample.actors,sample.tick);cache.begin();
   for(let part=0;part<4;part++)for(const actor of actors){const original=parts[part].transformed(frame.packedPalette(actor,skins[part].id)),fresh=cache.transformed(parts[part],frame,actor,skins[part].id);assert.deepEqual(fresh.bounds,original.bounds);assert(Number.isSafeInteger(fresh.jointCornerTransforms)&&fresh.jointCornerTransforms>=0&&fresh.jointCornerTransforms<=original.jointCornerTransforms);computed+=fresh.jointCornerTransforms;comparisons++;(fresh.bounds.min as number[])[0]=999999;(fresh.bounds.max as number[])[0]=-999999;}
   assert.equal(cache.report().prepared,128);assert.equal(cache.report().entries,128);assert(cache.report().retainedBytesEstimate<=128*1024);
   cache.begin();for(let part=0;part<4;part++)for(const actor of actors){const original=parts[part].transformed(frame.packedPalette(actor,skins[part].id)),hit=cache.transformed(parts[part],frame,actor,skins[part].id);assert.deepEqual(hit.bounds,original.bounds);assert.equal(hit.jointCornerTransforms,0);(hit.bounds.min as number[])[0]=999999;comparisons++;reused++;}
   assert.equal(cache.report().prepared,0);assert.equal(cache.report().reused,128);
  }
  const sample=actual.journey.samples[0],frame=plan.prepare(sample.actors,sample.tick);cache.clear();cache.begin();
  for(let part=0;part<4;part++)for(const actor of actors)cache.transformed(parts[part],frame,actor,skins[part].id);
  const extra=cold();assert.deepEqual(cache.transformed(extra,frame,actors[0],skins[0].id),extra.transformed(frame.packedPalette(actors[0],skins[0].id)));assert.equal(cache.report().entries,128);assert.equal(cache.report().prepared,129);
  let rejected=0;for(const run of [()=>cache.transformed(parts[0],{...frame},actors[0],skins[0].id),()=>cache.transformed(Object.freeze({}) as any,frame,actors[0],skins[0].id),()=>cache.transformed(parts[0],frame,'animation-instance:foreign',skins[0].id),()=>cache.transformed(parts[0],frame,actors[0],'skin:foreign')]){assert.throws(run);rejected++;}
  const before=cache.transformed(parts[0],frame,actors[0],skins[0].id).bounds;
  const changed=structuredClone(skins);changed.forEach((s:any,i:number)=>s.bindings[0].inverseBindMatrix[12]+=i+1);
  const largePlan=new NativeControllerPalettePlan(changed,actors,pins),large=largePlan.prepare(sample.actors,sample.tick);assert.equal(large.report().bytes,128*1024);
  assert.deepEqual(cache.transformed(parts[0],large,actors[0],skins[0].id),parts[0].transformed(large.packedPalette(actors[0],skins[0].id)));assert.equal(cache.report().entries,0);assert.equal(cache.report().retainedBytesEstimate,0);
  const replaced=plan.prepare(sample.actors,sample.tick);cache.begin();assert.deepEqual(cache.transformed(parts[0],replaced,actors[0],skins[0].id).bounds,before);assert.equal(cache.report().prepared,1);assert.equal(cache.report().reused,0);
  cache.clear();assert.equal(cache.report().entries,0);assert.equal(cache.report().retainedBytesEstimate,0);
  assert.equal(comparisons,2560);assert.equal(reused,1280);
  // N08-BOUNDS-JOINT-REUSE: count executed corners, including exact joint hits.
  // The original complete-bound/error/ownership assertions are frozen there.
  assert.equal(computed,34880);
  return{comparisons,sourceFrames:10,actors:32,skins:4,computedJointCorners:computed,reusedBounds:reused,foreignRejections:rejected,capacity128And129Verified:true,framePayloadBudgetVerified:true,callerMutationIsolated:true,afterClearBytes:0,scope:'Actual owned palette frames and original conservative-bound oracle. Normal cull/device/pixels and completeCPU performance require separate evidence.'};
 }}
],['scripts/engine/check-r15-controller-frame-bounds-reuse.ts','studio/electron/renderer/controller-frame-bounds-cache.ts','studio/electron/renderer/webgl-controller-model-resource.ts','studio/animation/native-controller-bounds.ts','studio/animation/native-controller-palette.ts','studio/animation/native-controller-morph-gpu.ts','studio/engine-math/animation-math.ts','docs/design/R15-CONTROLLER-FRAME-BOUNDS-REUSE-CONTRACT.json',...actual.files]);
