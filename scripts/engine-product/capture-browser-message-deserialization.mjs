/** Current source scalar scheduling plus a bounded browser trace; no CPU profiler. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-current-presentation-queue.mjs');
const helper=resolve('scripts/engine-product/browser-message-trace-observer.mjs');
const contract=resolve('docs/development/contracts/N08-BROWSER-MESSAGE-DESERIALIZATION.json');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),row.sha256,row.path);
let code=readFileSync(source,'utf8');
assert.equal(code.split('N08-CURRENT-PRESENTATION-QUEUE.json').length,2);
code=code.replace('N08-CURRENT-PRESENTATION-QUEUE.json','N08-BROWSER-MESSAGE-DESERIALIZATION.json');
code=code.replace("'current-presentation-queue','FULL120_CURRENT_SOURCE_CALLBACK_QUEUE_DIAGNOSTIC_NOT_QUALIFICATION'","'browser-message-deserialization','NATIVE_BLINK_MESSAGE_SCOPES_FIRST20_FULL120_INSTANCE_NOT_QUALIFICATION'");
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
const anchor='const out=mkdtempSync';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,patches.map(([a,b])=>'replace('+JSON.stringify(a)+','+JSON.stringify(b)+');').join('\n')+'\n'+anchor);
code=code.replace('[import.meta.filename,source,receipt,contract]','[import.meta.filename,source,receipt,contract,'+[import.meta.filename,helper].map(p=>JSON.stringify(p)).join(',')+']');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/retained-browser-queue-capture-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),helper,helperSha256:hashFile(helper),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
