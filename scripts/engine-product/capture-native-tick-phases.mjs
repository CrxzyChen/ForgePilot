/** Preserve original120 checks; permit exactly32+32 bounded native phase rows. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-NATIVE-TICK-PHASES.json');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),row.sha256,row.path);
const source=resolve('scripts/engine-product/capture-native-roundtrip-trace.mjs');let code=readFileSync(source,'utf8');
const patches=[["'native-roundtrip-trace','FULL120_NATIVE_WORKER_ROUNDTRIP_DIAGNOSTIC'","'native-tick-phases','FULL120_ISOLATED_NATIVE_TICK_PHASE_DIAGNOSTIC'"],["split(String.fromCharCode(10)).length,128)","split(String.fromCharCode(10)).length,192)"]];
for(const[a,b]of patches){assert.equal(code.split(a).length,2);code=code.replace(a,b);}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-tick-phases-capture-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),contract,contractSha256:hashFile(contract),patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
