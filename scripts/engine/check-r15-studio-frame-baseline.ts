import {withFrameCapture} from './frame-archive.mjs';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {buildSync} from 'esbuild';
import {createSelectedRenderAnimationFixture} from './selected-render-animation-fixture.ts';
import {captureSelectedViewportFrames} from '../fixtures/selected-viewport-frame-profile.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {verifiedRustRegression} from '../r10/architecture-rust-regression.ts';
import {referenceMachine} from './reference-machine.ts';
import contract from '../../docs/design/R15-RENDER-ANIMATION-CONTRACT.json' with {type:'json'};
import {runEngineGate} from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-studio-frame-before',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-frame-before/run-'));
const files:string[]=[];
const raw=(name:string,value:unknown)=>{const path=join(output,name+'.json');
  writeFileSync(path,JSON.stringify(value,null,2)+'\n');files.push(path);return path;};
const deps=buildSync({entryPoints:['scripts/engine/selected-render-animation-fixture.ts',
  'scripts/fixtures/selected-viewport-frame-profile.ts','studio/electron/renderer/EngineViewport.tsx',
  'studio/workspace/project-session-service.ts'],bundle:true,packages:'external',platform:'node',
  write:false,metafile:true,outdir:'unused-studio-frames',logLevel:'silent'});
const percentile=(values:number[],p:number)=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1]!;
await runEngineGate('R15','r15-render-animation/1','studio-frame-before','BASELINE',[{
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
        const studio=await captureSelectedViewportFrames(destination,fixture,snapshots,files,repRaw,'game',false,true);
        assert.equal(studio.samples.length,720);assert(studio.frameRows.length>=720);
        assert.equal(studio.animationReads,4);assert.equal(studio.modelReads,4);assert.equal(studio.textReads,4);
        assert.equal(studio.animationActive,0);assert.equal(studio.activeTasks,0);assert.equal(studio.release.owned,0);
        assert.deepEqual(studio.stable.before,studio.stable.after);
        const rows=studio.frameRows.slice(120,720);assert.equal(rows.length,600);
        assert(rows.every((row:any)=>Number.isFinite(row.handlerMs)&&row.handlerMs>=0&&Number.isFinite(row.at)));
        const final=studio.stable.animationAfter;
        assert.equal(final.cadence.residentActors,32);assert.equal(final.cadence.pendingActors,0);
        const handlers=rows.map((row:any)=>row.handlerMs);
        const gaps=rows.slice(1).map((row:any,i:number)=>row.at-rows[i].at);
        const row={repetition,authoritativeSourceTicks:720,actualCompletedViewportFrames:studio.frameRows.length,
          warmFrames:120,measuredFrames:600,frameHandlerP95Ms:percentile(handlers,.95),
          frameHandlerP99Ms:percentile(handlers,.99),rafTimestampGapP95Ms:percentile(gaps,.95),
          observationP95Ms:percentile(rows.map((row:any)=>row.observerMs),.95),
          frameHandlerBudget:percentile(handlers,.95)<=contract.budgets.frameProcessingP95Ms?'PASS':'FAIL',
          finalAnimationWork:final,ownedGpuObjectsAfterUnmount:studio.release.owned,
          scope:'Actual ordinary EngineViewport with production React; CPU RAF handler includes synchronous GPU bounds readback, excludes IPC/parser/asset workers. Single current DTO streamed to each host; not the entire Studio application or OS scanout.',
          gpuTimestamps:'NOT_MEASURED',wholeAppRss:'NOT_MEASURED',inputToPixel:'NOT_RUN',
          controller3AndTick480Restore:'NOT_IMPLEMENTED_IN_THIS_BASIC2_JOURNEY',parentQualification:'NOT_RUN'};
        repRaw('measurement',row);measurements.push(row);
      });
    }
    return {measurements,baselineExecution:'MEASUREMENTS_RECORDED_BUDGET_FAILURES_REMAIN_VISIBLE',
      targetQualification:'NOT_RUN'};
  }
}], [...nativeRuntimeEvidenceSources(),...Object.keys(deps.metafile!.inputs),
  'scripts/engine/check-r15-studio-frame-baseline.ts','scripts/engine/reference-machine.ts',
  'docs/design/R15-RENDER-ANIMATION-CONTRACT.json',
  'target/release/game-runtime.exe','target/debug/ai-game-player.exe'],()=>files);
