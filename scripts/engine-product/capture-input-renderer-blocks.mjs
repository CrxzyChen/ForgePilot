/** Preserve original queue capture; repair only subnanosecond RAF comparison. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
assert.equal(process.argv[2],'capture');
const contract=resolve('docs/development/contracts/N08-INPUT-RENDERER-RAF-PRECISION.json');
const spec=JSON.parse(readFileSync(contract,'utf8')),source=resolve(spec.source.path);assert.equal(hashFile(source),spec.source.sha256);
let code=readFileSync(source,'utf8');const before='r[4]>=0&&r[4]<=r[1]',after='r[4]>=0&&r[4]<=r[1]+0.000001';
assert.equal(code.split(before).length,2);code=code.replace(before,after);
const marker="state.receiverTraceIdentity='n08-input-renderer-blocks/1';";
assert.equal(code.split(marker).length,2);code=code.replace(marker,marker+'state.rafClockPrecisionMs=0.000001;');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-renderer-precision-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated),edits:[{before,after},{before:marker,after:marker+'state.rafClockPrecisionMs=0.000001;'}]},null,2));
await import(pathToFileURL(generated).href);
