import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
import {kinds,transforms} from './cold-worker-stage-hooks.mjs';
const source=resolve('scripts/engine-product/prepare-cold-schedule-stages.mjs'),contract=resolve('docs/development/contracts/N08-COLD-WORKER-STAGES.json'),hooks=resolve('scripts/engine-product/cold-worker-stage-hooks.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('const init=phases.init',`for(const item of ${JSON.stringify(transforms)}){const existing=phases.transforms.find(r=>r.file===item.file);if(existing)existing.edits.push(...item.edits);else phases.transforms.push(item);}\nconst init=phases.init`);
replace("6:'pulse-gap',7:'main-render-admission',8:'main-reply-admission'","6:'pulse-gap',7:'main-render-admission',8:'main-reply-admission',"+Object.entries(kinds).map(([k,v])=>`${k}:'${v}'`).join(','));
replace('[contract,schedule,extracted,import.meta.filename]','[contract,schedule,extracted,import.meta.filename,'+[source,contract,hooks,import.meta.filename].map(p=>JSON.stringify(p)).join(',')+']');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/cold-worker-build-adapter-')),generated=join(out,'prepare.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),hooks,hooksSha256:hashFile(hooks),generated,generatedSha256:hashFile(generated),edits},null,2));
await import(pathToFileURL(generated).href);
