import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildSync} from 'esbuild';
import {hashFile,runEngineGate} from './evidence.ts';
const stage='artifacts/engine-functional/R15/studio-phase-diagnostic/run-2LIv3F/result.json';
const receipt=JSON.parse(readFileSync(stage,'utf8'));
const deps=buildSync({entryPoints:['studio/electron/renderer/EngineViewport.tsx'],bundle:true,
  packages:'external',platform:'node',write:false,metafile:true,outdir:'unused-palette-before',logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','studio-playback-palette-before','BASELINE',[{
  id:'preserve-actual-full-topology-animation-binding-cost-before-frame-palette-reuse',run(){
    assert.equal(receipt.status,'PASS');assert.deepEqual(receipt.changedInputs,[]);
    for(const path of Object.keys(deps.metafile!.inputs))assert.equal(hashFile(path),receipt.hashes[path],path);
    for(const[path,hash]of Object.entries(receipt.artifactHashes))assert.equal(hashFile(path),hash);
    const rows=receipt.cases[0].details.cpuPhases;assert.equal(rows.length,32);
    const times=rows.map((row:any)=>row.subcosts.animation_binding??0).sort((a:number,b:number)=>a-b);
    assert(times[Math.ceil(times.length*.95)-1]>10);
    return{stage,observedFrames:rows.length,animationBindingP95Ms:times[Math.ceil(times.length*.95)-1],
      paletteCounts:'NOT_INSTRUMENTED_BEFORE',scope:'Actual opt-in CPU preparation/submission diagnostic only; not600-frame performance acceptance'};
  }
}], [...Object.keys(deps.metafile!.inputs),stage,'docs/design/R15-SELECTED-STUDIO-PLAYBACK-PALETTE-CONTRACT.json',
  'scripts/engine/check-r15-studio-playback-palette-baseline.ts'],()=>Object.keys(receipt.artifactHashes));
