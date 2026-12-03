/** Use the existing ordinary harness with explicit three-file substitutions. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const mode=process.argv.splice(2,1)[0];assert(['build','capture','picture'].includes(mode));
const accepted=JSON.parse(readFileSync('artifacts/engine-product/N08/demand-matrix-reuse-source-check.json','utf8')).sources;
accepted[resolve('studio/electron/renderer/skin-output-certificate.ts')]='6f5fb7291d133abdcfd69184f3404f14f02564b97e854eb898f057cdcad1cb60';
for(const[p,h]of Object.entries(accepted))assert.equal(hashFile(p),h,p);
const source=resolve('scripts/engine-product/'+({build:'prepare-block128-production.mjs',capture:'capture-block128-promoted.mjs',picture:'check-block128-integration.mjs'}[mode]));
let code=readFileSync(source,'utf8');
if(mode==='picture'){
 const pattern='(skin-output-certificate|selected-skin-output-pool)[.]ts$';assert.equal(code.split(pattern).length,2);
 code=code.replace(pattern,'(native-controller-palette|native-controller-render|native-controller-number-admission)[.]ts$')
  .replace("'block128-picture','ISOLATED_BLOCK128_GAME_SCENE_IDLE_RESIZE_DEVICE_PIXELS'","'palette-owned-picture','ISOLATED_OWNER_PROOF_GAME_SCENE_IDLE_RESIZE_DEVICE_PIXELS'")
  .replace("resolve('docs/development/contracts/N08-CERTIFICATE-BLOCK128.json')","resolve('docs/development/contracts/N08-PALETTE-OWNED-ADMISSION.json')");
}else{
 const anchor="for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)";assert.equal(code.split(anchor).length,2);
 code=code.replace(anchor,()=>'Object.assign(promoted,'+JSON.stringify(accepted)+');\n'+anchor);
 if(mode==='capture')code=code.replace("'block128-production','ORDINARY120_PRODUCTION_BLOCK128_FULL_UPPER_BOUND'","'palette-owned-ordinary','ORDINARY120_PRIVATE_OWNER_PROOF_FULL_UPPER_BOUND'");
}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/palette-owned-'+mode+'-adapter-')),generated=join(out,mode+'.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),accepted,mode,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
