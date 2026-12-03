/** Keep the full window gate; validate the explicitly changed process topology. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-studio-engine-profile.mjs');
const contract=resolve('docs/development/contracts/N08-SESSION-SCHEDULE.json');
let code=readFileSync(source,'utf8');
const before="assert(state.runningProcesses.nativeIdentities.some(r => r.args.includes('--host-schedule')), 'SCHEDULER_PROCESS_NOT_OBSERVED'); assert(state.runningProcesses.nativeIdentities.some(r => !r.args.includes('--host-schedule')), 'EXECUTION_PROCESS_NOT_OBSERVED');";
const after="assert.equal(state.runningProcesses.nativeIdentities.length,1,'ONE_COLOCATED_EXECUTION_OWNER_REQUIRED'); assert(state.runningProcesses.nativeIdentities.every(r=>!r.args.includes('--host-schedule')),'SEPARATE_CLOCK_PROCESS_FORBIDDEN');";
const patches=[[before,after],["'studio-engine-profile-window'","'session-schedule-window'"]];
const anchor='code = code.replace(/(^import';
assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,patches.map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n')+
 `\nreplace("[process.argv[1],import.meta.filename,",${JSON.stringify("[process.argv[1],import.meta.filename,"+[import.meta.filename,source,contract].map(p=>JSON.stringify(p)).join(',')+',')});\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,path)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),path)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/session-schedule-window-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),contract,contractSha256:hashFile(contract),
 patches,generated,generatedSha256:hashFile(generated),scope:'All original4200draw/600warm/3600measured,12negative controls,pause,ownership and retirement assertions retained. Two native process roles replaced by one same-binary execution owner with no standalone clock.'},null,2));
await import(pathToFileURL(generated).href);
