import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {buildSync} from 'esbuild';
import {hashFile,runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-animation-pose-copy-before',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-animation-pose-copy-before/run-'));
const bundle=join(output,'original-animation-sampler.mjs');
const built=buildSync({entryPoints:['studio/animation/animation-sampler.ts'],bundle:true,platform:'node',format:'esm',outfile:bundle,metafile:true,logLevel:'silent'});
const stage='artifacts/engine-functional/R15/studio-idle-phase-diagnostic/run-VpLXel/result.json';
const receipt=JSON.parse(readFileSync(stage,'utf8'));
await runEngineGate('R15','r15-render-animation/1','animation-pose-copy-before','BASELINE',[{
  id:'immutable-original-generic-clone-sampler-and-actual-idle-palette-cost',run(){
    assert.equal(receipt.status,'PASS');assert.deepEqual(receipt.changedInputs,[]);
    for(const path of Object.keys(built.metafile!.inputs))assert.equal(hashFile(path),receipt.hashes[path],path);
    assert(readFileSync('studio/animation/animation-sampler.ts','utf8').includes('structuredClone(bone.pose)'));
    const values=receipt.cases[0].details.cpuPhases.map((row:any)=>row.subcosts.selected_palette??0).sort((a:number,b:number)=>a-b);
    return{originalBundle:bundle,originalBundleSha256:hashFile(bundle),stage,
      observedPaletteP95Ms:values[Math.ceil(values.length*.95)-1],scope:'Actual short palette aggregate, not isolated clone cost or performance qualification'};
  }
}], [...Object.keys(built.metafile!.inputs),stage,'docs/design/R15-ANIMATION-NUMERIC-POSE-COPY-CONTRACT.json',
  'scripts/engine/check-r15-animation-pose-copy-baseline.ts'],()=>[bundle]);
