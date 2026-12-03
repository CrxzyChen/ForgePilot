import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {buildSync} from 'esbuild';
import {captureSelectedViewportGpuPass} from '../fixtures/selected-viewport-gpu-pass-profile.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {verifiedRustRegression} from '../r10/architecture-rust-regression.ts';
import {runEngineGate} from './evidence.ts';
// Same full topology; shortened diagnostic only, never the600-frame target.
mkdirSync('artifacts/engine-functional/r15-studio-gpu-pass-diagnostic',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-gpu-pass-diagnostic/run-'));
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
const deps=buildSync({entryPoints:['scripts/fixtures/selected-viewport-gpu-pass-profile.ts',
  'studio/electron/renderer/EngineViewport.tsx'],bundle:true,packages:'external',platform:'node',
  write:false,metafile:true,outdir:'unused-frame-diagnostic',logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','studio-gpu-pass-diagnostic',
  'SHORT_FULL_TOPOLOGY_DIAGNOSTIC_NOT600_FRAME_TARGET',[{
  id:'same-full512_32x4-nine-current-walk-ticks-debug-profiler-progress',
  async run(){
    files.push(verifiedRustRegression().report);assert.equal(sdk.payload.drawables.length,640);
    const result=await captureSelectedViewportGpuPass(output,{root},snapshots,files,raw,'game',false,true);
    assert.equal(result.samples.length,9);assert(result.frameRows.length>=9);
    assert.equal(result.release.owned,0);
    files.push(join(output,'frame-progress.ndjson'),join(output,'studio-final.png'));
    const timing=result.gpuPassTimes;assert(timing&&timing.samples.length>0&&timing.samples.length<=4096);
    assert.equal(timing.pending,0);assert.equal(timing.active,false);assert.equal(timing.created,timing.deleted);
    assert(timing.samples.every((row:any)=>row.submissions>0&&Number.isFinite(row.nanoseconds)&&row.nanoseconds>=0));
    const values=timing.samples.map((row:any)=>row.milliseconds).sort((a:number,b:number)=>a-b);
    const positive=values.filter((value:number)=>value>0).length;
    return {gpuScope:'Actual ordinary main3D GPU elapsed queries, short full topology; not totalGPU/CPU/600-frame qualification',timing,positiveSamples:positive,
      mainGpuP95Ms:values[Math.ceil(values.length*.95)-1],timerResolutionQualification:positive?'PARTIAL_POSITIVE_SAMPLES':'NOT_QUALIFIED_ALL_ZERO',
      frameRows:result.frameRows,scope:'Full topology,9 source ticks, no warm600-frame qualification'};
  }
}], [...nativeRuntimeEvidenceSources(),...Object.keys(deps.metafile!.inputs),
  'scripts/engine/check-r15-studio-gpu-pass-diagnostic.ts',source,...snapshots],()=>files);
