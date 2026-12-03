/** The transform must return changed modules to Vite, preserving input bindings. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-host-input-trace.mjs');
let code=readFileSync(source,'utf8');
const before="hook+'\\n  code=globalThis.__n08HostTransform(code,file,edits);'";
const after="hook+'\\n  const traced=globalThis.__n08HostTransform(code,file,edits);if(traced!==code){const path=resolve(file);inputs.add(path);bindings[path]=hashFile(path);return traced;}'";
assert.equal(code.split(before).length,2);code=code.replace(before,after);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/host-input-build-checked-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),before,after,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
