import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {parseAnimationSource} from '../../studio/resource-validation/animation-source.ts';
import {animationSkinPalette} from '../../studio/animation/animation-skinning.ts';
import {sampleAnimationInstance} from '../../studio/animation/animation-instance-sampling.ts';
import {AnimationFrameCache} from '../../studio/animation/animation-frame-cache.ts';
import {SelectedFramePaletteCache,admitSelectedPaletteSource} from '../../studio/electron/renderer/selected-frame-palette-cache.ts';
import type {AnimationInstance} from '../../studio/contracts/animation-bindings.ts';
import {hashFile,runEngineGate} from './evidence.ts';
const origin='artifacts/engine-functional/R15/studio-frame-before/run-3mYmGr/result.json';
const prior=JSON.parse(readFileSync(origin,'utf8'));
const manifest=Object.keys(prior.artifactHashes).find(path=>path.replaceAll('\\','/').endsWith('/scripts/runtime.json'))!;
const root=resolve(manifest,'../..');
const sourcePath=join(root,'animations/source.animation.json');
const snapshotPath='artifacts/engine-functional/r15-studio-frame-before/run-9OMFg2/rep-0/sdk-150.json';
const snapshot=JSON.parse(readFileSync(snapshotPath,'utf8'));
const binding=snapshot.payload.drawables.find((row:any)=>row.animation)?.animation;
const text=readFileSync(sourcePath,'utf8');assert.equal(hashFile(sourcePath),binding.sourceHash);
const source=parseAnimationSource(text),skin=binding.skinId,state=binding.state as AnimationInstance;
const original=(s=source,t=state,tick=150,id=skin)=>animationSkinPalette(s,id,
  new Map(sampleAnimationInstance(s,t,tick).poses.map(p=>[p.id,p.pose])));
admitSelectedPaletteSource(source);
const ids=(id=skin)=>source.skins.find(s=>s.id===id)!.bindings.map(b=>b.boneId);
const originalBytes=(t=state,tick=150,id=skin,bones:readonly string[]=ids(id))=>
  new Uint8Array(new Float32Array(bones.flatMap(b=>original(source,t,tick,id).get(b)!)).buffer);
