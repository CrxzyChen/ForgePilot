/** Retain the original failed build and add required existing trace observers. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-port-stage-trace.mjs');
let code=readFileSync(source,'utf8');
const before="const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');";
assert.equal(code.split(before).length,2);
code=code.replace(before,"const source=resolve('scripts/engine-product/prepare-geometry-trace.mjs');");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/port-stage-observer-repair-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated),reason:'First capture failed before input because ordinary builder omitted existing fence and host observers.'},null,2));
await import(pathToFileURL(generated).href);
