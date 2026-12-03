import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/callback-queue-build-adapter-')),records=[];
function derive(name,source,edit){let code=readFileSync(source,'utf8');const edits=[];
 const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};edit(replace);
 code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,path)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),path)).href));
 const generated=join(out,name+'.mjs');writeFileSync(generated,code);records.push({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated),edits});return generated;
}
const append=`
import {createCallbackQueueObserver} from ${JSON.stringify(resolve('scripts/engine-product/callback-queue-observer.ts').replaceAll('\\','/'))};
{const observer=createCallbackQueueObserver(),trace=(globalThis as any).__n08FenceTrace,begin=trace.begin,end=trace.end,report=trace.report;let ended=false;
(globalThis as any).__n08ScheduleTrace=observer;
trace.begin=()=>{observer.begin();begin();};
trace.end=()=>{if(ended)return;ended=true;observer.end();end();};
trace.report=()=>({...report(),callbackQueue:observer.report()});}
`;
const early=derive('early',resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs'),replace=>{
 const anchor="if(resolve(file)===resolve('studio/electron/renderer/viewport-presentation-scheduler.ts')){";
 const before='  let frame: number | undefined, task: number | undefined, attempts = 0, disposed = false;';
 const injection='\n  const scheduleBefore='+JSON.stringify(before)+',scheduleAfter='+JSON.stringify('  clock=(globalThis as any).__n08ScheduleTrace?.wrap(clock)??clock;'+before)+';assert.equal(code.split(scheduleBefore).length,2);edits.push({path:resolve(file),before:scheduleBefore,after:scheduleAfter});code=code.replace(scheduleBefore,scheduleAfter);\n';
 replace(anchor,anchor+injection);
 replace('end:()=>{enabled=false;}}});}', 'end:()=>{enabled=false;}}});}'+append);
});
const ordinary=derive('ordinary',resolve('scripts/engine-product/prepare-draw-backpressure-timeline.mjs'),replace=>{
 replace("const early = derive('early', resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs'),", "const early = derive('early', "+JSON.stringify(early)+",");
});
const contract=resolve('docs/development/contracts/N08-CALLBACK-QUEUE-TIMING.json');
writeFileSync(join(out,'method.json'),JSON.stringify({contract,contractSha256:hashFile(contract),wrapper:import.meta.filename,wrapperSha256:hashFile(import.meta.filename),records},null,2));
await import(pathToFileURL(ordinary).href);
