/** Current source bindings, original host/renderer timestamp instrumentation. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/input-stage-refresh.mjs');
let code=readFileSync(source,'utf8');
assert.equal(code.split('N08-INPUT-STAGE-REFRESH.json').length,4);
code=code.replaceAll('N08-INPUT-STAGE-REFRESH.json','N08-RETAINED-NATIVE-TASKS.json');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/retained-native-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
