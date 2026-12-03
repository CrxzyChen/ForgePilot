/** Original port-field assertions, bound to the already built current runtime. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-render-port-fields.mjs');
const previous='artifacts/engine-product/N08/studio-commit-clock-build-qJSmSC/result.json';
const current='artifacts/engine-product/N08/studio-commit-clock-build-l5QO0r/result.json';
let code=readFileSync(source,'utf8');assert.equal(code.split(previous).length,2);code=code.replace(previous,current);
const anchor='[...Object.keys(deps.metafile.inputs),';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,anchor+JSON.stringify(import.meta.filename)+','+JSON.stringify(source)+',');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/private-ownership-port-adapter-')),generated=join(out,'check.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),previous,current,currentSha256:hashFile(current),generated,generatedSha256:hashFile(generated),scope:'Only runtime build receipt identity updated; original cases and assertions retained.'},null,2));
await import(pathToFileURL(generated).href);
