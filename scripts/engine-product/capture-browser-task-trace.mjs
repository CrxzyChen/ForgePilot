import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-input-tail-trace.mjs');
const helper=resolve('scripts/engine-product/browser-task-trace-observer.mjs');
const contract=resolve('docs/development/contracts/N08-BROWSER-TASK-QUEUE-TRACE.json');
const patches=[
  ["import assert from 'node:assert/strict';", "import assert from 'node:assert/strict';\nimport {createBrowserTaskTrace} from "+JSON.stringify(pathToFileURL(helper).href)+";"],
  ['let inputIdentity;', 'let inputIdentity,serviceTrace;'],
  ['  let id = 0; const waiting = new Map();', '  let id = 0; const waiting = new Map(),notifications=new Map();'],
  ['const value = JSON.parse(event.data), pending = waiting.get(value.id);', "const value = JSON.parse(event.data);if(value.method){notifications.get(value.method)?.(value.params);return;}const pending = waiting.get(value.id);"],
  ['  return { call(method, params = {})', "  return { on(method,listener){assert(!notifications.has(method));notifications.set(method,listener);return()=>notifications.delete(method);},call(method, params = {})"],
  ['const started=performance.now();const result=await window.aiGameStudio.workspace.runtimeInput', 'const started=performance.now();window.__n08TaskMarks?.input(started);const result=await window.aiGameStudio.workspace.runtimeInput'],
  ["await evaluate('window.__n08FenceTrace.begin()');", "await evaluate('window.__n08FenceTrace.begin()');serviceTrace=createBrowserTaskTrace(cdp,evaluate,out);await serviceTrace.start();"],
  ['if(index===119){state.presentationInputTrace=', "if(index===19){state.browserTaskTrace=await serviceTrace.stop();for(const name of ['browser-task-config.json','browser-task-trace.json','browser-task-result.json'])artifacts.push(join(out,name));}if(index===119){state.presentationInputTrace="],
];
let code=readFileSync(source,'utf8');const marker='const out=mkdtempSync';assert.equal(code.split(marker).length,2);
code=code.replace(marker,patches.map(([before,after])=>'replace('+JSON.stringify(before)+','+JSON.stringify(after)+');').join('\n')+'\n'+marker);
code=code.replace("'ALL120_INPUT_STAGE_DIAGNOSTIC_NOT_PERFORMANCE_QUALIFICATION'","'BOUNDED_FIRST20_BROWSER_TASK_QUEUE_DIAGNOSTIC_NOT_QUALIFICATION'");
code=code.replace('[import.meta.filename,source,gatePath,contract]', '[import.meta.filename,source,gatePath,contract,'+[import.meta.filename,helper,contract].map(p=>JSON.stringify(p)).join(',')+']');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,path)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),path)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/browser-task-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),observer:import.meta.filename,observerSha256:hashFile(import.meta.filename),contract,contractSha256:hashFile(contract),helper,helperSha256:hashFile(helper),patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
