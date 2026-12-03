import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {buildSync} from 'esbuild';
import {createSelectedRenderAnimationFixture} from './selected-render-animation-fixture.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {verifiedRustRegression} from '../r10/architecture-rust-regression.ts';
import {runEngineGate} from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-selected-draw-profile',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-selected-draw-profile/run-'));
const files:string[]=[];
const raw=(name:string,value:unknown)=>{const path=join(output,name+'.json');
  writeFileSync(path,JSON.stringify(value,null,2)+'\n');files.push(path);return path;};
const deps=buildSync({entryPoints:['scripts/engine/selected-render-animation-fixture.ts'],
  bundle:true,packages:'external',platform:'node',write:false,metafile:true,
  outdir:'unused-selected-draw-profile',logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','selected-draw-profile',
  'EXISTING_ANIMATION_PROFILE_DIAGNOSTIC_NOT_FRAME_QUALIFICATION',[{
  id:'existing-opt-in-animation-stage-times-on-full-ordinary-release-window',
  run(){
    files.push(verifiedRustRegression().report);
    const fixture=createSelectedRenderAnimationFixture(output);files.push(...fixture.files);
    const run=spawnSync(resolve('target/release/ai-game-player.exe'),[
      '--package',fixture.packagePath,'--smoke','4','--smoke-tick','150'],
      {windowsHide:true,encoding:'utf8',timeout:90000,maxBuffer:32*1024*1024,
        env:{...process.env,AIGAME_ANIMATION_PROFILE:'1'}});
    raw('process',{exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr});
    assert(!run.error);assert.equal(run.status,0,run.stderr);
    const report=JSON.parse(run.stdout);assert.equal(report.drawableCount,640);
    assert.equal(report.framesPresented,4);
    const rows=run.stderr.split(/\r?\n/u).flatMap(line=>{
      const match=/^animation-profile (\S+) ([0-9.]+)$/u.exec(line);
      return match?[{stage:match[1]!,ms:Number(match[2])}]:[];
    });
    assert(rows.length>0);assert(rows.every(r=>Number.isFinite(r.ms)&&r.ms>=0));
    raw('stages',rows);
    const groups=[...new Set(rows.map(r=>r.stage))].map(stage=>{
      const values=rows.filter(r=>r.stage===stage).map(r=>r.ms).sort((a,b)=>a-b);
      return {stage,calls:values.length,sumMs:values.reduce((sum,ms)=>sum+ms,0),
        p95Ms:values[Math.ceil(values.length*.95)-1]};
    }).sort((a,b)=>b.sumMs-a.sumMs);
    raw('stage-summary',groups);
    return {groups,completedRendererFrames:report.staticMeshResources.selectedAnimationCadence.work.presentedFrames,
      frameTimings:report.frameTimings,
      diagnosticCost:'Existing per-draw stderr logging; these timings do not replace counters-off600-frame measurement',
      omitted:'No stages before first source profile mark, held-output fast return, whole renderer/acquire/present or solver attribution'};
  }
}], [...nativeRuntimeEvidenceSources(),...Object.keys(deps.metafile!.inputs),
  'scripts/engine/check-r15-selected-draw-profile.ts','target/release/ai-game-player.exe'],()=>files);
