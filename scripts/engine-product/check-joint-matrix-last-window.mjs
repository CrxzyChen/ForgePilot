import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-joint-matrix-reuse-window.mjs');let code=readFileSync(source,'utf8');
assert.equal(code.split('N08-JOINT-MATRIX-REUSE.json').length,2);code=code.replace('N08-JOINT-MATRIX-REUSE.json','N08-JOINT-MATRIX-REUSE-LAST-LANE.json').replace("'joint-matrix-reuse-window'","'joint-matrix-last-lane-window'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/joint-matrix-last-window-adapter-')),generated=join(out,'check.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
