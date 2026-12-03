/** Preserve original4200 lifecycle and record64RAF layout writer attribution. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-cadence-selective.mjs');
let code=readFileSync(source,'utf8');
const edits=[
 ['N08-CADENCE-BROWSER-SELECTIVE.json','N08-LAYOUT-INVALIDATION-SCOPES.json'],
 ['scripts/engine-product/cadence-browser-trace-selective.mjs','scripts/engine-product/layout-invalidation-browser-trace.mjs'],
 ["'cadence-browser-selective','PASSIVE256RAF_BROWSER_DIAGNOSTIC_ORIGINAL4200_LIFECYCLE'","'layout-invalidation-scopes','LAYOUT_WRITER64RAF_ORIGINAL4200_LIFECYCLE'"],
 ["'cadence-scalar.json']","'cadence-scalar.json','browser-dom-snapshot.json']"],
];
for(const[a,b]of edits){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/layout-invalidation-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
