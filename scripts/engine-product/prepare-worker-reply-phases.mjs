/** Compose all isolated host hooks with Worker boundaries; production remains untouched. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
import {hostReceiptPatches} from './host-receipt-patches.mjs';
import {workerReplyPatches} from './worker-reply-patches.mjs';
const source=resolve('scripts/engine-product/prepare-host-wait-phases.mjs');let code=readFileSync(source,'utf8');
const patches=[
 ['N08-HOST-WAIT-PHASES.json','N08-WORKER-REPLY-PHASES.json'],
 ['for(const[name,edits]of Object.entries(patches)){','Object.assign(patches,'+JSON.stringify({...hostReceiptPatches,...workerReplyPatches})+');\nfor(const[name,edits]of Object.entries(patches)){'],
 ['new HostWaitObserver();','new HostWaitObserver({capacity:196608});'],
 ['[import.meta.filename,observer,contract]',`[import.meta.filename,observer,contract,${[import.meta.filename,source,resolve('scripts/engine-product/host-receipt-patches.mjs'),resolve('scripts/engine-product/worker-reply-patches.mjs'),resolve('scripts/engine-product/worker-wait-observer.mjs')].map(p=>JSON.stringify(p)).join(',')}]`],
 ['hostWaitPhases:true,','hostWaitPhases:true, hostReceiptPhases:true, workerReplyPhases:true,'],
];
for(const[a,b]of patches){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/worker-reply-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
