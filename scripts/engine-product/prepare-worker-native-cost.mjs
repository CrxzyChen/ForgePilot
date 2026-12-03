import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-worker-reply-phases.mjs');
let code=readFileSync(source,'utf8');
const patches=[
 ['N08-WORKER-REPLY-PHASES.json','N08-WORKER-NATIVE-COST.json'],
 ['JSON.stringify({...hostReceiptPatches,...workerReplyPatches})','JSON.stringify(workerNativeCostPatches)'],
 ['const source=resolve(',`import {workerNativeCostPatches} from ${JSON.stringify(pathToFileURL(resolve('scripts/engine-product/worker-native-cost-patches.mjs')).href)};\nconst source=resolve(`],
 ["resolve('scripts/engine-product/worker-wait-observer.mjs')",
  `resolve('scripts/engine-product/worker-wait-observer.mjs'),${JSON.stringify(import.meta.filename)},${JSON.stringify(source)},resolve('scripts/engine-product/worker-native-cost-patches.mjs')`],
 ['workerReplyPhases:true,','workerReplyPhases:true, workerNativeCost:true,'],
];
for(const[a,b]of patches){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/worker-native-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
