import {withFrameCapture} from './frame-archive.mjs';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {buildSync} from 'esbuild';
import {createSelectedRenderAnimationFixture} from './selected-render-animation-fixture.ts';
import {captureSelectedViewportGpuPass} from '../fixtures/selected-viewport-gpu-pass-profile.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {verifiedRustRegression} from '../r10/architecture-rust-regression.ts';
import {referenceMachine} from './reference-machine.ts';
import contract from '../../docs/design/R15-RENDER-ANIMATION-CONTRACT.json' with {type:'json'};
import {runEngineGate} from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-studio-gpu-pass-after',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-gpu-pass-after/run-'));
const files:string[]=[];
const raw=(name:string,value:unknown)=>{const path=join(output,name+'.json');
  writeFileSync(path,JSON.stringify(value,null,2)+'\n');files.push(path);return path;};
const deps=buildSync({entryPoints:['scripts/engine/selected-render-animation-fixture.ts',
  'scripts/fixtures/selected-viewport-gpu-pass-profile.ts','studio/electron/renderer/EngineViewport.tsx',
  'studio/workspace/project-session-service.ts'],bundle:true,packages:'external',platform:'node',
  write:false,metafile:true,outdir:'unused-studio-frames',logLevel:'silent'});
const percentile=(values:number[],p:number)=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1]!;
await runEngineGate('R15','r15-render-animation/1','studio-gpu-pass-after','CURRENT_BASIC2_FULL_TOPOLOGY_GPU_MEASUREMENT_NOT_PARENT_QUALIFICATION',[{
  id:'actual-production-react-default-viewport-full512_32x4-120warm600raf-handler-samples-three-repetitions',
  async run(){
    files.push(verifiedRustRegression().report);
    const hardware=referenceMachine();raw('hardware',hardware);
    assert.equal(hardware.id,contract.budgets.referenceMachineId);
    const measurements: Record<string, unknown>[] = [];
    for(let repetition=0;repetition<3;repetition++){
      const destination=join(output,'rep-'+repetition);mkdirSync(destination);
      const repRaw=(name:string,value:unknown)=>{const path=join(destination,name+'.json');
        writeFileSync(path,JSON.stringify(value,null,2)+'\n');files.push(path);return path;};
      const fixture=createSelectedRenderAnimationFixture(destination);files.push(...fixture.files);
      await withFrameCapture(destination,files,async (snapshots:string[],record:(name:string,json:string)=>void)=>{
        const session=await NativeProjectSession.open(fixture.root,resolve('target/release/game-runtime.exe'),{render:true});
        try{
          for(let tick=1;tick<=720;tick++){
            assert.equal((await session.advance([[]])).failure,null);
            const snapshot=session.renderSnapshot(1,tick)!;
            assert.equal(snapshot.payload.drawables.length,640);
            assert.equal(snapshot.payload.drawables.filter(d=>d.animation?.schemaVersion==='1.9.0').length,128);
            record('sdk-'+tick+'.json',JSON.stringify(snapshot,null,2)+'\n');
          }
        }finally{await session.close();}
        const studio=await captureSelectedViewportGpuPass(destination,fixture,snapshots,files,repRaw,'game',false,true);
        assert.equal(studio.samples.length,720);assert(studio.frameRows.length>=720);
        assert.equal(studio.animationReads,4);assert.equal(studio.modelReads,4);assert.equal(studio.textReads,4);
        assert.equal(studio.animationActive,0);assert.equal(studio.activeTasks,0);assert.equal(studio.release.owned,0);
        assert.deepEqual(studio.stable.before,studio.stable.after);
        const instances=studio.stable.instanceAfter;
        assert(instances&&instances.instancedCalls>0&&instances.residentBuffers>0&&instances.residentBuffers<=64);
        assert(instances.residentGpuBytes+instances.residentCpuBytesEstimate<=16*1024*1024);
        assert.equal(instances.uploadedBytes,studio.stable.instanceBefore.uploadedBytes);
        assert.equal(instances.allocations,studio.stable.instanceBefore.allocations);
        assert(instances.shadow&&instances.shadow.instancedCalls>0&&instances.shadow.residentBuffers>0);
        assert(instances.shadow.residentGpuBytes+instances.shadow.residentCpuBytesEstimate<=16*1024*1024);
        assert.equal(instances.shadow.uploadedBytes,studio.stable.instanceBefore.shadow.uploadedBytes);
        assert.equal(instances.shadow.allocations,studio.stable.instanceBefore.shadow.allocations);
        const rows=studio.frameRows.slice(120,720);assert.equal(rows.length,600);
        assert(rows.every((row:any)=>Number.isFinite(row.handlerMs)&&row.handlerMs>=0&&Number.isFinite(row.at)));
        const final=studio.stable.animationAfter;
        assert.equal(final.cadence.residentActors,32);assert.equal(final.cadence.pendingActors,0);
        assert(final.gpu.batchReadbacks>0&&final.gpu.batchValidatedOutputs>=final.gpu.batchReadbacks);
        assert(final.gpu.residentStagingGpuBytes>0&&final.gpu.residentStagingGpuBytes<=16*1024*1024);
        assert(final.gpu.residentGpuPayloadBytes>=final.gpu.residentStagingGpuBytes);
        const timing=studio.gpuPassTimes;assert(timing&&timing.samples.length>=720&&timing.samples.length<=4096);
        assert.equal(timing.pending,0);assert.equal(timing.active,false);assert.equal(timing.created,timing.deleted);
        const gpuRows=timing.samples.slice(120,720);assert.equal(gpuRows.length,600);
        assert(gpuRows.every((sample:any)=>sample.submissions>0&&Number.isFinite(sample.nanoseconds)&&sample.nanoseconds>=0));
        assert(gpuRows.some((sample:any)=>sample.nanoseconds>0),'All-zero nonempty timer cannot qualify');
        for(let i=1;i<gpuRows.length;i++)assert.equal(gpuRows[i].frame,gpuRows[i-1].frame+1);
        repRaw('gpu-timing',timing);
        const gpuValues=gpuRows.map((sample:any)=>sample.milliseconds);
        const handlers=rows.map((row:any)=>row.handlerMs);
        const gaps=rows.slice(1).map((row:any,i:number)=>row.at-rows[i].at);
        const row={repetition,authoritativeSourceTicks:720,actualCompletedViewportFrames:studio.frameRows.length,
          warmFrames:120,measuredFrames:600,frameHandlerP95Ms:percentile(handlers,.95),
          frameHandlerP99Ms:percentile(handlers,.99),rafTimestampGapP95Ms:percentile(gaps,.95),
          observationP95Ms:percentile(rows.map((row:any)=>row.observerMs),.95),
          instrumentedCpuHandlerBudget:'NOT_QUALIFIED_OPT_IN_GPU_QUERY',mainGpuP95Ms:percentile(gpuValues,.95),mainGpuBudget:percentile(gpuValues,.95)<=contract.budgets.gpuMainPassP95Ms?'PASS':'FAIL',positiveGpuSamples:gpuRows.filter((sample:any)=>sample.nanoseconds>0).length,gpuWarmSamples:120,gpuMeasuredSamples:600,
          finalAnimationWork:final,ownedGpuObjectsAfterUnmount:studio.release.owned,
          primitiveInstanceWork:instances,
          scope:'Actual ordinary EngineViewport with production React; GPU timer brackets ordinary main3D draws; CPU handler includes opt-in queries and is not CPU qualification; synchronous GPU bounds readback remains, excludes IPC/parser/asset workers. Single current DTO streamed to each host; not the entire Studio application or OS scanout.',
          gpuTimestamps:'ACTUAL_MAIN3D_TIME_ELAPSED_AFTER_LIGHTS_BEFORE_OVERLAY_NOT_TOTALGPU',wholeAppRss:'NOT_MEASURED',inputToPixel:'NOT_RUN',
          controller3AndTick480Restore:'NOT_IMPLEMENTED_IN_THIS_BASIC2_JOURNEY',parentQualification:'NOT_RUN'};
        repRaw('measurement',row);measurements.push(row);
      });
    }
    return {measurements,baselineExecution:'MEASUREMENTS_RECORDED_BUDGET_FAILURES_REMAIN_VISIBLE',
      targetQualification:'NOT_RUN'};
  }
}], [...nativeRuntimeEvidenceSources(),...Object.keys(deps.metafile!.inputs),
  'scripts/engine/check-r15-studio-gpu-pass-after.ts','scripts/engine/reference-machine.ts',
  'docs/design/R15-RENDER-ANIMATION-CONTRACT.json',
  'docs/design/R15-STUDIO-PRIMITIVE-INSTANCING-CONTRACT.json',
  'docs/design/R15-STUDIO-SHADOW-INSTANCING-CONTRACT.json','docs/design/R15-STUDIO-GPU-PASS-TIMING-CONTRACT.json',
  'target/release/game-runtime.exe','target/debug/ai-game-player.exe'],()=>files);
