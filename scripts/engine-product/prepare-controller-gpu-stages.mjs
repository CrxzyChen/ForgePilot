import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-CONTROLLER-GPU-STAGES.json'),observer=resolve('scripts/engine-product/controller-gpu-stage-observer.ts');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/controller-gpu-stages-build-adapter-')),records=[];
function derive(name,source,edit){let code=readFileSync(source,'utf8');const edits=[];
 const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};edit(replace);
 code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
 const generated=join(out,name+'.mjs');writeFileSync(generated,code);records.push({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)});return generated;
}
const wrapper=readFileSync(observer,'utf8').replace(/^import[^\r\n]*\r?\n/,'').replace('export class ControllerGpuStageObserver','export class ControllerGpuTimelineObserver');
const hook=`
if(resolve(file)===resolve('scripts/engine-product/controller-gpu-timeline-observer.ts')){
 const before='export class ControllerGpuTimelineObserver',after='class IntervalObserver';assert.equal(code.split(before).length,2);
 bindings[${JSON.stringify(observer)}]=hashFile(${JSON.stringify(observer)});bindings[${JSON.stringify(contract)}]=hashFile(${JSON.stringify(contract)});bindings[${JSON.stringify(import.meta.filename)}]=hashFile(${JSON.stringify(import.meta.filename)});
 edits.push({path:resolve(file),before,after,append:${JSON.stringify(wrapper)}});return code.replace(before,after)+${JSON.stringify('\n'+wrapper)};
}
if(resolve(file)===resolve('studio/electron/renderer/selected-skin-output-pool.ts')){
 code=code.replaceAll('\\r\\n','\\n');
 const before='      if(deferred&&needed){',after='      if(deferred)(globalThis as any).__n08GpuBatchTrace?.gather(n08GpuBatch);\\n      if(deferred&&needed){';
 assert.equal(code.split(before).length,2);edits.push({path:resolve(file),before,after});code=code.replace(before,after);
}
`;
const embeddedHook=hook.replaceAll('\\','\\\\').replaceAll('`','\\`').replaceAll('${','\\${');
const early=derive('early',resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs'),replace=>replace('const hook=`','const hook=`'+embeddedHook));
const ordinary=derive('ordinary',resolve('scripts/engine-product/prepare-draw-backpressure-timeline.mjs'),replace=>{
 replace("const early = derive('early', resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs'),", "const early = derive('early', "+JSON.stringify(early)+",");
});
writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,contractSha256:hashFile(contract),observer,observerSha256:hashFile(observer),script:import.meta.filename,scriptSha256:hashFile(import.meta.filename),records},null,2));
await import(pathToFileURL(ordinary).href);
