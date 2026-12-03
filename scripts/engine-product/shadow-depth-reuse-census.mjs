/** Isolated current ordinary build/capture; never suppress a shadow submission. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const mode=process.argv[2];assert(['prepare','capture'].includes(mode));process.argv.splice(2,1);
const contract=resolve('docs/development/contracts/N08-SHADOW-DEPTH-REUSE-CENSUS.json');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),row.sha256,row.path);
const receipt=resolve('artifacts/engine-functional/N08/input-diagnostics-off/run-ltA7h9/result.json');
const gate=JSON.parse(readFileSync(receipt,'utf8'));
const source=mode==='prepare'?resolve('scripts/engine-product/prepare-studio-engine-profile.mjs'):
  Object.keys(gate.hashes).find(p=>p.includes('input-diagnostics-off-adapter-')&&p.endsWith('capture.mjs'));
assert(source);if(mode==='capture')assert.equal(hashFile(source),gate.hashes[source]);
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
if(mode==='prepare'){
 const changes={
  'selected-skin-model-resource.ts':[['deformedByteOffset:lease.byteOffset,influenceBuffer:', 'deformedByteOffset:lease.byteOffset,diagnosticDepthVersion:lease.bounds,influenceBuffer:']],
  'webgl3d-renderer.ts':[['            deformedByteOffset: part.deformedByteOffset,','            deformedByteOffset: part.deformedByteOffset,diagnosticDepthVersion:(part as any).diagnosticDepthVersion,']],
  'model-shadow-pass.ts':[['    return this.#drawFrame(matrix,casters,selected,false);','    (globalThis as any).__n08ShadowDepth?.add(matrix,casters);return this.#drawFrame(matrix,casters,selected,false);']],
 };
 const hook=Object.entries(changes).map(([name,rows])=>`if(resolve(file)===resolve('studio/electron/renderer/${name}')){for(const[before,after]of ${JSON.stringify(rows)}){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}return code;}\n`).join('');
 const observer=resolve('scripts/engine-product/shadow-depth-reuse-observer.ts');
 const append=`\nimport{createShadowDepthReuseObserver}from ${JSON.stringify(observer.replaceAll('\\','/'))};Object.assign(globalThis,{__n08ShadowDepth:createShadowDepthReuseObserver()});\n`;
 const at=code.indexOf('code = code.replace(/(^import');assert(at>0);
 code=code.slice(0,at)+`replace('  if (resolve(file) === main) {',${JSON.stringify(hook+'  if (resolve(file) === main) {')});
replace('return code + append;',${JSON.stringify('return code + append + '+JSON.stringify(append)+';')});
replace('const edits = [];',${JSON.stringify('const edits = [];\n'+[import.meta.filename,contract,observer].map(p=>'bindings['+JSON.stringify(p)+']=hashFile('+JSON.stringify(p)+');').join(''))});
`+code.slice(at);
}else{
 replace("'input-diagnostics-off','ORDINARY_INPUT_WITHOUT_OPTIONAL_STAGE_PROFILING_NARROW_UPPER_BOUND'", "'shadow-depth-reuse-census','ORDINARY120_SHADOW_CONTENT_VERSION_CENSUS_NOT_PERFORMANCE_QUALIFICATION'");
 replace("    const count=state.inputMode==='manual'?4:120;", "    await evaluate('window.__n08ShadowDepth.begin()');\n    const count=state.inputMode==='manual'?4:120;");
 replace('    mainCdp.close();mainCdp=undefined;', "    state.shadowDepth=await evaluate('window.__n08ShadowDepth.report()');assert(state.shadowDepth.frames>0&&state.shadowDepth.frames<=8192);assert(state.shadowDepth.deformedCasters>0);assert(state.shadowDepth.retainedBytesEstimate<=state.shadowDepth.boundBytes);\n    mainCdp.close();mainCdp=undefined;");
 replace("state.measurement={status:'INPUT_COMPOSED_MARKER_COLLECTED',", "state.measurement={shadowDepth:state.shadowDepth,status:'INPUT_COMPOSED_MARKER_COLLECTED',");
 replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,receipt,contract].map(p=>JSON.stringify(p)).join(',')+',');
}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/shadow-depth-reuse-census-adapter-')),generated=join(out,mode+'.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
