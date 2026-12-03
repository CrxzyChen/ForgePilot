import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-RENDERER-RECEIVE-PHASES.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const row of spec.sources)assert.equal(hashFile(row.path),row.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/renderer-receive-build-adapter-')),records=[];
function derive(name,source,edit){let code=readFileSync(source,'utf8');const edits=[];const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};edit(replace);code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));const generated=join(out,name+'.mjs');writeFileSync(generated,code);records.push({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated),edits});return generated;}
const measure=(name,expression)=>`((globalThis as any).__n08ReceivePhases?.measure??((_name:string,fn:()=>any)=>fn()))(${JSON.stringify(name)},()=>(${expression}))`;
const patches=[{file:'studio/electron/renderer/runtime-publication-port.ts',edits:[
 ['    try {\n      if (!data || data.version !== version)',"    const n08Receive=(globalThis as any).__n08ReceivePhases;n08Receive?.enter(data);try {\n      if (!data || data.version !== version)"],
 ['listener!(layouts.expand(data.delivery,serial));',`listener!(${measure('expand','layouts.expand(data.delivery,serial)')});`],
 ["port.postMessage({ version, kind: 'ack', serial });",`${measure('ack',"port!.postMessage({ version, kind: 'ack', serial })")};`],
 ['finally {receiving=undefined;}','finally {receiving=undefined;n08Receive?.leave();}'],
 ['if(receiving)layouts.commit(receiving.delivery,receiving.serial,runtime);publish(runtime);',`if(receiving)${measure('commit','layouts.commit(receiving!.delivery,receiving!.serial,runtime)')};${measure('publish','publish(runtime)')};`],
 ]},{file:'studio/workspace/runtime-publication-subscription.ts',edits:[
 ['next = applyRuntimePublication(previous, update, ownership);',`next = ${measure('apply','applyRuntimePublication(previous, update, ownership)')};`],
 ['const payload = ownRenderPayload(snapshot.payload);',`const payload = ${measure('own','ownRenderPayload(snapshot.payload)')};`],
 ]}];
const phaseHook=`for(const item of ${JSON.stringify(patches)})if(resolve(file)===resolve(item.file)){for(const[before,after]of item.edits){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after});code=code.replace(before,after);}return code;}\n`;
const observer=`
{let active=false,started=false,current:any;const rows:any[]=[];let overflow=0;
const observer={start:()=>{if(started)throw Error('N08_RECEIVE_ALREADY_STARTED');started=true;active=true;return true;},
enter:(data:any)=>{if(!active||data?.kind!=='publication')return;if(current)throw Error('N08_RECEIVE_REENTRY');const runtime=data.delivery?.runtime??data.delivery?.publication?.runtime;current={tick:runtime?.tick,serial:data.serial,start:performance.now(),phases:{expand:0,apply:0,own:0,commit:0,publish:0,ack:0}};},
measure:(name:string,fn:()=>any)=>{if(!current)return fn();const t=performance.now();try{return fn();}finally{current.phases[name]+=performance.now()-t;}},
leave:()=>{if(!current)return;const elapsedMs=performance.now()-current.start,phases=current.phases;phases.other=elapsedMs-Object.values(phases).reduce((a:any,b:any)=>a+b,0);const row={tick:current.tick,elapsedMs,phases,subcosts:{},work:{serial:current.serial}};current=undefined;if(rows.length<2048)rows.push(row);else overflow++;},
report:()=>{active=false;if(current||overflow)throw Error('N08_RECEIVE_INCOMPLETE_OR_OVERFLOW');return rows;}};
Object.assign(globalThis,{__n08ReceivePhases:observer,__n08ReceiveStart:observer.start,__n08ReceiveReport:observer.report});}
`;
const early=derive('early',resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs'),replace=>{
 const template=value=>value.replaceAll('\\','\\\\').replaceAll('`','\\`').replaceAll('${','\\${');
 replace('const hook=`','const hook=`'+template(phaseHook));
 replace('const append=`','const append=`'+template(observer));
 replace('  ["  const owner=input.presentationOwner;",','  '+JSON.stringify(["if(previous.fence.poll(previous.fence.identity).status==='pending')return false;","if(previous.fence.poll(previous.fence.identity).status==='pending'){(globalThis as any).__n08FenceTrace?.event(15,previous.input.snapshot.tick,input.snapshot.tick,0);return false;}"])+',\n  ["  const owner=input.presentationOwner;",');
});
const presentation=derive('presentation',resolve('scripts/engine-product/prepare-presentation-load-control.mjs'),replace=>replace("const earlySource=resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs');",'const earlySource='+JSON.stringify(early)+';'));
const overlap=derive('overlap',resolve('scripts/engine-product/prepare-production-publication-overlap.mjs'),replace=>replace("resolve('scripts/engine-product/prepare-presentation-load-control.mjs')",JSON.stringify(presentation)));
writeFileSync(join(out,'method.json'),JSON.stringify({contract,contractSha256:hashFile(contract),observer:import.meta.filename,observerSha256:hashFile(import.meta.filename),patches,records},null,2));await import(pathToFileURL(overlap).href);
