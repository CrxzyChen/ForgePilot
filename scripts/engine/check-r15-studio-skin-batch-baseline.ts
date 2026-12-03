import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildSync} from 'esbuild';
import {hashFile,runEngineGate} from './evidence.ts';
const prior='artifacts/engine-functional/R15/studio-frame-after/run-cwATPR/result.json';
const receipt=JSON.parse(readFileSync(prior,'utf8'));
const deps=buildSync({entryPoints:['studio/electron/renderer/EngineViewport.tsx'],bundle:true,
  packages:'external',platform:'node',write:false,metafile:true,outdir:'unused-skin-batch-before',logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','studio-skin-batch-before','BASELINE',[{
  id:'current-full512_32x4-three-frame-failures-and-synchronous-separate-readback-before-batch',run(){
    assert.equal(receipt.status,'PASS');assert.deepEqual(receipt.changedInputs,[]);
    for(const path of Object.keys(deps.metafile!.inputs))assert.equal(hashFile(path),receipt.hashes[path],path);
    for(const[path,hash]of Object.entries(receipt.artifactHashes))assert.equal(hashFile(path),hash);
    const rows=receipt.cases[0].details.measurements;assert.equal(rows.length,3);
    assert(rows.every((row:any)=>row.frameHandlerBudget==='FAIL'&&row.measuredFrames===600));
    return{prior,measurements:rows,scope:'Current numeric-copy basic2 revision; actual readbacks separately counted, no complete target qualification'};
  }
}], [...Object.keys(deps.metafile!.inputs),prior,'docs/design/R15-SELECTED-STUDIO-SKIN-BATCH-CONTRACT.json',
  'scripts/engine/check-r15-studio-skin-batch-baseline.ts'],()=>Object.keys(receipt.artifactHashes));
