import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildSync} from 'esbuild';
import {hashFile,runEngineGate} from './evidence.ts';
const stage='artifacts/engine-functional/R15/studio-phase-diagnostic/run-l5M3Gv/result.json';
const receipt=JSON.parse(readFileSync(stage,'utf8'));
const deps=buildSync({entryPoints:['studio/electron/renderer/EngineViewport.tsx'],bundle:true,
  packages:'external',platform:'node',write:false,metafile:true,outdir:'unused-matrix-before',logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','studio-frame-matrix-before','BASELINE',[{
  id:'actual-default640drawables3968-original-world-matrix-preparations-per-frame',run(){
    assert.equal(receipt.status,'PASS');assert.deepEqual(receipt.changedInputs,[]);
    for(const path of Object.keys(deps.metafile!.inputs))assert.equal(hashFile(path),receipt.hashes[path],path);
    for(const[path,hash]of Object.entries(receipt.artifactHashes))assert.equal(hashFile(path),hash);
    const rows=receipt.cases[0].details.cpuPhases;assert.equal(rows.length,32);
    assert(rows.every((row:any)=>row.work.model_matrices_prepared===3968));
    return{stage,observedFrames:32,actualPreparedMatricesPerFrame:3968,fullSourceDrawables:640,
      scope:'Opt-in short CPU preparation cost baseline, no600-frame qualification'};
  }
}], [...Object.keys(deps.metafile!.inputs),stage,'docs/design/R15-STUDIO-FRAME-MATRIX-CONTRACT.json',
  'scripts/engine/check-r15-studio-frame-matrix-baseline.ts'],()=>Object.keys(receipt.artifactHashes));
