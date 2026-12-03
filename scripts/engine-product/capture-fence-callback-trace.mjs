/** Current ordinary capture; bounded native cache-task and GPU queue tracing. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-FENCE-CALLBACK-TRACE.json');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),row.sha256,row.path);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/fence-callback-adapter-'));
const helperSource=resolve('scripts/engine-product/gpu-service-trace-observer.mjs');
let helperCode=readFileSync(helperSource,'utf8');const helperEdits=[];
function helperReplace(before,after){assert.equal(helperCode.split(before).length,2,before);helperCode=helperCode.replace(before,after);helperEdits.push({before,after});}
helperReplace("const categories=['gpu','disabled-by-default-gpu.service','viz','blink.user_timing'];","const categories=['gpu','toplevel','config.scheduler.record_task_post_time','devtools.timeline','blink.user_timing'];");
helperReplace('active&&args[0]>=1&&args[0]<=4&&args[1]&&rows.length===before+1','active&&rows.length===before+1');
helperReplace('if(inputs>20)','if(inputs>8)');
helperReplace('inputCount:20','inputCount:8');
helperReplace('assert.equal(markers.inputs,20)','assert.equal(markers.inputs,8)');
helperReplace('First20inputs only;','First8inputs only;');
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
 ["'current-presentation-queue','FULL120_CURRENT_SOURCE_CALLBACK_QUEUE_DIAGNOSTIC_NOT_QUALIFICATION'","'fence-callback-trace','FIRST8_NATIVE_CACHE_TASKS_GPU_FLOWS_FULL120_INPUT_NOT_QUALIFICATION'"],
 ["assert.deepEqual(state.retirement.alive, []); assert(!state.logOverflow); normal = true; state.status = 'PASS'; saveState();","assert.deepEqual(state.retirement.alive, []); assert(!state.logOverflow);const hp=join(out,'input-host-stages.json');state.hostInputStages=read(hp);assert.equal(state.hostInputStages.overflow,0);assert.equal(state.hostInputStages.rows.length,720);assert.equal(state.hostInputStages.pid,read(join(out,'startup.json')).pid);assert.equal(state.hostInputStages.threadId,0);artifacts.push(hp);normal = true; state.status = 'PASS'; saveState();"],
 ['[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,helperSource,helper,contract].map(p=>JSON.stringify(p)).join(',')+','],
];
const marker="const out=mkdtempSync(resolve('artifacts/engine-product/N08/current-presentation-queue-capture-adapter-'))";assert.equal(code.split(marker).length,2);
code=code.replace(marker,patches.map(([a,b])=>'replace('+JSON.stringify(a)+','+JSON.stringify(b)+');').join('\n')+'\n'+marker);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),helperSource,helperSourceSha256:hashFile(helperSource),helper,helperSha256:hashFile(helper),helperEdits,patches,generated,generatedSha256:hashFile(generated),contract,contractSha256:hashFile(contract)},null,2));
await import(pathToFileURL(generated).href);
