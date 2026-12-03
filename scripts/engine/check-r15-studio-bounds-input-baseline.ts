import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildSync} from 'esbuild';
import {hashFile,runEngineGate} from './evidence.ts';
const prior='artifacts/engine-functional/R15/studio-frame-after/run-wl0IVc/result.json';
const receipt=JSON.parse(readFileSync(prior,'utf8'));
const deps=buildSync({entryPoints:['studio/electron/renderer/EngineViewport.tsx'],bundle:true,
  packages:'external',platform:'node',write:false,metafile:true,outdir:'unused-byte-key-before',logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','studio-bounds-input-baseline','BASELINE',[{
  id:'current-full512_32x4-three-failures-before-exact-projected-bounds-reuse',run(){
    assert.equal(receipt.status,'PASS');assert.deepEqual(receipt.changedInputs,[]);
    for(const path of Object.keys(deps.metafile!.inputs))assert.equal(hashFile(path),receipt.hashes[path],path);
    for(const[path,hash]of Object.entries(receipt.artifactHashes))assert.equal(hashFile(path),hash);
    const rows=receipt.cases[0].details.measurements;assert.equal(rows.length,3);
    assert(rows.every((row:any)=>row.measuredFrames===600));assert.deepEqual(rows.map((row:any)=>row.frameHandlerBudget),['PASS','FAIL','PASS']);
    return{prior,measurements:rows,scope:'Projected bounds16.0/16.8/16.0ms two-pass-one-fail retained before input allocation refinement'};
  }
}], [...Object.keys(deps.metafile!.inputs),prior,'docs/design/R15-STUDIO-BOUNDS-INPUT-CONTRACT.json',
  'scripts/engine/check-r15-studio-bounds-input-baseline.ts'],()=>Object.keys(receipt.artifactHashes));
