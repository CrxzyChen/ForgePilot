/** Full current ordinary app with a single certificate candidate substitution. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const manifestPath=resolve(process.argv[6]),manifest=JSON.parse(readFileSync(manifestPath,'utf8')),arm=process.argv[7];assert(['A','B'].includes(arm));
assert.equal(hashFile(manifest.candidate),manifest.sha256);assert.equal(hashFile(manifest.source.path),manifest.source.sha256);
const source=resolve('scripts/engine-product/prepare-worker-ordinary-profile.mjs'),contract=resolve('docs/development/contracts/N08-CERTIFICATE-RASTER-TRANSFER-INTEGRATION.json');let code=readFileSync(source,'utf8');
const changes=[
 ["resolve('studio/electron/renderer/EngineViewport.tsx')","resolve('studio/electron/renderer/skin-output-certificate.ts')"],
 ["rendererBackend:'${arm==='B'?'worker':'direct'}',workerPreparation:'${arm==='B'?'before-host-ack/1':'none'}'","rendererBackend:'direct',workerPreparation:'none',certificateTransfer:'${arm==='B'?'integer-raster/1':'pixel-unpack/1'}'"],
 ["const bound=[import.meta.filename,contract,manifestPath,manifest.candidate];",`const bound=[import.meta.filename,contract,manifestPath,manifest.candidate,${JSON.stringify(import.meta.filename)},${JSON.stringify(contract)}];`],
];
for(const[a,b]of changes){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certificate-raster-transfer-profile-')),generated=join(out,'prepare.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),changes,arm,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
