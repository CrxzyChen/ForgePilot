/** Current ordinary capture; bounded native cache-task and GPU queue tracing. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-PREPARATION-GEOMETRY-TRACE.json');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),row.sha256,row.path);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/fence-callback-adapter-'));
const helperSource=resolve('scripts/engine-product/gpu-service-trace-observer.mjs');
let helperCode=readFileSync(helperSource,'utf8');const helperEdits=[];
function helperReplace(before,after){assert.equal(helperCode.split(before).length,2,before);helperCode=helperCode.replace(before,after);helperEdits.push({before,after});}
helperReplace("const categories=['gpu','disabled-by-default-gpu.service','viz','blink.user_timing'];","const categories=['gpu','toplevel','config.scheduler.record_task_post_time','devtools.timeline','blink.user_timing','blink','disabled-by-default-devtools.timeline.invalidationTracking'];");
helperReplace('active&&args[0]>=1&&args[0]<=4&&args[1]&&rows.length===before+1','active&&rows.length===before+1');
helperReplace('if(inputs>20)','if(inputs>8)');
helperReplace('inputCount:20','inputCount:8');
helperReplace('assert.equal(markers.inputs,20)','assert.equal(markers.inputs,8)');
helperReplace('First20inputs only;','First8inputs only;');
helperReplace("const firstRow=rows.length;","const descriptor=Object.getOwnPropertyDescriptor(MessageEvent.prototype,'data');\n  if(!descriptor?.get||!descriptor.configurable)throw Error('MESSAGE_DATA_DESCRIPTOR');\n  const reads=[];let readOverflow=false;\n  const getter=function(){\n    const begin=performance.now();let value,failed=false;\n    try{value=descriptor.get.call(this);return value;}catch(error){failed=true;throw error;}\n    finally{\n      const end=performance.now();\n      if(reads.length>=1024)readOverflow=true;\n      else{\n        const index=reads.length,kind=value?.version==='runtime-publication-port/1'?'runtime-port':this.currentTarget instanceof MessagePort?'other-port':'other-event';\n        reads.push({index,begin,end,kind,serial:kind==='runtime-port'&&Number.isSafeInteger(value.serial)?value.serial:null,failed});\n        mark('native-data-start:'+index,begin,{kind});mark('native-data-end:'+index,end,{kind});\n      }\n    }\n  };\n  Object.defineProperty(MessageEvent.prototype,'data',{...descriptor,get:getter});\n  const firstRow=rows.length;");
helperReplace("const result={version:","if(Object.getOwnPropertyDescriptor(MessageEvent.prototype,'data')?.get!==getter)throw Error('MESSAGE_DATA_HOOK_CHANGED');Object.defineProperty(MessageEvent.prototype,'data',descriptor);if(readOverflow)throw Error('MESSAGE_DATA_CAPACITY');\n      const result={version:");
helperReplace("inputs,names:[...names]","inputs,names:[...names],messageReads:reads,restoredMessageData:true");
const helper=join(out,'observer.mjs');writeFileSync(helper,helperCode);
const source=resolve('scripts/engine-product/capture-current-presentation-queue.mjs');
let code=readFileSync(source,'utf8');
code=code.replace('docs/development/contracts/N08-CURRENT-PRESENTATION-QUEUE.json',contract.replaceAll('\\','/'));
const patches=[
 ["import assert from 'node:assert/strict';","import assert from 'node:assert/strict';\nimport {createGpuServiceTrace} from "+JSON.stringify(pathToFileURL(helper).href)+";"],
 ['let inputIdentity;','let inputIdentity,serviceTrace;'],
 ['  let id = 0; const waiting = new Map();','  let id = 0; const waiting = new Map(),notifications=new Map();'],
 ['const value = JSON.parse(event.data), pending = waiting.get(value.id);',"const value=JSON.parse(event.data);if(value.method){notifications.get(value.method)?.(value.params);return;}const pending=waiting.get(value.id);"],
 ['  return { call(method, params = {})',"  return { on(method,listener){assert(!notifications.has(method));notifications.set(method,listener);return()=>notifications.delete(method);},call(method, params = {})"],
 ['const started=performance.now();const result=await window.aiGameStudio.workspace.runtimeInput','const started=performance.now();window.__n08ServiceMarks?.input(started);const result=await window.aiGameStudio.workspace.runtimeInput'],
 ["await evaluate('window.__n08FenceTrace.begin()');","await evaluate('window.__n08FenceTrace.begin()');serviceTrace=createGpuServiceTrace(cdp,evaluate,out);await serviceTrace.start();"],
 ['if(index===119){state.presentationInputTrace=',"if(index===7){state.gpuServiceTrace=await serviceTrace.stop();for(const name of ['gpu-service-config.json','gpu-service-trace.json','gpu-service-result.json'])artifacts.push(join(out,name));}if(index===119){state.presentationInputTrace="],
 ["'current-presentation-queue','FULL120_CURRENT_SOURCE_CALLBACK_QUEUE_DIAGNOSTIC_NOT_QUALIFICATION'","'native-message-tasks','FIRST8_MESSAGE_DATA_GC_BROWSER_TASKS_FULL120_INPUT_NOT_QUALIFICATION'"],
 ["assert.deepEqual(state.retirement.alive, []); assert(!state.logOverflow); normal = true; state.status = 'PASS'; saveState();","assert.deepEqual(state.retirement.alive, []); assert(!state.logOverflow);const hp=join(out,'input-host-stages.json');state.hostInputStages=read(hp);assert.equal(state.hostInputStages.overflow,0);assert.equal(state.hostInputStages.rows.length,720);assert.equal(state.hostInputStages.pid,read(join(out,'startup.json')).pid);assert.equal(state.hostInputStages.threadId,0);artifacts.push(hp);normal = true; state.status = 'PASS'; saveState();"],
 ['[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,helperSource,helper,contract].map(p=>JSON.stringify(p)).join(',')+','],
];
const marker="const out=mkdtempSync(resolve('artifacts/engine-product/N08/current-presentation-queue-capture-adapter-'))";assert.equal(code.split(marker).length,2);
code=code.replace(marker,patches.map(([a,b])=>'replace('+JSON.stringify(a)+','+JSON.stringify(b)+');').join('\n')+'\n'+marker);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),helperSource,helperSourceSha256:hashFile(helperSource),helper,helperSha256:hashFile(helper),helperEdits,patches,generated,generatedSha256:hashFile(generated),contract,contractSha256:hashFile(contract)},null,2));
await import(pathToFileURL(generated).href);