await runEngineGate('R15','r15-render-animation/1','studio-packed-palette','ACTUAL_SOURCE_PURE_PACKING_NOT_GPU_ACCEPTANCE',[{
 id:'full128-walk-and-independent-idle-exact-original-float32-and-detached-data',run(){
   const observations=[];
   for(const tick of [40,150]){
     const snapshotFile='artifacts/engine-functional/r15-studio-frame-before/run-9OMFg2/rep-0/sdk-'+tick+'.json';
     const snapshot=JSON.parse(readFileSync(snapshotFile,'utf8')),bindings=snapshot.payload.drawables.filter((d:any)=>d.animation).map((d:any)=>d.animation);
     assert.equal(bindings.length,128);const cache=new SelectedFramePaletteCache();
     for(const b of bindings)assert.deepEqual(cache.playbackPackedPalette(source,b.sourceHash,b.skinId,b.state,tick,ids(b.skinId)),originalBytes(b.state,tick,b.skinId));
     assert.equal(cache.report().packedPrepared,4);assert.equal(cache.report().packedReused,124);assert.equal(cache.report().packedRows,4);
     const b=bindings[0],bones=ids(b.skinId),bytes=cache.playbackPackedPalette(source,b.sourceHash,b.skinId,b.state,tick,bones);bytes.fill(255);
     const mutable=cache.playbackPalette(source,b.sourceHash,b.skinId,b.state,tick);mutable.get(bones[0])![12]=999;mutable.clear();
     assert.deepEqual(cache.playbackPackedPalette(source,b.sourceHash,b.skinId,b.state,tick,bones),originalBytes(b.state,tick,b.skinId));
     observations.push({tick,source:snapshotFile,work:cache.report()});
   }
   return{actualDrawablesPerState:128,states:['independentIdle','walk'],observations,scope:'Original sampler/skinning Float32 bytes; not GPU validation'};
 }
},{id:'incoming-id-order-palette-clock-source-negative-pressure-disabled-and-new-frame',run(){
  const cache=new SelectedFramePaletteCache(),bones=ids();
  assert.deepEqual(cache.playbackPackedPalette(source,binding.sourceHash,skin,state,150,bones),originalBytes());
  bones.reverse();assert.deepEqual(cache.playbackPackedPalette(source,binding.sourceHash,skin,state,150,bones),originalBytes(state,150,skin,bones));
  assert.deepEqual(cache.playbackPackedPalette(source,binding.sourceHash,skin,state,151,bones),originalBytes(state,151,skin,bones));
  const next=parseAnimationSource(text);admitSelectedPaletteSource(next);const nextBytes=new Uint8Array(new Float32Array(bones.flatMap(b=>original(next,state,150,skin).get(b)!)).buffer);
  assert.deepEqual(cache.playbackPackedPalette(next,binding.sourceHash,skin,state,150,bones),nextBytes);
  for(const bad of [[],['bone:unknown'],Array(16385).fill(bones[0])])assert.throws(()=>cache.playbackPackedPalette(source,binding.sourceHash,skin,state,150,bad));
  assert.throws(()=>cache.playbackPackedPalette(source,binding.sourceHash,skin,{...state,anchorTick:151},150,bones));
  assert.throws(()=>cache.playbackPackedPalette(source,binding.sourceHash,skin,{...state,clipId:'clip:unknown'},150,bones));
  assert.throws(()=>cache.playbackPackedPalette(source,binding.sourceHash,skin,{...state,animationId:'animation:unknown'},150,bones));
  assert.throws(()=>cache.playbackPackedPalette(parseAnimationSource(text),binding.sourceHash,skin,state,150,bones),/NOT_ADMITTED/);
  const pressure=new SelectedFramePaletteCache(),ordered=ids();
  for(let i=0;i<300;i++){const part=i<256?[ordered[i%16],ordered[Math.floor(i/16)]]:[ordered[0],ordered[1],ordered[i%16]];
    assert.deepEqual(pressure.playbackPackedPalette(source,binding.sourceHash,skin,state,150,part),originalBytes(state,150,skin,part));}
  assert.equal(pressure.report().packedRows,256);assert.equal(pressure.report().packedPrepared,300);assert(pressure.report().packedBytesEstimate<=4*1024*1024);
  const disabled=new SelectedFramePaletteCache(false);for(let i=0;i<2;i++)assert.deepEqual(disabled.playbackPackedPalette(source,binding.sourceHash,skin,state,150,bones),originalBytes(state,150,skin,bones));
  assert.equal(disabled.report().packedPrepared,2);assert.equal(disabled.report().packedRows,0);assert.equal(disabled.report().packedReused,0);
  const newFrame=new SelectedFramePaletteCache();newFrame.playbackPackedPalette(source,binding.sourceHash,skin,state,150,bones);assert.equal(newFrame.report().packedPrepared,1);assert.equal(newFrame.report().packedReused,0);
  return{pressure:pressure.report(),disabled:disabled.report(),work:cache.report(),assertions:'Original bytes under pressure, copies and every current clock/source/ID lookup remains'};
 }
},{id:'packed-byte-pressure-original-result-and-retained-row-reuse',run(){
  const cache=new SelectedFramePaletteCache(),bones=ids(),palette=original();
  for(let i=0;i<4;i++){
    const part=Array(16384).fill(bones[i]),reference=new Uint8Array(new Float32Array(part.flatMap(id=>palette.get(id)!)).buffer);
    assert.deepEqual(cache.playbackPackedPalette(source,binding.sourceHash,skin,state,150,part),reference);
    assert(cache.report().packedBytesEstimate<=4*1024*1024);
  }
  assert(cache.report().packedRows<4);const reused=cache.report().packedReused;
  cache.playbackPackedPalette(source,binding.sourceHash,skin,state,150,Array(16384).fill(bones[0]));assert.equal(cache.report().packedReused,reused+1);
  return{work:cache.report(),individualPackedBytes:1048576,maximumEstimatedBytes:4194304,scope:'Neutral private ordered mapping pressure, not an admitted16384bone game or GPU capability'};
 }
}], [sourcePath,snapshotPath,origin,'scripts/engine/check-r15-studio-packed-palette.ts',
 'artifacts/engine-functional/r15-studio-frame-before/run-9OMFg2/rep-0/sdk-40.json',
 'studio/electron/renderer/selected-frame-palette-cache.ts','studio/animation/animation-frame-cache.ts',
 'studio/animation/animation-skinning.ts','studio/animation/animation-instance-sampling.ts','studio/animation/animation-sampler.ts',
 'studio/engine-math/animation-math.ts','docs/design/R15-STUDIO-PACKED-PALETTE-CONTRACT.json']);
