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
await runEngineGate('R15','r15-render-animation/1','studio-playback-palette',
  'ACTUAL_SOURCE_PURE_PREPARATION_SLICE_NOT_GPU_ACCEPTANCE',[{
  id:'original16bone-matrices-independent-clocks-versions-errors-copy-pressure-and-disabled',run(){
    assert.equal(source.skeletons[0].bones.length,16);assert.equal(source.skins.length,4);
    const unadmitted=parseAnimationSource(text),cache=new SelectedFramePaletteCache(),clips=new AnimationFrameCache();
    assert.throws(()=>cache.playbackPalette(unadmitted,binding.sourceHash,skin,state,150),/NOT_ADMITTED/);
    admitSelectedPaletteSource(source);assert(Object.isFrozen(source.skins[0].bindings[0].inverseBindMatrix));
    assert.throws(()=>{source.skins[0].bindMatrix[0]=999});
    const reference=original(),first=cache.playbackPalette(source,binding.sourceHash,skin,state,150,clips);
    assert.deepEqual(first,reference);
    for(let actor=0;actor<32;actor++){
      const independent={...state,instanceId:'animation-instance:independent-'+actor,
        anchorTick:state.anchorTick+1,positionTick:1};
      assert.deepEqual(cache.playbackPalette(source,binding.sourceHash,skin,independent,150,clips),original(source,independent));
    }
    assert.equal(cache.report().prepared,1);assert.equal(cache.report().reused,32);
    const bone=first.keys().next().value!;first.get(bone)![12]=999;first.clear();
    assert.deepEqual(cache.playbackPalette(source,binding.sourceHash,skin,state,150),reference);
    const half={...state,speed:{numerator:1,denominator:2}};
    assert.deepEqual(cache.playbackPalette(source,binding.sourceHash,skin,half,180),reference);
    const clip=source.clips.find(c=>c.id===state.clipId)!;
    const looped={...state,anchorTick:0,positionTick:clip.durationTicks+30,playing:false};
    assert.deepEqual(cache.playbackPalette(source,binding.sourceHash,skin,looped,0),original(source,looped,0));
    assert.equal(cache.report().prepared,1);
    const clamped={...looped,loop:false};
    assert.deepEqual(cache.playbackPalette(source,binding.sourceHash,skin,clamped,0),original(source,clamped,0));
    const otherClip={...state,clipId:source.clips.find(c=>c.id!==state.clipId)!.id};
    assert.deepEqual(cache.playbackPalette(source,binding.sourceHash,skin,otherClip,150),original(source,otherClip));
    const next=parseAnimationSource(text);admitSelectedPaletteSource(next);
    assert.deepEqual(cache.playbackPalette(next,binding.sourceHash,skin,state,150),reference);
    assert.deepEqual(cache.playbackPalette(source,binding.sourceHash,source.skins[1].id,state,150),original(source,state,150,source.skins[1].id));
    assert.throws(()=>cache.playbackPalette(source,binding.sourceHash,skin,{...state,animationId:'animation:unknown'},150));
    assert.throws(()=>cache.playbackPalette(source,binding.sourceHash,skin,{...state,clipId:'clip:unknown'},150));
    assert.throws(()=>cache.playbackPalette(source,binding.sourceHash,skin,{...state,anchorTick:151},150));
    assert.throws(()=>cache.playbackPalette(source,binding.sourceHash,skin,{...state,speed:{numerator:Number.MAX_SAFE_INTEGER,denominator:1}},150));
    assert.throws(()=>cache.playbackPalette(source,binding.sourceHash,'skin:unknown',state,150));
    const malformed=parseAnimationSource(text);malformed.skins[0].bindMatrix[0]=NaN;admitSelectedPaletteSource(malformed);
    assert.throws(()=>cache.playbackPalette(malformed,binding.sourceHash,malformed.skins[0].id,state,150));
    for(let position=1;position<=300;position++){
      const different={...state,anchorTick:0,positionTick:position/1000,playing:false};
      assert.deepEqual(cache.playbackPalette(source,binding.sourceHash,skin,different,0),original(source,different,0));
    }
    assert.equal(cache.report().entries,256);assert(cache.report().retainedBytesEstimate<=8*1024*1024);
    const disabled=new SelectedFramePaletteCache(false);
    for(let i=0;i<2;i++)assert.deepEqual(disabled.playbackPalette(source,binding.sourceHash,skin,state,150),reference);
    assert.equal(disabled.report().prepared,2);assert.equal(disabled.report().reused,0);assert.equal(disabled.report().entries,0);
    const newFrame=new SelectedFramePaletteCache();assert.deepEqual(newFrame.playbackPalette(source,binding.sourceHash,skin,state,150),reference);
    assert.equal(newFrame.report().prepared,1);assert.equal(newFrame.report().reused,0);
    return{sourceBones:16,skins:4,independentEquivalentClocks:32,pressureRows:256,
      work:cache.report(),scope:'Original source pure preparation; physical source hash checked, not a GPU/performance or parent acceptance'};
  }
},{id:'independent-idle-poses-exact-numeric-sharing-and-pressure',run(){
    const idlePath='artifacts/engine-functional/r15-studio-frame-before/run-9OMFg2/rep-0/sdk-40.json';
    const idle=JSON.parse(readFileSync(idlePath,'utf8'));
    const bindings=idle.payload.drawables.filter((row:any)=>row.animation).map((row:any)=>row.animation);
    assert.equal(bindings.length,128);
    const cache=new SelectedFramePaletteCache();
    for(const b of bindings){
      assert.equal(b.state.clipId,'clip:idle');
      assert.deepEqual(cache.playbackPalette(source,b.sourceHash,b.skinId,b.state,40),
        original(source,b.state,40,b.skinId));
    }
    assert.equal(cache.report().prepared,4);assert.equal(cache.report().poseRows,4);
    assert.equal(cache.report().poseHits,124);assert.equal(cache.report().entries,128);
    const b=bindings[0];
    for(let i=0;i<300;i++){
      const t={...b.state,playing:false,loop:false,positionTick:i/1000};
      assert.deepEqual(cache.playbackPalette(source,b.sourceHash,b.skinId,t,40),original(source,t,40,b.skinId));
    }
    assert.equal(cache.report().prepared,4);assert.equal(cache.report().entries,256);
    assert.equal(cache.report().poseRows,4);assert(cache.report().retainedBytesEstimate<=8*1024*1024);
    // Actual sampler preserves signed zero at STEP endpoints; equality must too.
    const zero=parseAnimationSource(text),zclip=zero.clips.find(c=>c.id==='clip:idle')!;
    const track=zclip.tracks.find(t=>t.path==='translation')!;
    track.interpolation='STEP';track.keys[0].value[0]=-0;track.keys[1].value[0]=0;
    admitSelectedPaletteSource(zero);
    const zcache=new SelectedFramePaletteCache(),zstate={...b.state,loop:false,playing:false,positionTick:0};
    for(const positionTick of [0,zclip.durationTicks]){
      const t={...zstate,positionTick};
      assert.deepEqual(zcache.playbackPalette(zero,b.sourceHash,b.skinId,t,40),original(zero,t,40,b.skinId));
    }
    assert.equal(zcache.report().prepared,2);assert.equal(zcache.report().poseHits,0);
    return{actualIndependentIdleDrawables:128,skins:4,pressureCalls:300,work:cache.report(),signedZero:zcache.report()};
  }
}], [sourcePath,snapshotPath,origin,'scripts/engine/check-r15-studio-playback-palette.ts',
  'artifacts/engine-functional/r15-studio-frame-before/run-9OMFg2/rep-0/sdk-40.json',
  'studio/electron/renderer/selected-frame-palette-cache.ts','studio/animation/animation-frame-cache.ts',
  'studio/animation/animation-skinning.ts','studio/animation/animation-instance-sampling.ts',
  'studio/animation/animation-sampler.ts','studio/engine-math/animation-math.ts',
  'docs/design/R15-SELECTED-STUDIO-PLAYBACK-PALETTE-CONTRACT.json',
  'docs/design/R15-SELECTED-STUDIO-POSE-PALETTE-CONTRACT.json']);
