import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-worker-ordinary-profile.mjs'),contract=resolve('docs/development/contracts/N08-WORKER-HANDOFF-TIMELINE.json');
let code=readFileSync(source,'utf8');
const marker='const anchor=';assert.equal(code.split(marker).length,2);
const patches=[
 ["'worker-ordinary-profile-window'","'worker-handoff-timeline'"],
 ["assert(captured, 'DRAW_CAPTURE_TIMEOUT');", "assert(captured, 'DRAW_CAPTURE_TIMEOUT');state.hostHandoffTimeline=await evaluate('window.__n08HandoffTimeline.report()');"],
];
code=code.replace(marker,()=>`patches.push(...${JSON.stringify(patches)});\nconst anchor=`);
code=code.replace('[import.meta.filename,source,contract].map','['+[import.meta.filename,contract].map(p=>JSON.stringify(p)).join(',')+',import.meta.filename,source,contract].map');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/worker-handoff-capture-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),contract,patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
