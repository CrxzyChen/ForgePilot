import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildSync} from 'esbuild';
import {hashFile,runEngineGate} from './evidence.ts';
const prior='artifacts/engine-functional/R15/studio-frame-after/run-7NwFSS/result.json';
const receipt=JSON.parse(readFileSync(prior,'utf8'));
const deps=buildSync({entryPoints:['studio/electron/renderer/EngineViewport.tsx'],bundle:true,
  packages:'external',platform:'node',write:false,metafile:true,outdir:'unused-byte-key-before',logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','studio-gpu-pass-timing-baseline','BASELINE',[{
  id:'current-full512_32x4-three-failures-before-exact-projected-bounds-reuse',run(){
    assert.equal(receipt.status,'PASS');assert.deepEqual(receipt.changedInputs,[]);
    for(const path of Object.keys(deps.metafile!.inputs))assert.equal(hashFile(path),receipt.hashes[path],path);
    for(const[path,hash]of Object.entries(receipt.artifactHashes))assert.equal(hashFile(path),hash);
    const rows=receipt.cases[0].details.measurements;assert.equal(rows.length,3);
    assert(rows.every((row:any)=>row.frameHandlerBudget==='PASS'&&row.measuredFrames===600&&row.gpuTimestamps==='NOT_MEASURED'));
    return{prior,measurements:rows,scope:'Current basic2 CPU16.6/15.9/15.6ms passes, main GPU remains unmeasured before opt-in query observer'};
  }
}], [...Object.keys(deps.metafile!.inputs),prior,'docs/design/R15-STUDIO-GPU-PASS-TIMING-CONTRACT.json',
  'scripts/engine/check-r15-studio-gpu-pass-timing-baseline.ts'],()=>Object.keys(receipt.artifactHashes));
