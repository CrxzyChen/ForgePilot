/** Observe new complete GPU batches without a second runtime resume at the warm boundary. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('artifacts/engine-product/N08/controller-gpu-capture-adapter-W7QzVp/capture.mjs');
const priorPath=resolve('artifacts/engine-functional/N08/early-candidate-timeline/run-zwdJK6/result.json'),prior=JSON.parse(readFileSync(priorPath,'utf8'));
assert.equal(prior.status,'FAIL');assert.deepEqual(prior.changedInputs,[]);assert.equal(hashFile(source),prior.hashes[source]);
const contract=resolve('docs/development/contracts/N08-CONTROLLER-GPU-CONTINUOUS-WINDOW.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/controller-gpu-continuous-adapter-'));
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
const begin=code.indexOf('    state.warmupResumed='),end=code.indexOf("    await wait('window.__n08Audio()",begin);assert(begin>0&&end>begin);
replace(code.slice(begin,end),`    state.warmupResumed=await command('runtime.resume',{continuous:true});assert.equal(state.warmupResumed.status,'running');
    await wait('window.__n08Tick>=600||window.__n08RuntimeStatus!=="running"',30);
    state.warmup=await evaluate('({tick:window.__n08Tick,status:window.__n08RuntimeStatus,continuous:true,drained:false})');saveState();
    if(state.warmup.status!=='running'){state.failedRuntime=await command('runtime.read_state');saveState();}
    assert.equal(state.warmup.status,'running');assert(state.warmup.tick>=600);
    await evaluate('window.__n08FenceTrace.begin()');assert(await evaluate('window.__n08BeginDraws()'));
`);
replace("'early-candidate-timeline','ORDINARY_FENCE_TIMELINE_DIAGNOSTIC_NOT_QUALIFICATION'","'controller-gpu-continuous-timeline','CONTINUOUS_WARM_GPU_INTERVAL_NOT_RESUME_OR_FRAME_QUALIFICATION'");
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,priorPath,contract].map(p=>JSON.stringify(p)).join(',')+',');
const generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),priorPath,priorSha256:hashFile(priorPath),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
