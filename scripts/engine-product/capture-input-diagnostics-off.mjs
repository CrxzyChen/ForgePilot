/** Same original input/pixel/lifecycle assertions; optional stage profiling absent. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-INPUT-OPTIONAL-DIAGNOSTICS-OFF.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
const source=resolve(spec.collectorSource),receipt=resolve(spec.sourceReceipt),gate=JSON.parse(readFileSync(receipt,'utf8'));
assert.equal(hashFile(source),gate.hashes[source]);
const prepared=JSON.parse(readFileSync(resolve(process.argv[2]),'utf8'));
const methods=Object.keys(prepared.artifactHashes).filter(p=>p.endsWith('method.json')).map(p=>({path:p,...JSON.parse(readFileSync(p,'utf8'))}));
const method=methods.find(p=>p.identity==='n08-studio-window-clock-build-method/1');assert(method?.fullOrdinaryBuild);
assert.equal(method.edits.length,3);
assert.deepEqual(method.edits.map(r=>r.path.replaceAll('\\','/').split('/').at(-1)).sort(),['main.ts','main.tsx','workbench-runtime-store.ts']);
assert(!JSON.stringify(method).includes('__n08GpuBatchTrace'));
assert(!JSON.stringify(method).includes('--trace-compound-cost'));
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'input-game-picking','ORDINARY_GAME_INPUT_WITHOUT_UNUSED_EDITOR_PICKING_NOT_PHYSICAL_QUALIFICATION'","'input-diagnostics-off','ORDINARY_INPUT_WITHOUT_OPTIONAL_STAGE_PROFILING_NARROW_UPPER_BOUND'");
replace("await evaluate('window.__n08FenceTrace.begin()');",`state.optionalDiagnostics=await evaluate('({fence:typeof window.__n08FenceTrace,gpu:typeof window.__n08GpuBatchTrace,schedule:typeof window.__n08ScheduleTrace,drawControl:typeof window.__n08DrawControl})');assert.deepEqual(state.optionalDiagnostics,{fence:'undefined',gpu:'undefined',schedule:'undefined',drawControl:'undefined'});assert(state.runningProcesses.nativeIdentities.length>0);for(const native of state.runningProcesses.nativeIdentities)assert(!native.args.includes('--trace-compound-cost'));`);
replace("if(index===19){state.presentationInputTrace=await evaluate('(()=>{window.__n08FenceTrace.end();return window.__n08FenceTrace.report();})()');assert.equal(state.presentationInputTrace.overflow,0);}",'');
replace("    for(const name of ['schedule-timeline.json','native-compound-cost.jsonl','native-compound-cost-receipt.json']){const path=join(out,name);assert(existsSync(path));artifacts.push(path);}","    state.optionalStageReports='NOT_ENABLED';");
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,receipt,contract].map(p=>JSON.stringify(p)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-diagnostics-off-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),receipt,receiptSha256:hashFile(receipt),contract,contractSha256:hashFile(contract),edits,buildMethod:method.path,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
