import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseAnimationSource} from '../../studio/resource-validation/animation-source.ts';
import {sampleAnimationSourceTick,sampleAnimationTrack} from '../../studio/animation/animation-sampler.ts';
import {copyAnimationPose} from '../../studio/animation/animation-pose-copy.ts';
import type {AnimationTrack,AnimationSource} from '../../studio/contracts/animation-source.ts';
import {hashFile,runEngineGate} from './evidence.ts';
const baseline='artifacts/engine-functional/R15/animation-pose-copy-before/run-Mic5Cp/result.json';
const receipt=JSON.parse(readFileSync(baseline,'utf8')),bundle=receipt.cases[0].details.originalBundle;
assert.equal(hashFile(bundle),receipt.cases[0].details.originalBundleSha256);
const original=await import(pathToFileURL(bundle).href);
const before=JSON.parse(readFileSync('artifacts/engine-functional/R15/studio-frame-before/run-3mYmGr/result.json','utf8'));
const manifest=Object.keys(before.artifactHashes).find(path=>path.replaceAll('\\','/').endsWith('/scripts/runtime.json'))!;
const sourcePath=join(resolve(manifest,'../..'),'animations/source.animation.json');
const chainPath='tests/fixtures/animation/analytic-chain.animation.json';
const sources=[parseAnimationSource(readFileSync(sourcePath,'utf8')),parseAnimationSource(readFileSync(chainPath,'utf8'))];
const failure=(fn:()=>unknown)=>{try{fn();return null;}catch(error){const e=error as Error;return{name:e.name,message:e.message};}};
await runEngineGate('R15','r15-render-animation/1','animation-pose-copy','ORIGINAL_EXECUTABLE_NUMERIC_EQUALITY_NOT_PERFORMANCE_ACCEPTANCE',[{
  id:'actual16bone-and-analytic-source-original-samples-copy-isolation-signed-zero-and-errors',run(){
    assert.equal(sources[0].skeletons[0].bones.length,16);
    let comparisons=0;
    for(const source of sources){
      const unchanged=JSON.stringify(source);
      for(const clip of source.clips)for(const time of [0,.125,1,15,30,59.9,60,120.25])for(const loop of [false,true]){
        const current=sampleAnimationSourceTick(source,clip.id,time,loop),prior=original.sampleAnimationSourceTick(source,clip.id,time,loop);
        assert.deepEqual(current,prior);comparisons++;
        for(const row of current.poses){const input=[...source.nodes,...source.skeletons.flatMap(s=>s.bones)].find(p=>p.id===row.id)!;
          assert.notEqual(row.pose.translation,input.pose.translation);assert.notEqual(row.pose.rotation,input.pose.rotation);assert.notEqual(row.pose.scale,input.pose.scale);
          row.pose.translation[0]=999;row.pose.rotation[0]=999;row.pose.scale[0]=999;
        }
        assert.equal(JSON.stringify(source),unchanged);
        assert.deepEqual(sampleAnimationSourceTick(source,clip.id,time,loop),prior);
      }
      for(const time of [-1,NaN,Infinity,Number.MAX_SAFE_INTEGER+1])
        assert.deepEqual(failure(()=>sampleAnimationSourceTick(source,source.clips[0].id,time)),failure(()=>original.sampleAnimationSourceTick(source,source.clips[0].id,time)));
      assert.deepEqual(failure(()=>sampleAnimationSourceTick(source,'clip:unknown',0)),failure(()=>original.sampleAnimationSourceTick(source,'clip:unknown',0)));
    }
    const z=sources[0].skeletons[0].bones[0].pose,detached=copyAnimationPose({...z,translation:[-0,z.translation[1],z.translation[2]]});
    assert(Object.is(detached.translation[0],-0));assert.deepEqual(detached,structuredClone({...z,translation:[-0,z.translation[1],z.translation[2]]}));
    const nativeClone=globalThis.structuredClone;let oldClones=0,newClones=0;
    // The synchronous sampler uses only the one-argument pose copy call.
    try{globalThis.structuredClone=(value)=>{oldClones++;return nativeClone(value);};
      original.sampleAnimationSourceTick(sources[0],sources[0].clips[0].id,1);
      globalThis.structuredClone=(value)=>{newClones++;return nativeClone(value);};
      sampleAnimationSourceTick(sources[0],sources[0].clips[0].id,1);
    }finally{globalThis.structuredClone=nativeClone;}
    assert.equal(sources[0].nodes.length,17);
    assert.equal(oldClones,sources[0].nodes.length+sources[0].skeletons.reduce((sum,s)=>sum+s.bones.length,0));
    assert.equal(newClones,0);
    return{sourceSampleComparisons:comparisons,originalGenericClones:oldClones,currentGenericClones:newClones,scope:'Actual frozen original executable and detached numeric equality, no timing qualification'};
  }
},{id:'all-channel-step-linear-cubic-rotation-and-singular-errors-unchanged',run(){
    let comparisons=0;
    for(const path of ['translation','scale','rotation'] as const)for(const interpolation of ['STEP','LINEAR','CUBICSPLINE'] as const){
      const values=path==='rotation'?[[0,0,0,1],[0,0,1,0]]:[[1,-2,3],[7,4,-1]];
      const tangent=path==='rotation'?[0,.01,0,0]:[.02,-.03,.04];
      const track:AnimationTrack={id:'track:copy-reference',target:{kind:'bone',id:'bone:test'},path,interpolation,
        keys:values.map((value,i)=>({id:'key:'+i,tick:i*60,value:value as AnimationTrack['keys'][number]['value'],
          ...(interpolation==='CUBICSPLINE'?{inTangent:tangent as AnimationTrack['keys'][number]['value'],outTangent:tangent as AnimationTrack['keys'][number]['value']}: {})}))};
      for(const time of [-1,0,.125,15,30,59.9,60,80]){assert.deepEqual(sampleAnimationTrack(track,time),original.sampleAnimationTrack(track,time));comparisons++;}
      const source:AnimationSource={schemaVersion:'1.0.0',animationId:'animation:copy-test',ticksPerSecond:60,nodes:[],
        skeletons:[{id:'skeleton:test',bones:[{id:'bone:test',parentId:null,pose:{translation:[-0,0,0],rotation:[0,0,0,1],scale:[1,1,1]}}]}],skins:[],clips:[{id:'clip:test',durationTicks:60,tracks:[track]}]};
      for(const time of [0,.125,30,60]){assert.deepEqual(sampleAnimationSourceTick(source,'clip:test',time),original.sampleAnimationSourceTick(source,'clip:test',time));comparisons++;}
      assert.deepEqual(failure(()=>sampleAnimationTrack(track,NaN)),failure(()=>original.sampleAnimationTrack(track,NaN)));
    }
    const singular:AnimationTrack={id:'track:singular',target:{kind:'bone',id:'bone:test'},path:'rotation',interpolation:'CUBICSPLINE',
      keys:[{id:'key:a',tick:0,value:[0,0,0,1],inTangent:[0,0,0,0],outTangent:[0,0,0,0]},
        {id:'key:b',tick:60,value:[0,0,0,-1],inTangent:[0,0,0,0],outTangent:[0,0,0,0]}]};
    const error=failure(()=>sampleAnimationTrack(singular,30));assert(error&&error.message.includes('singular'));
    assert.deepEqual(error,failure(()=>original.sampleAnimationTrack(singular,30)));
    return{channelInterpolationComparisons:comparisons,singularRotationRejected:true,scope:'All original interpolation math untouched and exactly compared'};
  }
}], [baseline,bundle,sourcePath,chainPath,'scripts/engine/check-r15-animation-pose-copy.ts',
  'studio/animation/animation-sampler.ts','studio/animation/animation-pose-copy.ts',
  'studio/contracts/animation-source.ts','studio/resource-validation/animation-source.ts',
  'docs/design/R15-ANIMATION-NUMERIC-POSE-COPY-CONTRACT.json']);
