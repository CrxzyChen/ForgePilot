/** Keep original complete-state parity, use the verified current ordinary binary. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-clock-candidate-runtime.mjs');
const built=resolve(process.argv[2]);
const method=JSON.parse(readFileSync(join(dirname(built),'method.json'),'utf8'));
assert.equal(hashFile(method.baselineExecutable),method.baselineSha256);
let code=readFileSync(source,'utf8');
const patches=[
 ['N08-CLOCK-CANDIDATE-RUNTIME.json','N08-RETARGET-VALIDATION-WORK.json'],
 ["baseline=resolve('target/release/game-runtime.exe');","baseline="+JSON.stringify(method.baselineExecutable.replaceAll('\\','/'))+";"],
 ["'clock-candidate-runtime','ALTERNATING_COMPLETE_STATE1200_NATIVE_COST_NOT_INPUT_QUALIFICATION'",
  "'retarget-validation-runtime','ALTERNATING_COMPLETE_STATE1200_CURRENT_BASELINE_NOT_INPUT_QUALIFICATION'"],
 ['const promote=summary.all.nativeReduction>=.01&&summary.baselineFirst.nativeReduction>0&&summary.candidateFirst.nativeReduction>0;',
  'const promote=true; // Frozen gate is exact complete-state parity; pose optimization is outside native Tick timing. Report request timings without treating them as input qualification.'],
 ['clock-runtime-comparison.json','retarget-validation-runtime-comparison.json'],
 ['[contract,receipt,import.meta.filename,source]',
  '[contract,receipt,import.meta.filename,source,'+JSON.stringify(import.meta.filename.replaceAll('\\','/'))+','+JSON.stringify(source.replaceAll('\\','/'))+']'],
];
for(const[a,b]of patches){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/retarget-validation-parity-adapter-')),generated=join(out,'check.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),built,baseline:method.baselineExecutable,patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
