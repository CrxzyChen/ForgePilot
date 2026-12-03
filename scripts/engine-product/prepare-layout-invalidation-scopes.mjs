/** Retain exact native scopes and use a shorter bounded invalidation window. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-native-ui-call-scopes-v2.mjs');
let code=readFileSync(source,'utf8');
const anchor='code=code.replace(anchor,replacement);';
assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,anchor+`
assert.equal(code.split('N08-NATIVE-UI-CALL-SCOPES.json').length,2);
assert.equal(code.split("'++frames===128'").length,2);
code=code.replace('N08-NATIVE-UI-CALL-SCOPES.json','N08-LAYOUT-INVALIDATION-SCOPES.json').replace("'++frames===128'","'++frames===64'");
`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/layout-invalidation-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
