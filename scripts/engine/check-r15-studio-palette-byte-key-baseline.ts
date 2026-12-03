import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildSync} from 'esbuild';
import {hashFile,runEngineGate} from './evidence.ts';
const prior='artifacts/engine-functional/R15/studio-frame-after/run-bvRNzr/result.json';
const receipt=JSON.parse(readFileSync(prior,'utf8'));
const deps=buildSync({entryPoints:['studio/electron/renderer/EngineViewport.tsx'],bundle:true,
  packages:'external',platform:'node',write:false,metafile:true,outdir:'unused-byte-key-before',logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','studio-palette-byte-key-baseline','BASELINE',[{
  id:'current-full512_32x4-three-failures-before-exact-byte-key',run(){
    assert.equal(receipt.status,'PASS');assert.deepEqual(receipt.changedInputs,[]);
    for(const path of Object.keys(deps.metafile!.inputs))assert.equal(hashFile(path),receipt.hashes[path],path);
    for(const[path,hash]of Object.entries(receipt.artifactHashes))assert.equal(hashFile(path),hash);
    const rows=receipt.cases[0].details.measurements;assert.equal(rows.length,3);
    assert(rows.every((row:any)=>row.frameHandlerBudget==='FAIL'&&row.measuredFrames===600));
    return{prior,measurements:rows,scope:'Caller-owned matrix output17.1/17.4/17.5ms failures retained before exact byte-key representation'};
  }
}], [...Object.keys(deps.metafile!.inputs),prior,'docs/design/R15-STUDIO-PALETTE-BYTE-KEY-CONTRACT.json',
  'scripts/engine/check-r15-studio-palette-byte-key-baseline.ts'],()=>Object.keys(receipt.artifactHashes));
