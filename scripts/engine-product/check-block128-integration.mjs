/** Replay original integration assertions with explicit isolated source substitution. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const manifest=resolve(process.argv[2]),mode=process.argv[3],spec=JSON.parse(readFileSync(manifest,'utf8'));
assert(['lifecycle','pool','picture'].includes(mode));
const map=Object.fromEntries(spec.sources.map(r=>{assert.equal(hashFile(r.path),r.originalSha256);assert.equal(hashFile(r.candidate),r.sha256);return[r.path.replaceAll('\\','/'),r.candidate.replaceAll('\\','/')];}));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/block128-'+mode+'-adapter-'));
const source=mode==='lifecycle'?resolve('scripts/engine-product/check-certificate-copy-integration.mjs'):mode==='pool'?resolve('artifacts/engine-product/N08/instanced-output-check-adapter-ml0R5E/check.ts'):resolve('scripts/engine-product/check-draw-fence-idle-gpu.mjs');
if(mode==='pool'){const receipt=JSON.parse(readFileSync('artifacts/engine-functional/N08/morph-ordinary-original-pool/run-Gs3bM2/result.json','utf8'));assert.equal(hashFile(source),receipt.hashes[source]);}
let code=readFileSync(source,'utf8');const edits=[];
const replace=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,b);edits.push({before:a,after:b});};
const lookup=JSON.stringify(map)+"[resolve(args.path).replaceAll(String.fromCharCode(92),'/')]";
const loader=`api.onLoad({filter:/(skin-output-certificate|selected-skin-output-pool)[.]ts$/},args=>{const path=${lookup};assert(path);return{contents:readFileSync(path,'utf8'),loader:'ts',resolveDir:resolve(args.path,'..')};});`;
const additional=[manifest,...spec.sources.map(r=>r.candidate),resolve('docs/development/contracts/N08-CERTIFICATE-BLOCK128.json'),import.meta.filename];
if(mode==='lifecycle'){
  const probe=resolve('scripts/engine-product/certificate-copy-integration-probe.mjs');let body=readFileSync(probe,'utf8');
  assert.equal(body.split('49172').length,4);body=body.replaceAll('49172','98324');
  writeFileSync(join(out,'probe.mjs'),body);
  const probeLoader=`api.onLoad({filter:/certificate-copy-integration-probe[.]mjs$/},args=>({contents:${JSON.stringify(body)},loader:'js',resolveDir:resolve(args.path,'..')}));`;
  replace("platform:'browser',metafile:true",`platform:'browser',plugins:[{name:'isolated-block128',setup(api){${loader}${probeLoader}}}],metafile:true`);
  replace("'certificate-copy-integration','CONDITIONAL_COPY_CERTIFICATE_CURRENT_PRODUCTION_LIFECYCLE'","'block128-lifecycle','ISOLATED_BLOCK128_ORIGINAL10_LIFECYCLE_AND_EXACT_CHARGES'");
  replace('[import.meta.filename,resolve(', '[import.meta.filename,'+additional.map(p=>JSON.stringify(p)).join(',')+',resolve(');
}else if(mode==='pool'){
  replace('const deps=await build({entryPoints:',`const deps=await build({plugins:[{name:'isolated-block128',setup(api){${loader}}}],entryPoints:`);
  replace("'morph-ordinary-original-pool','ORIGINAL_RANGE_OUTPUT_ASSERTIONS_WITH_MORPH_CERTIFICATE_AND_FRAMEBUFFER_OWNERSHIP'","'block128-original-pool','ISOLATED_BLOCK128_ORIGINAL_FULL_OUTPUT_AND_RANGES'");
  replace('[import.meta.filename,','[import.meta.filename,'+additional.map(p=>JSON.stringify(p)).join(',')+',');
}else{
  replace("const contract='docs/development/contracts/N08-DRAW-BACKPRESSURE.json'","const contract='docs/development/contracts/N08-BLOCK128-PICTURE-CURRENT.json'");
  replace("'draw-fence-idle-gpu','ACTUAL_5200MS_IDLE_THEN_NEW_WHOLE_FRAME_AND_DEVICE_RETIREMENT'","'block128-picture','ISOLATED_BLOCK128_GAME_SCENE_IDLE_RESIZE_DEVICE_PIXELS'");
  replace('setup(api){const frozen=',`setup(api){if(!frozenRenderer){${loader.replaceAll('\\','\\\\').replaceAll('`','\\`').replaceAll('${','\\${')}}const frozen=`);
  replace('(EngineViewport\\\\.tsx|webgl3d-renderer\\\\.ts)$','(EngineViewport\\\\.tsx|webgl3d-renderer\\\\.ts|native-render-bridge\\\\.ts|native-runtime-publication\\\\.ts)$');
  replace(' assert(game.samples.at(-1).drawBackpressureWaits>0);',' assert(game.samples.every(s=>s.selected.gpu.certificateSubmissions>0&&s.selected.gpu.certifiedOutputs>0));assert(game.samples.at(-1).drawBackpressureWaits>0);');
  replace('[import.meta.filename,source,contract,','[import.meta.filename,'+additional.map(p=>JSON.stringify(p)).join(',')+',source,contract,');
}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,mode==='pool'?'check.ts':'check.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),manifest,manifestSha256:hashFile(manifest),mode,edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
