import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-render-worker-picture-window.mjs');
let code=readFileSync(source,'utf8');
const before="const contract='docs/development/contracts/N08-RENDER-WORKER-PICTURE.json'";
assert.equal(code.split(before).length,2);
// Freeze the importing viewport with the renderer, so the reference has a
// consistent module interface. Keep every original pixel/lifecycle assertion.
code=code.replace(before,"const contract='docs/development/contracts/N08-MAIN-FENCE-AGE-PREPARATION.json'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/main-fence-age-window-adapter-')),generated=join(out,'check.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),before,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
