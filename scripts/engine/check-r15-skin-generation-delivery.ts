import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {buildSync} from 'esbuild';
import {captureMaterialViewport} from '../fixtures/material-viewport-capture.ts';
import {createSelectedRenderAnimationFixture} from './selected-render-animation-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import type {RuntimeRenderSnapshot} from '../../studio/contracts/runtime-session-protocol.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-skin-generation-after',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-skin-generation-after/run-'));
const files:string[]=[];
const raw=(name:string,value:unknown)=>{const path=join(output,name+'.json');writeFileSync(path,JSON.stringify(value,null,2)+'\n');files.push(path);return path;};
const deps=buildSync({entryPoints:['studio/electron/renderer/EngineViewport.tsx',
  'scripts/fixtures/material-viewport-capture.ts','scripts/engine/selected-render-animation-fixture.ts',
  'studio/workspace/project-session-service.ts'],bundle:true,packages:'external',platform:'node',
  write:false,metafile:true,outdir:'unused-generation',logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','skin-generation-after','ACTUAL_PRESENTER_GENERATION_COUNTER_SLICE_NOT_PARENT_ACCEPTANCE',[{
  id:'actual-default-viewport-generation-real-reallocation-counts-and-release',async run(){
    const fixture=createSelectedRenderAnimationFixture(output);files.push(...fixture.files);
    const session=await NativeProjectSession.open(fixture.root,resolve('target/debug/game-runtime.exe'),{render:true});
    const snapshots:RuntimeRenderSnapshot[]=[];
    try{for(let tick=1;tick<=152;tick++){
      assert.equal((await session.advance([[]])).failure,null);
      if(tick>=150){const current=structuredClone(session.renderSnapshot(1,tick)!);
        // Explicit disposable presenter-generation fixture; world clocks remain actual SDK ticks.
        const source=tick>150?{...current,generation:current.generation+1}:current;
        snapshots.push(source);raw('presenter-source-'+tick,source);}
    }}finally{await session.close();}
    const studio=await captureMaterialViewport(output,fixture,snapshots,files,raw,'game',false,true);
    assert.equal(studio.samples.length,3);assert.equal(studio.release.owned,0);
    const initial=studio.samples[0],changed=studio.samples[1];
    assert(changed.work.buffers>initial.work.buffers,'Generation did not actually reallocate GPU storage');
    assert.equal(initial.selectedAnimation.gpu.allocations,4);
    assert.equal(changed.selectedAnimation.gpu.allocations,8,'Real reallocated kernels were not accumulated');
    assert.equal(studio.samples[2].selectedAnimation.gpu.allocations,8,'Same generation recreated kernels');
    assert.equal(changed.selectedAnimation.gpu.residentInputKernels,4);
    assert.equal(changed.selectedAnimation.gpu.residentUniqueOutputs,4);
    assert.equal(changed.selectedAnimation.gpu.residentImmutableInputBytes,393216);
    return{observedFailure:'CUMULATIVE_REAL_KERNEL_REALLOCATION_RECORDED_LIVE_OWNERS_REMAIN4',
      snapshots:studio.samples.map((row:any)=>({tick:row.tick,trackedAllocations:row.work,gpu:row.selectedAnimation.gpu})),
      finalOwnedGpuObjects:0,scope:'Derived presenter generation fixture with actual SDK150..152 state; not world restore or parent acceptance'};
  }
}], [...Object.keys(deps.metafile!.inputs),'scripts/engine/check-r15-skin-generation-delivery.ts',
  'target/debug/game-runtime.exe','target/debug/ai-game-player.exe'],()=>files);
