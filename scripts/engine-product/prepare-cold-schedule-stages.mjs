import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-COLD-SCHEDULE-STAGES.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/cold-schedule-build-adapter-'));
const schedule=resolve('scripts/engine-product/prepare-studio-schedule-timeline.mjs');
const scheduleText=readFileSync(schedule,'utf8'),start=scheduleText.indexOf('const hook='),end=scheduleText.indexOf('const binding=',start);
assert(start>0&&end>start);
const extracted=join(out,'schedule-hooks.mjs');
writeFileSync(extracted,scheduleText.slice(start,end)+'\nexport {transforms,init,dump};\n');
const phases=await import(pathToFileURL(extracted).href);
const hook='(globalThis as unknown as {__n08ScheduleTrace:(kind:number,start:number,end:number,id:number,aux?:number)=>void}).__n08ScheduleTrace';
phases.transforms.push({file:'studio/runtime-host/native-session-host.ts',edits:[
 ["      case 'reply': {","      case 'reply': {const n08ReplyStart=performance.now();"],
 ['              this.#render.apply(message.presentation.render,message.presentation.identity);',`              const n08RenderStart=performance.now();this.#render.apply(message.presentation.render,message.presentation.identity);${hook}(7,n08RenderStart,performance.now(),message.tick);`],
 ['            pending.resolve(value);',`${hook}(8,n08ReplyStart,performance.now(),message.tick);\n            pending.resolve(value);`],
]});
const init=phases.init.replace('let n08seen=0;','let n08seen=0,n08Frozen=false;').replace('=>{const sequence=n08seen++,at=','=>{if(n08Frozen)return;const sequence=n08seen++,at=').replace('n08ring[at+5]=aux;};','n08ring[at+5]=aux;if(kind===5)n08Frozen=true;};');
const dump=phases.dump.replace('capacity:n08cap,seen:n08seen,','capacity:n08cap,seen:n08seen,frozenAtOverload:n08Frozen,').replace("6:'pulse-gap'","6:'pulse-gap',7:'main-render-admission',8:'main-reply-admission'");
const records=[];
function derive(name,template,edit){let code=readFileSync(template,'utf8');const patches=[];const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);patches.push({before,after});code=code.replace(before,after);};edit(replace);
 code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(template),p)).href));
 const generated=join(out,name+'.mjs');writeFileSync(generated,code);records.push({template,templateSha256:hashFile(template),generated,generatedSha256:hashFile(generated),patches});return generated;
}
const early=derive('early',resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs'),replace=>{
 const transforms=`for(const item of ${JSON.stringify(phases.transforms)})if(resolve(file)===resolve(item.file)){code=code.replaceAll('\\r\\n','\\n');for(const[before,after]of item.edits){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}return code;}\n`;
 const bind=[contract,schedule,extracted,import.meta.filename].map(p=>`bindings[${JSON.stringify(p)}]=hashFile(${JSON.stringify(p)});`).join('');
 const recipe=`replace('let finalCount=0;',${JSON.stringify(init)});\nreplace("finalCount++;writeFileSync(out+'/ledger.json'",${JSON.stringify(dump)});\nreplace('bindings[origin]=hashFile(origin);',${JSON.stringify(bind+'bindings[origin]=hashFile(origin);')});\n`;
 replace('// Add transformations to the underlying ordinary builder before it is emitted.',`hook+=${JSON.stringify(transforms)};const stageAt=code.indexOf("code = code.replace(/(^import");assert(stageAt>0);code=code.slice(0,stageAt)+${JSON.stringify(recipe)}+code.slice(stageAt);\n// Add transformations to the underlying ordinary builder before it is emitted.`);
});
const gpu=derive('gpu',resolve('scripts/engine-product/prepare-controller-gpu-timeline.mjs'),replace=>replace("resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs')",JSON.stringify(early)));
const bounds=derive('bounds',resolve('scripts/engine-product/prepare-bounds-version-window.mjs'),replace=>replace("resolve('scripts/engine-product/prepare-controller-gpu-timeline.mjs')",JSON.stringify(gpu)));
writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,contractSha256:hashFile(contract),schedule,scheduleSha256:hashFile(schedule),extracted,extractedSha256:hashFile(extracted),records},null,2));
await import(pathToFileURL(bounds).href);
