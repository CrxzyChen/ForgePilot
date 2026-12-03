/** Keep original full120 capture and exact instance analysis on current sources. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-target-resource-parts.mjs');
let code=readFileSync(source,'utf8');
assert(code.includes('N08-TARGET-RESOURCE-PARTS.json'));
code=code.replaceAll('N08-TARGET-RESOURCE-PARTS.json','N08-CONTROLLER-DEMAND-PARTS.json').replaceAll("'target-resource-parts'","'controller-demand-parts'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/controller-demand-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
