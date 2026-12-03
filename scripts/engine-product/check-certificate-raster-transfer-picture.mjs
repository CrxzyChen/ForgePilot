/** Original current Game/Scene/pointer/device oracle with one certificate overlay. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-block128-integration.mjs');let code=readFileSync(source,'utf8');
const changes=[
 ['(skin-output-certificate|selected-skin-output-pool)[.]ts$','skin-output-certificate[.]ts$'],
 ["'block128-picture','ISOLATED_BLOCK128_GAME_SCENE_IDLE_RESIZE_DEVICE_PIXELS'","'certificate-raster-transfer-picture','CURRENT_INTEGER_RASTER_TRANSFER_GAME_SCENE_DEVICE_ORACLE'"],
 ["resolve('docs/development/contracts/N08-CERTIFICATE-BLOCK128.json')","resolve('docs/development/contracts/N08-CERTIFICATE-RASTER-TRANSFER-INTEGRATION.json')"],
];
for(const[a,b]of changes){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/certificate-raster-transfer-picture-')),generated=join(out,'check.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),changes,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
