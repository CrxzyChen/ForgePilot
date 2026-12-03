/** Full original pixels with the additional bounded visibility partition. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-controller-demand-parts.mjs');
let code=readFileSync(source,'utf8');
assert(code.includes('N08-CONTROLLER-DEMAND-PARTS.json'));
code=code.replaceAll('N08-CONTROLLER-DEMAND-PARTS.json','N08-CONTROLLER-VISIBILITY-PARTS.json').replaceAll("'controller-demand-parts'","'controller-visibility-parts'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/controller-visibility-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
