/** Original full ordinary window gate, adding only the sealed host phase artifact. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-COMMIT-GAP-TAIL.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const source=resolve('scripts/engine-product/check-studio-engine-profile.mjs');let code=readFileSync(source,'utf8');
const patches=[
 ["'studio-engine-profile-window', 'CURRENT_ENGINE_LOAD_600_WARM_3600_MEASURED_NOT_FULL_QUALIFICATION'",
  "'commit-gap-tail','ORDINARY4200_CONSECUTIVE_COMMIT_AND_MAIN_GC_DIAGNOSTIC_NOT_QUALIFICATION'"],
 ['    cdp?.close(); saveState();',`    cdp?.close();const hostPath=join(out,'host-wait-phases.json');
    if(existsSync(hostPath)){artifacts.push(hostPath);state.hostWait={path:hostPath,sha256:hashFile(hostPath)};}saveState();`],
 ['[process.argv[1],import.meta.filename,',`[process.argv[1],import.meta.filename,${[import.meta.filename,contract].map(p=>JSON.stringify(p)).join(',')},`],
];
const anchor='code = code.replace(/';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,()=>patches.map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n')+'\n'+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/commit-gap-tail-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
