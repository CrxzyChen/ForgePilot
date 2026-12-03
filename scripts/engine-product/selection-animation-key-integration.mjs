/** Isolated source replacements using unchanged ordinary and lifecycle checks. */
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const mode=process.argv.splice(2,1)[0];
assert(['build','capture','picture','content'].includes(mode));
const contract=resolve('docs/development/contracts/N08-SELECTION-ANIMATION-KEY.json');
const accepted={...JSON.parse(readFileSync('artifacts/engine-product/N08/demand-matrix-reuse-source-check.json','utf8')).sources};
accepted[resolve('studio/electron/renderer/skin-output-certificate.ts')]='6f5fb7291d133abdcfd69184f3404f14f02564b97e854eb898f057cdcad1cb60';
const promotion=JSON.parse(readFileSync(JSON.parse(readFileSync('artifacts/engine-product/N08/palette-owned-promotion-pointer.json','utf8')).path,'utf8'));
for(const r of promotion.sources)accepted[r.path]=r.sha256;
for(const[p,h]of Object.entries(accepted))assert.equal(hashFile(p),h,p);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/selection-animation-key-'+mode+'-adapter-'));
if(mode==='content'){
 const manifest=resolve(process.argv[2]),spec=JSON.parse(readFileSync(manifest,'utf8')),mapping=new Map();
 for(const r of spec.sources){assert.equal(hashFile(r.path),r.originalSha256);assert.equal(hashFile(r.candidate),r.sha256);mapping.set(resolve(r.path).toLowerCase(),r.candidate);}
 const hits=[];
 registerHooks({load(url,context,next){
  const original=next(url,context);
  if(!url.startsWith('file:'))return original;
  const candidate=mapping.get(fileURLToPath(url).toLowerCase());
  if(!candidate)return original;
  hits.push({url,candidate,sha256:hashFile(candidate)});
  return{...original,source:readFileSync(candidate,'utf8')};
 }});
 const source=resolve('scripts/engine-product/check-viewport-content-unit.mjs');
 await import(pathToFileURL(source).href);
 assert.equal(hits.length,spec.sources.length);
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',source,sourceSha256:hashFile(source),manifest,manifestSha256:hashFile(manifest),hits,hashes:{[contract]:hashFile(contract),[import.meta.filename]:hashFile(import.meta.filename)}},null,2));
}else{
 const source=resolve('scripts/engine-product/'+({build:'prepare-block128-production.mjs',capture:'capture-block128-promoted.mjs',picture:'check-block128-integration.mjs'}[mode]));
 let code=readFileSync(source,'utf8');
 const edits=[];
 function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});}
 if(mode==='picture'){
  replace('(skin-output-certificate|selected-skin-output-pool)[.]ts$','(viewport-resource-targets)[.]ts$');
  replace("'block128-picture','ISOLATED_BLOCK128_GAME_SCENE_IDLE_RESIZE_DEVICE_PIXELS'","'selection-animation-key-picture','ISOLATED_SELECTION_KEY_GAME_SCENE_IDLE_RESIZE_DEVICE_PIXELS'");
  replace("resolve('docs/development/contracts/N08-CERTIFICATE-BLOCK128.json')",JSON.stringify(contract));
 }else{
  const anchor="for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)";
  replace(anchor,'Object.assign(promoted,'+JSON.stringify(accepted)+');\n'+anchor);
  if(mode==='capture')replace("'block128-production','ORDINARY120_PRODUCTION_BLOCK128_FULL_UPPER_BOUND'","'selection-animation-key-ordinary','ORDINARY120_SELECTION_KEY_FULL_UPPER_BOUND'");
 }
 code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
 const generated=join(out,mode+'.mjs');
 writeFileSync(generated,code);
 writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),accepted,edits,generated,generatedSha256:hashFile(generated)},null,2));
 await import(pathToFileURL(generated).href);
}
