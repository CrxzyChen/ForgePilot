/** Run the unchanged CPU sampler through the latest exact ordinary collector. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const source = resolve('scripts/engine-product/profile-studio-engine-renderer.mjs');
const collector = resolve('artifacts/engine-product/N08/engine-profile-collector-f7fc4g/capture.mjs');
const receipt = resolve('artifacts/engine-functional/N08/studio-engine-profile-window/run-x2qHv0/result.json');
const contract = resolve('docs/development/contracts/N08-STABLE-ANIMATION-RENDERER-CPU.json');
const out = mkdtempSync(resolve('artifacts/engine-product/N08/stable-animation-renderer-adapter-'));
let code = readFileSync(source, 'utf8');
function replace(before, after) { assert.equal(code.split(before).length, 2); code = code.replace(before, after); }
replace("resolve('artifacts/engine-product/N08/engine-profile-collector-ocgUNJ/capture.mjs')", JSON.stringify(collector));
replace("resolve('artifacts/engine-functional/N08/studio-engine-profile-window/run-fTP9TR/result.json')", JSON.stringify(receipt));
replace("resolve('docs/development/contracts/N08-ENGINE-PROFILE-CURRENT-RENDERER.json')", JSON.stringify(contract));
replace('const generated=join(out,', `code=code.replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+${JSON.stringify([source, import.meta.filename].map(p => JSON.stringify(p)).join(',') + ',')});\nconst generated=join(out,`);
code = code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm, (_m, prefix, _q, p) => prefix + JSON.stringify(pathToFileURL(resolve(dirname(source), p)).href));
const generated = join(out, 'profile.mjs'); writeFileSync(generated, code);
writeFileSync(join(out, 'derivation.json'), JSON.stringify({source, sourceSha256: hashFile(source), collector, collectorSha256: hashFile(collector), receipt, receiptSha256: hashFile(receipt), contract, contractSha256: hashFile(contract), generated, generatedSha256: hashFile(generated)}, null, 2));
await import(pathToFileURL(generated).href);
