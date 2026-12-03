/** Exact120-input pixel harness with one bounded postwarmup browser trace. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const contract=resolve('docs/development/contracts/N08-INPUT-CRITICAL-WINDOW.json'),spec=read(contract);
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const prepared=read(resolve(process.argv[2]));
const method=Object.keys(prepared.artifactHashes).filter(p=>p.endsWith('method.json')).map(read).find(m=>m.identity==='n08-studio-window-clock-build-method/1');
assert(method?.fullOrdinaryBuild);const counts={};
for(const r of method.edits)counts[basename(r.path)]=(counts[basename(r.path)]??0)+1;
assert.deepEqual(counts,spec.expectedMethodCounts);
assert(!JSON.stringify(method).includes('__n08GpuBatchTrace'));assert(!JSON.stringify(method).includes('--trace-compound-cost'));
const source=resolve('artifacts/engine-product/N08/input-diagnostics-off-adapter-9HwI6k/capture.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});}
const helper=resolve('scripts/engine-product/layout-invalidation-browser-trace.mjs');
replace("import assert from 'node:assert/strict';","import assert from 'node:assert/strict';\nimport {createCadenceBrowserTrace} from "+JSON.stringify(pathToFileURL(helper).href)+";");
replace('let child, terminal = false, exitPromise, cdp, mainCdp, normal = false;','let child, terminal = false, exitPromise, cdp, mainCdp, normal = false,inputTrace;');
replace('  let id = 0; const waiting = new Map();','  let id = 0; const waiting = new Map(),notifications=new Map();');
replace('const value = JSON.parse(event.data), pending = waiting.get(value.id);',"const value = JSON.parse(event.data);if(value.method){notifications.get(value.method)?.(value.params);return;}const pending=waiting.get(value.id);");
replace('  return { call(method, params = {})',"  return { on(method,listener){assert(!notifications.has(method));notifications.set(method,listener);return()=>notifications.delete(method);},call(method, params = {})");
replace("    const count=state.inputMode==='manual'?4:120;","    assert.equal(state.inputMode,'continuous');inputTrace=createCadenceBrowserTrace(cdp,evaluate,out);await inputTrace.start();state.runningProcesses=snapshot();const count=120;");
replace('assert.equal(row.after.resourceError,null);saveState();',
 `assert.equal(row.after.resourceError,null);saveState();
      if(!state.inputTrace&&await evaluate('window.__n08Cadence.report().status')==='CAPTURED'){
        state.inputTrace=await inputTrace.stop();state.inputTraceStoppedAfter=index;
        for(const name of ['cadence-browser-config.json','cadence-browser-trace.json','cadence-browser-result.json','cadence-scalar.json','browser-dom-snapshot.json'])artifacts.push(join(out,name));
      }`);
replace('    mainCdp.close();mainCdp=undefined;', "    assert.equal(state.inputTrace?.status,'SEALED');mainCdp.close();mainCdp=undefined;");
replace("'selection-animation-key-ordinary','ORDINARY120_SELECTION_KEY_FULL_UPPER_BOUND'","'input-critical-window','POSTWARMUP64RAF_INPUT_CRITICAL_PATH_DIAGNOSTIC_ORIGINAL120'");
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,contract,helper].map(p=>JSON.stringify(p)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-critical-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,source,sourceSha256:hashFile(source),methodCounts:counts,edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
