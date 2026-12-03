import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {buildSync} from 'esbuild';
import {captureSelectedViewportDriverCalls} from '../fixtures/selected-viewport-driver-profile.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {verifiedRustRegression} from '../r10/architecture-rust-regression.ts';
import {runEngineGate} from './evidence.ts';
// Same full topology; shortened diagnostic only, never the600-frame target.
mkdirSync('artifacts/engine-functional/r15-studio-default-weight-diagnostic',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-default-weight-diagnostic/run-'));
const before='artifacts/engine-functional/r15-studio-frame-before/run-9OMFg2/rep-0';
const sdk=JSON.parse(readFileSync(join(before,'sdk-40.json'),'utf8'));
const source='artifacts/engine-functional/R15/studio-frame-before/run-3mYmGr/result.json';
const prior=JSON.parse(readFileSync(source,'utf8'));
const manifestPath=Object.keys(prior.artifactHashes).find(path=>path.replaceAll('\\','/').endsWith('scripts/runtime.json'))!;
const root=resolve(manifestPath,'../..');
const snapshots=Array.from({length:9},(_,i)=>join(before,'sdk-'+(40+i)+'.json'));
const files:string[]=[source,...snapshots];
const raw=(name:string,value:unknown)=>{const path=join(output,name+'.json');
  writeFileSync(path,JSON.stringify(value,null,2)+'\n');files.push(path);return path;};
const deps=buildSync({entryPoints:['scripts/fixtures/selected-viewport-driver-profile.ts',
  'studio/electron/renderer/EngineViewport.tsx'],bundle:true,packages:'external',platform:'node',
  write:false,metafile:true,outdir:'unused-frame-diagnostic',logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','studio-default-weight-diagnostic',
  'SHORT_FULL_TOPOLOGY_DIAGNOSTIC_NOT600_FRAME_TARGET',[{
  id:'same-full512_32x4-nine-current-independent-idle-clock-ticks-debug-profiler-progress',
  async run(){
    files.push(verifiedRustRegression().report);assert.equal(sdk.payload.drawables.length,640);
    const result=await captureSelectedViewportDriverCalls(output,{root},snapshots,files,raw,'game',false,true);
    assert.equal(result.samples.length,9);assert(result.frameRows.length>=9);
    assert.equal(result.release.owned,0);
    assert(result.frameRows.every((row:any)=>row.driverCalls.vertexAttribI4ui===1280));
    files.push(join(output,'frame-progress.ndjson'),join(output,'studio-final.png'));
    assert(result.cpuPhases.length>0&&result.cpuPhases.length<=128);
    for(const row of result.cpuPhases){const total=Object.values(row.phases).reduce((sum:number,value)=>sum+(value as number),0);assert(Math.abs(total-row.elapsedMs)<.001);}
    const phases=Object.fromEntries(Object.keys(result.cpuPhases[0].phases).map(name=>{
      const values=result.cpuPhases.map((row:any)=>row.phases[name]).sort((a:number,b:number)=>a-b);
      return[name,{p95Ms:values[Math.ceil(values.length*.95)-1],totalMs:values.reduce((sum:number,value:number)=>sum+value,0)}];}));
    return {cpuPhaseScope:'Opt-in CPU validation/preparation/submission phases only; first cold frame before opt-in excluded; not GPU timestamps or600-frame qualification',cpuPhases:result.cpuPhases,phases,samples:result.samples.map((row:any)=>({tick:row.tick,gpu:row.selectedAnimation?.gpu})),
      frameRows:result.frameRows,scope:'Full topology,9 source ticks, no warm600-frame qualification'};
  }
}], [...nativeRuntimeEvidenceSources(),...Object.keys(deps.metafile!.inputs),
  'scripts/engine/check-r15-studio-default-weight-diagnostic.ts',source,...snapshots],()=>files);
