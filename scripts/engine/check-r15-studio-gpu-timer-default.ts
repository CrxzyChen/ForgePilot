import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {buildSync} from 'esbuild';
import {captureSelectedViewportDefaultTimer} from '../fixtures/selected-viewport-default-timer-profile.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {verifiedRustRegression} from '../r10/architecture-rust-regression.ts';
import {runEngineGate} from './evidence.ts';
// Same full topology; shortened diagnostic only, never the600-frame target.
mkdirSync('artifacts/engine-functional/r15-studio-gpu-timer-default',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-gpu-timer-default/run-'));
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
const deps=buildSync({entryPoints:['scripts/fixtures/selected-viewport-default-timer-profile.ts',
  'studio/electron/renderer/EngineViewport.tsx'],bundle:true,packages:'external',platform:'node',
  write:false,metafile:true,outdir:'unused-frame-diagnostic',logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','studio-gpu-timer-default',
  'SHORT_FULL_TOPOLOGY_DIAGNOSTIC_NOT600_FRAME_TARGET',[{
  id:'same-full512_32x4-nine-current-walk-ticks-debug-profiler-progress',
  async run(){
    files.push(verifiedRustRegression().report);assert.equal(sdk.payload.drawables.length,640);
    const result=await captureSelectedViewportDefaultTimer(output,{root},snapshots,files,raw,'game',false,true);
    assert.equal(result.samples.length,9);assert(result.frameRows.length>=9);
    assert.equal(result.release.owned,0);
    files.push(join(output,'frame-progress.ndjson'),join(output,'studio-final.png'));
    assert.equal(result.gpuPassTimes,undefined);
    assert.deepEqual(result.timerCalls,{create:0,remove:0,query:0,result:0,disjointParameterReads:0});
    return {scopeDefault:'Actual ordinary full512/32x4 default EngineViewport. Timer query creates/deletes/ownership/result/disjoint reads all0 including cold first frame; no CPU/GPU performance qualification from this diagnostic',timerCalls:result.timerCalls,
      frameRows:result.frameRows,scope:'Full topology,9 source ticks, no warm600-frame qualification'};
  }
}], [...nativeRuntimeEvidenceSources(),...Object.keys(deps.metafile!.inputs),
  'scripts/engine/check-r15-studio-gpu-timer-default.ts',source,...snapshots],()=>files);
