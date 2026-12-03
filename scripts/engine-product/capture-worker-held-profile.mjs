import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-worker-ordinary-profile.mjs'),contract=resolve('docs/development/contracts/N08-WORKER-HELD-BACKBUFFER.json');let code=readFileSync(source,'utf8');
const patches=[
 ["'worker-ordinary-profile-window'","'worker-held-profile-window'"],
 ["state.workerAfterStop=await evaluate('window.__n08WorkerLifetimes()');", "state.workerAfterStop=await evaluate('window.__n08WorkerLifetimes()');if(p.profile.rendererBackend==='worker'){const retired=state.workerAfterStop.filter(r=>r.phase==='retired');assert.equal(retired.length,1);const h=retired[0].reply.heldPresentation;assert(h.heldPictures>0&&h.heldTransfers>0);assert(h.heldPictures-h.heldTransfers<=1);assert(h.heldPixelBytes>=0&&h.heldPixelBytes<=1280*720*4);}"],
];
const marker='const anchor=';assert.equal(code.split(marker).length,2);code=code.replace(marker,()=>`patches.push(...${JSON.stringify(patches)});\nconst anchor=`);
code=code.replace('[import.meta.filename,source,contract].map','['+[import.meta.filename,contract].map(p=>JSON.stringify(p)).join(',')+',import.meta.filename,source,contract].map');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/worker-held-profile-capture-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),contract,patches,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
