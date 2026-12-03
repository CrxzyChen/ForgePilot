/** Refine actual fresh-output submission; keep original GPU operations. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-target-output-parts.mjs');
let code=readFileSync(source,'utf8').replaceAll('N08-TARGET-OUTPUT-PARTS.json','N08-OUTPUT-SUBMISSION-PARTS.json');
const additions=[
 ['    const certificateMetadata=pending.length*64;', '    let submitAt=observer?.activeNow()??0;const submitPart=(name:string)=>{if(observer){const now=observer.activeNow();observer.cost("output_submit_"+name,now-submitAt);submitAt=now;}};const certificateMetadata=pending.length*64;'],
 ['      if(pending.some(row=>row.plan.morph)){', '      submitPart("setup");if(pending.some(row=>row.plan.morph)){'],
 ['      if(deferred&&needed){', '      submitPart("deformation");if(deferred&&needed){'],
 ['      if(certificate){\n        certificate.enqueue(', '      submitPart("gather");if(certificate){\n        certificate.enqueue('],
 ['      outputPart("submission");if(deferred){this.pendingPayload=', '      submitPart("certificate");outputPart("submission");if(deferred){this.pendingPayload='],
];
const anchor='// These strings are interpreted inside the derived GL hook template once more.';
assert.equal(code.split(anchor).length,2);code=code.replace(anchor,'patches.push(...'+JSON.stringify(additions)+');\n'+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/output-submission-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),generated,generatedSha256:hashFile(generated),additions},null,2));
await import(pathToFileURL(generated).href);
