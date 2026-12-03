/** Original ordinary window gate plus bounded diagnostic artifacts. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-SESSION-WORKER-DELIVERY-WAIT.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const source=resolve('scripts/engine-product/check-studio-engine-profile.mjs');let code=readFileSync(source,'utf8');
const patches=[
 ["'studio-engine-profile-window', 'CURRENT_ENGINE_LOAD_600_WARM_3600_MEASURED_NOT_FULL_QUALIFICATION'",
  "'session-worker-delivery','ORDINARY4200_WORKER_DELIVERY_MAIN_GC_DIAGNOSTIC_NOT_QUALIFICATION'"],
 ["assert(state.runningProcesses.nativeIdentities.some(r => r.args.includes('--host-schedule')), 'SCHEDULER_PROCESS_NOT_OBSERVED'); assert(state.runningProcesses.nativeIdentities.some(r => !r.args.includes('--host-schedule')), 'EXECUTION_PROCESS_NOT_OBSERVED');",
  "assert.equal(state.runningProcesses.nativeIdentities.length,1,'ONE_COLOCATED_EXECUTION_OWNER_REQUIRED'); assert(state.runningProcesses.nativeIdentities.every(r=>!r.args.includes('--host-schedule')),'SEPARATE_CLOCK_PROCESS_FORBIDDEN');"],
 ['    cdp?.close(); saveState();',`    cdp?.close();
    for(const name of ['session-main-wait.json','session-main-wait-error.json']){const p=join(out,name);if(existsSync(p))artifacts.push(p);}
    saveState();`],
 ['[process.argv[1],import.meta.filename,',`[process.argv[1],import.meta.filename,${[import.meta.filename,contract].map(p=>JSON.stringify(p)).join(',')},`],
];
const anchor='code = code.replace(/';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,()=>patches.map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n')+'\n'+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/session-worker-delivery-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
