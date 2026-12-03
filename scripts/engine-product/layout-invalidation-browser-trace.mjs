/** Derive the sealed 64RAF observer, taking node identities only after tracing. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/native-call-decoder128-browser-trace.mjs');
let code=readFileSync(source,'utf8');
const edits=[
 ["'blink'];","'blink','disabled-by-default-devtools.timeline.invalidationTracking','disabled-by-default-devtools.timeline.stack'];"],
 ['rafs:128','rafs:64'],['scalar.frames,128','scalar.frames,64'],
 ["const result={status:'SEALED'","const dom=await cdp.call('DOMSnapshot.captureSnapshot',{computedStyles:[],includePaintOrder:true});writeFileSync(join(out,'browser-dom-snapshot.json'),JSON.stringify(dom));const result={status:'SEALED'"],
 ['Current ordinary128RAF','Current ordinary64RAF'],
];
for(const[a,b]of edits){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
const out=mkdtempSync(resolve('artifacts/engine-product/N08/layout-invalidation-observer-')),generated=join(out,'observer.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
export const {createCadenceBrowserTrace}=await import(pathToFileURL(generated).href);
