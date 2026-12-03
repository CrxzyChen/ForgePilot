import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildSync} from 'esbuild';
import {hashFile,runEngineGate} from './evidence.ts';
const prior='artifacts/engine-functional/R15/studio-default-weight-diagnostic/run-sCBaKP/result.json';
const receipt=JSON.parse(readFileSync(prior,'utf8'));
const deps=buildSync({entryPoints:['studio/electron/renderer/EngineViewport.tsx'],bundle:true,
  packages:'external',platform:'node',write:false,metafile:true,outdir:'unused-weight-before',logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','studio-default-weight-before','BASELINE',[{
  id:'actual-640-default-drawables1280-duplicate-integer-attribute-commands-per-frame',run(){
    assert.equal(receipt.status,'PASS');assert.deepEqual(receipt.changedInputs,[]);
    for(const path of Object.keys(deps.metafile!.inputs))assert.equal(hashFile(path),receipt.hashes[path],path);
    for(const[path,hash]of Object.entries(receipt.artifactHashes))assert.equal(hashFile(path),hash);
    const rows=receipt.cases[0].details.frameRows;assert(rows.length>=9);
    assert(rows.every((row:any)=>row.driverCalls.vertexAttribI4ui===1280));
    return{prior,observedFrames:rows.length,integerConstantsPerFrame:1280,scope:'Bounded actual driver diagnostic; not600-frame qualification'};
  }
}], [...Object.keys(deps.metafile!.inputs),prior,'docs/design/R15-STUDIO-DEFAULT-WEIGHT-STATE-CONTRACT.json',
  'scripts/engine/check-r15-studio-default-weight-baseline.ts'],()=>Object.keys(receipt.artifactHashes));
