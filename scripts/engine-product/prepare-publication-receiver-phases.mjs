import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/publication-receiver-build-adapter-')),records=[];
function derive(name,source,edit){let code=readFileSync(source,'utf8');const edits=[];
 const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};edit(replace);
 code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,path)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),path)).href));
 const generated=join(out,name+'.mjs');writeFileSync(generated,code);records.push({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated),edits});return generated;
}
const hook=`
if(resolve(file)===resolve('studio/electron/renderer/runtime-publication-port.ts')){
 const changes=[
 ['      serial = data.serial;','      serial = data.serial;(globalThis as any).__n08ReceiverPhases?.start(serial);'],
 ['      listener!(layouts.expand(data.delivery,serial));','      const expanded=layouts.expand(data.delivery,serial);(globalThis as any).__n08ReceiverPhases?.point(1,expanded.runtime.tick);listener!(expanded);'],
 ["      port.postMessage({ version, kind: 'ack', serial });","      port.postMessage({ version, kind: 'ack', serial });(globalThis as any).__n08ReceiverPhases?.point(8);"],
 ['runtime=>{if(receiving)layouts.commit(receiving.delivery,receiving.serial,runtime);publish(runtime);}', 'runtime=>{(globalThis as any).__n08ReceiverPhases?.point(5);if(receiving)layouts.commit(receiving.delivery,receiving.serial,runtime);(globalThis as any).__n08ReceiverPhases?.point(6);publish(runtime);(globalThis as any).__n08ReceiverPhases?.point(7);}'],
 ];for(const[before,after]of changes){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}return code;
}
if(resolve(file)===resolve('studio/workspace/runtime-publication-subscription.ts')){
 const changes=[
 ['      next = applyRuntimePublication(previous, update, ownership);','      (globalThis as any).__n08ReceiverPhases?.point(2);next = applyRuntimePublication(previous, update, ownership);(globalThis as any).__n08ReceiverPhases?.point(3);'],
 ['    if (next === previous) return;','    (globalThis as any).__n08ReceiverPhases?.point(4);if (next === previous) return;'],
 ];for(const[before,after]of changes){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}return code;
}
`;
const append=`
{const trace=(globalThis as any).__n08FenceTrace,begin=trace.begin,end=trace.end,report=trace.report;
let active=false,ended=false,overflow=0,errors=0,current:any;const rows:any[]=[];
(globalThis as any).__n08ReceiverPhases={start(serial:number){if(!active)return;if(current)errors++;if(rows.length>=4096){overflow++;current=undefined;return;}current={serial,times:[performance.now()]};rows.push(current);},point(index:number,tick?:number){if(!active||!current)return;if(index!==current.times.length){errors++;return;}current.times.push(performance.now());if(index===1)current.tick=tick;if(index===8)current=undefined;}};
trace.begin=()=>{active=true;begin();};trace.end=()=>{if(ended)return;ended=true;active=false;end();};
trace.report=()=>({...report(),receiverPhases:{version:'n08-publication-receiver-phases/1',capacity:4096,overflow,errors,incomplete:!!current,rows:rows.map(r=>({...r,times:[...r.times]}))}});}
`;
const early=derive('early',resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs'),replace=>{
 replace("const hook=`",'const hook=`'+hook);
 replace('end:()=>{enabled=false;}}});}', 'end:()=>{enabled=false;}}});}'+append);
});
const ordinary=derive('ordinary',resolve('scripts/engine-product/prepare-draw-backpressure-timeline.mjs'),replace=>{
 replace("const early = derive('early', resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs'),", "const early = derive('early', "+JSON.stringify(early)+",");
});
const contract=resolve('docs/development/contracts/N08-PUBLICATION-RECEIVER-PHASES.json');
writeFileSync(join(out,'method.json'),JSON.stringify({contract,contractSha256:hashFile(contract),wrapper:import.meta.filename,wrapperSha256:hashFile(import.meta.filename),records},null,2));
await import(pathToFileURL(ordinary).href);
