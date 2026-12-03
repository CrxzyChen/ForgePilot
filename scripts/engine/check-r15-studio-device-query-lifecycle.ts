import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {buildSync} from 'esbuild';
import {captureSelectedViewportDeviceQueryLifecycle} from '../fixtures/selected-viewport-device-query-lifecycle.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {verifiedRustRegression} from '../r10/architecture-rust-regression.ts';
import {runEngineGate} from './evidence.ts';
import {readRgbaCapture} from '../fixtures/read-rgba-capture.ts';
// Same full topology; shortened diagnostic only, never the600-frame target.
mkdirSync('artifacts/engine-functional/r15-studio-device-query-lifecycle',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-device-query-lifecycle/run-'));
const before='artifacts/engine-functional/r15-studio-frame-before/run-9OMFg2/rep-0';
const sdk=JSON.parse(readFileSync(join(before,'sdk-150.json'),'utf8'));
const source='artifacts/engine-functional/R15/studio-frame-before/run-3mYmGr/result.json';
const prior=JSON.parse(readFileSync(source,'utf8'));
const manifestPath=Object.keys(prior.artifactHashes).find(path=>path.replaceAll('\\','/').endsWith('scripts/runtime.json'))!;
const root=resolve(manifestPath,'../..');
const snapshots=Array.from({length:9},(_,i)=>join(before,'sdk-'+(150+i)+'.json'));
const files:string[]=[source,...snapshots];
const raw=(name:string,value:unknown)=>{const path=join(output,name+'.json');
  writeFileSync(path,JSON.stringify(value,null,2)+'\n');files.push(path);return path;};
const deps=buildSync({entryPoints:['scripts/fixtures/selected-viewport-device-query-lifecycle.ts',
  'studio/electron/renderer/EngineViewport.tsx'],bundle:true,packages:'external',platform:'node',
  write:false,metafile:true,outdir:'unused-frame-diagnostic',logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','studio-device-query-lifecycle',
  'ACTUAL_SCENE_POINTER_DEVICE_LIFECYCLE_NOT_PARENT_ACCEPTANCE',[{
  id:'same-full512_32x4-nine-current-walk-ticks-debug-profiler-progress',
  async run(){
    files.push(verifiedRustRegression().report);assert.equal(sdk.payload.drawables.length,640);
    const result=await captureSelectedViewportDeviceQueryLifecycle(output,{root},snapshots,files,raw,'scene',false,true);
    assert.equal(result.samples.length,9);assert(result.frameRows.length>=9);
    assert.equal(result.release.owned,0);
    files.push(join(output,'frame-progress.ndjson'),join(output,'studio-final.png'));
    const lifecycle=result.projectionLifecycle;assert(lifecycle);assert.equal(lifecycle.stages.length,7);
    assert.deepEqual(lifecycle.stages.map((row:any)=>row.name),['scene-initial','scene-warm','scene-resize','scene-resize-return','game-pointer','scene-return','scene-device-restored']);
    for(const row of lifecycle.stages.filter((row:any)=>row.pick.mode==='scene'))assert.equal(row.pick.actual,row.pick.expected);
    assert.equal(lifecycle.stages[2].pick.width,640);assert.equal(lifecycle.stages[2].pick.height,360);
    const initial=lifecycle.stages[0],warm=lifecycle.stages[1],restored=lifecycle.stages[6];
    assert.equal(warm.work.buffers,initial.work.buffers);assert.equal(warm.work.uploads,initial.work.uploads);
    assert(restored.work.buffers>lifecycle.stages[5].work.buffers,'Actual device did not reallocate');
    assert(restored.cpuPhases.some((row:any)=>row.work.bounds_projection_entries>0));
    assert(lifecycle.queryDevice.before.pending>0);assert.equal(lifecycle.queryDevice.afterRestoreOwnedQueries,0);assert.equal(result.modelReads,4);assert.equal(result.animationReads,4);assert.equal(result.textReads,4);
    files.push(join(output,'studio-device-restored.png'));
    const beforePixels=readRgbaCapture(join(output,'studio-final.png')),
      afterPixels=readRgbaCapture(join(output,'studio-device-restored.png'));
    assert.equal(beforePixels.width,1280);assert.equal(beforePixels.height,720);
    assert.equal(afterPixels.width,1280);assert.equal(afterPixels.height,720);
    let squared=0,largePixels=0;
    for(let p=0;p<1280*720;p++){
      let large=false;
      for(let c=0;c<3;c++){const delta=beforePixels.pixels[p*4+c]!-afterPixels.pixels[p*4+c]!;
        squared+=delta*delta;if(Math.abs(delta)>32)large=true;}
      if(large)largePixels++;
    }
    const restoredRmse=Math.sqrt(squared/(1280*720*3)),largeErrorFraction=largePixels/(1280*720);
    assert(restoredRmse<=8);assert(largeErrorFraction<=.02);
    return {lifecycle,sourceTicks:9,fullTopology:640,actualModelAndAnimationReads:4,actualCpuSourceReads:4,ownedGpuObjectsAfterUnmount:result.release.owned,
      restoredRmse,largeErrorFraction,
      frameRows:result.frameRows,scope:'Full topology,9 source ticks, no warm600-frame qualification'};
  }
}], [...nativeRuntimeEvidenceSources(),...Object.keys(deps.metafile!.inputs),
  'scripts/engine/check-r15-studio-device-query-lifecycle.ts','scripts/fixtures/read-rgba-capture.ts',source,...snapshots],()=>files);
