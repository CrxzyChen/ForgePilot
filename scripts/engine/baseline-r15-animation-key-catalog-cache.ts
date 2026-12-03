import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-animation-key-catalog-before',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-animation-key-catalog-before/run-')),oracle=join(out,'original-key-oracle.mjs');
const source='studio/electron/renderer/animation-resource-loader.ts',input='artifacts/engine-functional/R15/controller-studio-input-pixel/run-mMetB2/result.json',failedCandidate='artifacts/engine-functional/R15/controller-studio-input-pixel/run-te6MFG/result.json',closing='artifacts/engine-functional/R15/P83-02/run-6Lzkz2/result.json';
const deps=await build({entryPoints:[source],bundle:true,platform:'node',format:'esm',packages:'external',outfile:oracle,metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','animation-key-catalog-before','BASELINE',[
 {id:'actual-default-input-failures-original-complete-serializer-and-rejected-layout-candidate-restoration',run(){
  const r=JSON.parse(readFileSync(input,'utf8')),f=JSON.parse(readFileSync(failedCandidate,'utf8')),c=JSON.parse(readFileSync(closing,'utf8'));
  assert.deepEqual(r.cases[0].details.measurements.map((m:any)=>m.inputBudget),['FAIL','FAIL','PASS']);assert.deepEqual(f.cases[0].details.measurements.map((m:any)=>m.inputBudget),['PASS','FAIL','FAIL']);assert.equal(c.status,'FAIL');
  assert.equal(hashFile('studio/electron/renderer/EngineViewport.tsx'),r.hashes['studio/electron/renderer/EngineViewport.tsx']);assert(!readFileSync(source,'utf8').includes('catalogSerializations'));
  return{input,failedCandidate,closing,oracle,oracleSha256:hashFile(oracle),catalogCache:'NOT_IMPLEMENTED',layoutCandidate:'REJECTED_RESTORED_TO_PRE_CANDIDATE_HASH',endToEnd:'FAIL_FROZEN_INPUT_BUDGET'};
 }}
],['scripts/engine/baseline-r15-animation-key-catalog-cache.ts','docs/design/R15-ANIMATION-KEY-CATALOG-CACHE-CONTRACT.json',...Object.keys(deps.metafile!.inputs),input,failedCandidate,closing,'studio/electron/renderer/EngineViewport.tsx'],()=>[oracle]);
