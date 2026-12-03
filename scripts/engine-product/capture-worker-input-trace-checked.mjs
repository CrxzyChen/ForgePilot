import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-worker-input-trace.mjs');let code=readFileSync(source,'utf8');
const patches=[["Array(6).fill('native-project-session.ts')","Array(7).fill('native-project-session.ts')"],["Array(6).fill('native-runtime-client.ts')","Array(7).fill('native-runtime-client.ts')"],['assert.equal(method.edits.length,34);','assert.equal(method.edits.length,36);'],['editCount:34','editCount:36']];
for(const [a,b]of patches){assert.equal(code.split(a).length,2);code=code.replace(a,b);}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/worker-input-capture-checked-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),patches,generated,generatedSha256:hashFile(generated),reason:'Client and project session also appear in one worker bundle, for seven each.'},null,2));
await import(pathToFileURL(generated).href);
