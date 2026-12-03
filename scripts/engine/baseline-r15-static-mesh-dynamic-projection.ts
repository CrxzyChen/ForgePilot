import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-static-mesh-dynamic-before',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-static-mesh-dynamic-before/run-')),oracle=join(out,'original-projection-oracle.mjs'),input='artifacts/engine-functional/R15/controller-studio-input-pixel/run-nQEuvX/result.json',diagnostic='artifacts/engine-functional/R15/live-worker-phases/run-vXisuy/result.json';
const deps=await build({entryPoints:['studio/presentation/native-render-projection.ts'],bundle:true,platform:'node',format:'esm',packages:'external',outfile:oracle,metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','static-mesh-dynamic-before','BASELINE',[
 {id:'actual-three-input-budget-two-failures-and-original-complete-projection-conversion-oracle',run(){
  const r=JSON.parse(readFileSync(input,'utf8')),d=JSON.parse(readFileSync(diagnostic,'utf8'));assert.equal(r.status,'PASS');assert.deepEqual(r.cases[0].details.measurements.map((m:any)=>m.inputBudget),['PASS','FAIL','FAIL']);assert.equal(d.status,'PASS');
  assert(!readFileSync('studio/presentation/native-render-projection.ts','utf8').includes('fullConversion'));
  return{input,diagnostic,oracle,oracleSha256:hashFile(oracle),defaultQualification:'FAIL100MS',staticMeshDynamicCache:'NOT_IMPLEMENTED'};
 }}
],['scripts/engine/baseline-r15-static-mesh-dynamic-projection.ts','docs/design/R15-STATIC-MESH-DYNAMIC-PROJECTION-CONTRACT.json',...Object.keys(deps.metafile!.inputs),input,diagnostic],()=>[oracle]);
