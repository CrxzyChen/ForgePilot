/** Observe current production queue boundaries; no scheduling policy change. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-current-presentation-queue.mjs');
const contract=resolve('docs/development/contracts/N08-RETAINED-BROWSER-QUEUE.json');
let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after,count=1)=>{assert.equal(code.split(before).length,count+1,before);code=code.replaceAll(before,after);edits.push({before,after,count});};
replace('N08-CURRENT-PRESENTATION-QUEUE.json','N08-RETAINED-BROWSER-QUEUE.json');
replace('snapshot:pending.input.snapshot,regions:step.value','snapshot:pending.input.snapshot,presentationEpoch:pending.input.presentationEpoch,regions:step.value',2);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/retained-browser-queue-build-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
