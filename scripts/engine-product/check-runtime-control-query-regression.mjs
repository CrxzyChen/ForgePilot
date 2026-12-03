/** Preserve original query assertions while selecting the current installed runtime. */
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-workspace-query-copy.mjs');
const prepared=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-MxxK0d/prepared.json');
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'artifacts/engine-product/N08/studio-engine-profile-prepared-fqan6j/prepared.json'",JSON.stringify(prepared));
replace('const artifacts=[oracle],inputs=[','const artifacts=[oracle],inputs=['+[source,import.meta.filename].map(p=>JSON.stringify(p)).join(',')+',');
code=code.replace(/(from\s*|import\(\s*)(['"])(\.{1,2}\/[^'"]+)\2/g,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/runtime-control-query-adapter-')),generated=join(out,'check.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),prepared,preparedSha256:hashFile(prepared),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
