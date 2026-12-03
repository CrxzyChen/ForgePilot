/** Original real scene, pointer, idle, resize and device-loss image assertions. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-block128-integration.mjs');
let code=readFileSync(source,'utf8');
const before='(skin-output-certificate|selected-skin-output-pool)[.]ts$';assert.equal(code.split(before).length,2);
code=code.replace(before,'(native-controller-bounds|controller-frame-bounds-cache)[.]ts$')
 .replace("'block128-picture','ISOLATED_BLOCK128_GAME_SCENE_IDLE_RESIZE_DEVICE_PIXELS'","'bounds-joint-picture','ISOLATED_BOUNDS_JOINT_REUSE_IDLE_RESIZE_DEVICE_PIXELS'")
 .replace("resolve('docs/development/contracts/N08-CERTIFICATE-BLOCK128.json')","resolve('docs/development/contracts/N08-BOUNDS-JOINT-REUSE-FLAT.json')");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/bounds-joint-picture-adapter-')),generated=join(out,'check.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
