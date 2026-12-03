import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {buildSync} from 'esbuild';
import contract from '../../docs/design/R15-RENDER-ANIMATION-CONTRACT.json' with {type:'json'};
import {createSpriteProject} from './sprite-project-fixture.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {verifiedRustRegression} from '../r10/architecture-rust-regression.ts';
import {referenceMachine} from './reference-machine.ts';
import {runEngineGate} from './evidence.ts';

// Measurement receipt, not target qualification: basic animation2 lacks the
// frozen controller3 journey. Preserve every observed budget failure below.
mkdirSync('artifacts/engine-functional/r15-player-sprite-frames',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-player-sprite-frames/run-'));
const files:string[]=[];
const raw=(name:string,value:unknown)=>{const path=join(output,name+'.json');
  writeFileSync(path,JSON.stringify(value,null,2)+'\n');files.push(path);return path;};
const deps=buildSync({entryPoints:['scripts/engine/sprite-project-fixture.ts','studio/workspace/player-build-service.ts'],
  bundle:true,packages:'external',platform:'node',write:false,metafile:true,
  outdir:'unused-selected-release-frames',logLevel:'silent'});
const player=resolve('target/release/ai-game-player.exe');
const percentile=(values:number[],p:number)=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1]!;
await runEngineGate('R15','r15-render-animation/1','player-sprite-frames',
  'MEASURED_STATIC64_SPRITE_PLAYER_FRAMES_NOT_PARENT_QUALIFICATION',[{
  id:'ordinary-release-player-full512_32x4-120warm600frames-three-repetitions',
  run(){
    const regression=verifiedRustRegression();files.push(regression.report);
    const hardware=referenceMachine();raw('hardware',hardware);
    assert.equal(hardware.id,contract.budgets.referenceMachineId);
    const fixture=createSpriteProject(output);fixture.put('scripts/sprites.ts',"import{defineSystem}from'@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){ctx.setState({tick:ctx.tick});}});");
    const packagePath=join(fixture.root,'player-static64.json');writeFileSync(packagePath,JSON.stringify(prepareNativePlayerPackage(fixture.root,{id:'fixture:r15-static64',name:'Neutral static64 sprites',version:'1'},fixture.manifest.scene,'0.4.0-preview.1').payload,null,2)+'\n');files.push(...fixture.files,packagePath);
    const measurements=[];
    for(let repetition=0;repetition<3;repetition++){
      const started=performance.now();
      const run=spawnSync(player,['--package',packagePath,'--native-window-input-trace',
        '--profile-frames','720'],{windowsHide:true,encoding:'utf8',timeout:180000,
          maxBuffer:64*1024*1024});
      raw('process-'+repetition,{exit:run.status,error:run.error?.message,
        wallMs:performance.now()-started,stdout:run.stdout,stderr:run.stderr});
      assert(!run.error);assert.equal(run.status,0,run.stderr);
      const reports=run.stdout.split(/\r?\n/u).filter(line=>line.startsWith('{')).map(line=>JSON.parse(line));
      const report=reports.find(row=>row.kind==='ai-game-player/window-smoke');
      assert(report);assert.equal(report.framesPresented,720);
      assert.equal(report.renderer,'wgpu-surface');assert.equal(report.drawableCount,64);
      const traces=run.stderr.split(/\r?\n/u).flatMap(line=>{try{return [JSON.parse(line)];}catch{return [];}});
      assert(!traces.some(row=>row.stage==='trace-truncated'||row.failure||row.status==='failed'));
      const presentations=traces.filter(row=>row.stage==='present-submitted');
      assert.equal(presentations.length,720);
      const frames=report.frameTimings.slice(120,720);
      assert.equal(frames.length,600);
      const cpu=frames.map((row:{hostRenderMs:number})=>row.hostRenderMs);
      assert(cpu.every((n:number)=>Number.isFinite(n)&&n>=0));
      const gpu=report.gpuFrameTimings;assert.equal(gpu.status,'MEASURED');
      assert.equal(gpu.readback,'AFTER_WINDOW_LOOP');assert.equal(gpu.samples.length,720);
      const gpuRows=gpu.samples.slice(120,720);
      assert.deepEqual(gpuRows.map((row:{frame:number})=>row.frame),Array.from({length:600},(_,i)=>i+121));
      const gpuMs=gpuRows.map((row:{renderPassMs:number})=>row.renderPassMs);
      assert(gpuMs.every((n:number)=>Number.isFinite(n)&&n>=0));
      const gaps=presentations.slice(121,720).map((row:any,i:number)=>
        (row.atMicros-presentations[120+i].atMicros)/1000);
      const resources=report.staticMeshResources;
      assert.equal(resources.residentStandaloneTextures,2);
      assert.equal(resources.selectedAnimationCadence.residentActors,0);
      assert.equal(resources.selectedAnimationResources.work.sourceReads,0);
      assert.equal(resources.animationReadWork.physicalReads,0);
      const row={repetition,warmFrames:120,measuredFrames:600,actualTicks:report.ticksExecuted,
        frameHandlerP95Ms:percentile(cpu,.95),frameHandlerP99Ms:percentile(cpu,.99),
        gpuMainPassP95Ms:percentile(gpuMs,.95),presentSubmissionGapP95Ms:percentile(gaps,.95),
        frameProcessingBudget:percentile(cpu,.95)<=contract.budgets.frameProcessingP95Ms?'PASS':'FAIL',
        gpuMainPassBudget:percentile(gpuMs,.95)<=contract.budgets.gpuMainPassP95Ms?'PASS':'FAIL',
        finalResourceWork:resources,
        measurementScope:'CPU render handler and main GPU pass; excludes solver, shadow/compute GPU passes, scanout and physical input'};
      raw('measurement-'+repetition,row);measurements.push(row);
    }
    return {measurements,allObservedFrameBudgetsPass:measurements.every(row=>
      row.frameProcessingBudget==='PASS'&&row.gpuMainPassBudget==='PASS'),
      fixture:'Unchanged64 atlas sprites, ordinary60Hz SDK ticks retain scalar tick state, no gameplay sprite mutations',nativeSpriteHotUploadCounters:'NOT_EXPOSED_BY_WINDOW_RECEIPT; original actual GPU cache tests remain separate',
      checkpointRestoreAtTick480:'NOT_THIS_ORDINARY_WINDOW_RUN',
      studio600Frames:'NOT_RUN',processRss:'NOT_MEASURED_BY_THIS_RUN',inputToPixel:'NOT_RUN',
      targetParentQualification:'NOT_RUN'};
  }
}], [...nativeRuntimeEvidenceSources(),...Object.keys(deps.metafile!.inputs),
  'scripts/engine/check-r15-player-sprite-frames.ts','scripts/engine/reference-machine.ts',
  'docs/design/R15-RENDER-ANIMATION-CONTRACT.json',
  'target/release/ai-game-player.exe','target/release/game-runtime.exe'],()=>files);
