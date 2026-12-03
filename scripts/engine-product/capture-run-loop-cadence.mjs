/** Current one-process ordinary owner; original 4200 draws plus passive 256 RAFs. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-studio-engine-profile.mjs');
const contract=resolve('docs/development/contracts/N08-RUN-LOOP-CADENCE.json');
const helper=resolve('scripts/engine-product/cadence-passive-observer.mjs');
for(const[p,h]of Object.entries(JSON.parse(readFileSync(contract,'utf8')).sourceHashes))assert.equal(hashFile(p),h,p);
let code=readFileSync(source,'utf8');
const patches=[
 ["assert(state.runningProcesses.nativeIdentities.some(r => r.args.includes('--host-schedule')), 'SCHEDULER_PROCESS_NOT_OBSERVED'); assert(state.runningProcesses.nativeIdentities.some(r => !r.args.includes('--host-schedule')), 'EXECUTION_PROCESS_NOT_OBSERVED');",
  "assert.equal(state.runningProcesses.nativeIdentities.length,1,'ONE_NATIVE_OWNER');assert(state.runningProcesses.nativeIdentities[0].args.includes('--run-loop'),'AUTONOMOUS_RUN_LOOP_REQUIRED');"],
 ["'studio-engine-profile-window'","'run-loop-cadence'"],
 ["import assert from 'node:assert/strict';","import assert from 'node:assert/strict';\nimport {createCadenceBrowserTrace} from "+JSON.stringify(pathToFileURL(helper).href)+";"],
 ['let child, terminal = false, exitPromise, cdp, normal = false;','let child, terminal = false, exitPromise, cdp, normal = false,cadenceTrace;'],
 ["assert(await evaluate('window.__n08BeginDraws()')); await command('runtime.resume', { continuous: true });",
  "assert(await evaluate('window.__n08BeginDraws()'));state.glAttributes=await evaluate('document.querySelector(\".game-runtime-editor .engine-viewport-webgl\").getContext(\"webgl2\").getContextAttributes()');assert(state.glAttributes.preserveDrawingBuffer&&!state.glAttributes.desynchronized);cadenceTrace=createCadenceBrowserTrace(cdp,evaluate,out);await cadenceTrace.start();await command('runtime.resume', { continuous: true });"],
 ["      assert.notEqual(progress.status,'INVALID',JSON.stringify(progress));",
  "      if(!state.cadenceTrace&&await evaluate('window.__n08Cadence.report().status')==='CAPTURED'){state.cadenceTrace=await cadenceTrace.stop();artifacts.push(join(out,'cadence-passive-result.json'));}\n      assert.notEqual(progress.status,'INVALID',JSON.stringify(progress));"],
 ['if (progress.frames >= 160 && !state.runningProcesses)','if (progress.frames >= 160 && state.cadenceTrace && !state.runningProcesses)'],
 ["assert(captured, 'DRAW_CAPTURE_TIMEOUT');","assert(captured, 'DRAW_CAPTURE_TIMEOUT');assert.equal(state.cadenceTrace?.status,'SEALED');"],
];
const anchor='code = code.replace(/(^import';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,patches.map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n')+
 `\nreplace("[process.argv[1],import.meta.filename,",${JSON.stringify("[process.argv[1],import.meta.filename,"+[import.meta.filename,source,contract,helper].map(p=>JSON.stringify(p)).join(',')+',')});\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,path)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),path)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/run-loop-cadence-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),contract,contractSha256:hashFile(contract),patches,generated,generatedSha256:hashFile(generated),scope:'Current autonomous native owner; original4200 draws/600warm/3600measured/12negative controls/retirement unchanged. Passive first256RAF diagnostic, not steady-state or GPU execution time.'},null,2));
await import(pathToFileURL(generated).href);
