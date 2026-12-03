/** Add bounded timer queries to the unchanged production fence timeline. */
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const template=resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs');
const contract=resolve('docs/development/contracts/N08-CONTROLLER-GPU-TIMELINE.json');
const observer=resolve('scripts/engine-product/controller-gpu-timeline-observer.ts');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/controller-gpu-build-adapter-'));
let code=readFileSync(template,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("resolve('docs/development/contracts/N08-EARLY-CANDIDATE-TIMELINE.json')",JSON.stringify(contract));
replace('const hook=`','let hook=`');replace('const append=`','let append=`');
replace('event(1,this.traceId,0,0);','event(1,this.traceId,0,0);(globalThis as any).__n08GpuBatchTrace?.fence(gl,this.traceId);');
replace('event(2,this.traceId,status,elapsed);','event(2,this.traceId,status,elapsed);(globalThis as any).__n08GpuBatchTrace?.poll(this.gl);');
const patches=[
 ['    let copiedBeforeFence=false;','    let copiedBeforeFence=false;let n08GpuBatch: any;'],
 ['      if(pending.some(row=>row.plan.morph)){','      if(deferred)n08GpuBatch=(globalThis as any).__n08GpuBatchTrace?.begin(gl,{outputs:pending.length,chunks:chunks.length,outputBytes:newRowBytes,firstGatherBytes:chunks[0].bytes});\n      if(pending.some(row=>row.plan.morph)){'],
 ['      if(deferred){this.pendingPayload=','      if(deferred)(globalThis as any).__n08GpuBatchTrace?.end(n08GpuBatch);\n      if(deferred){this.pendingPayload='],
 ['      if(!completed){\n      for(const row of issued)','      if(!completed){\n      (globalThis as any).__n08GpuBatchTrace?.cancel(n08GpuBatch);\n      for(const row of issued)'],
];
const poolHook=`
if(resolve(file)===resolve('studio/electron/renderer/selected-skin-output-pool.ts')){
 code=code.replaceAll('\\r\\n','\\n');
 for(const[before,after]of ${JSON.stringify(patches)}){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}return code;
}
`;
const append=`
import {ControllerGpuTimelineObserver} from ${JSON.stringify(observer.replaceAll('\\','/'))};
{const gpu=new ControllerGpuTimelineObserver();Object.assign(globalThis,{__n08GpuBatchTrace:gpu});
const trace=(globalThis as any).__n08FenceTrace,begin=trace.begin,end=trace.end,report=trace.report;
trace.begin=()=>{gpu.start();begin();};trace.end=()=>{end();gpu.stop();};trace.report=()=>({...report(),gpu:gpu.report()});}
`;
const marker='// Add transformations to the underlying ordinary builder before it is emitted.';
replace(marker,`hook+=${JSON.stringify(poolHook)};append+=${JSON.stringify(append)};\n`+marker);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(template),p)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({template,templateSha256:hashFile(template),contract,contractSha256:hashFile(contract),observer,observerSha256:hashFile(observer),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
