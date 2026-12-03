import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/cold-native-build-adapter-')),contract=resolve('docs/development/contracts/N08-COLD-NATIVE-STAGES.json');
const hookSource=resolve('scripts/engine-product/cold-worker-stage-hooks.mjs');
const edits=[
 {file:'studio/runtime-host/spawn-native-worker-pipes.ts',edits:[["return spawn(executable, [], {","return spawn(executable, ['--trace-compound-cost'], {"]]},
 {file:'studio/workspace/runtime-session-worker.ts',edits:[
  ['let commitCutId = 0;',`let commitCutId = 0;let n08NativeText='',n08NativeBytes=0;(globalThis as any).__n08NativeChunk=(chunk:Buffer)=>{n08NativeBytes+=chunk.byteLength;if(n08NativeBytes>65536)throw Error('N08_NATIVE_STDERR_BOUND');n08NativeText+=chunk.toString('utf8');};`],
  ['message={...message,n08WorkerStages:',"message={...message,n08NativeCostText:n08NativeText,n08WorkerStages:"],
  ['n08WorkerRows=[];n08WorkerDropped=0;port.postMessage','n08WorkerRows=[];n08WorkerDropped=0;n08NativeText=\'\';port.postMessage'],
 ]},
 {file:'studio/runtime-host/worker-native-pipe-process.ts',edits:[["          socket.on('data', (chunk: Buffer) => {","          socket.on('data', (chunk: Buffer) => {if(index===1)(globalThis as any).__n08NativeChunk(chunk);"]]},
 {file:'studio/runtime-host/native-session-host.ts',edits:[["      case 'reply': {const n08ReplyStart=performance.now();","      case 'reply': {const n08ReplyStart=performance.now();const nativeText=(message as unknown as {n08NativeCostText?:string}).n08NativeCostText;if(nativeText)(globalThis as any).__n08NativeText(nativeText);"]]},
];
const hooks=join(out,'hooks.mjs');writeFileSync(hooks,`import {transforms as original,kinds} from ${JSON.stringify(pathToFileURL(hookSource).href)};const transforms=structuredClone(original);for(const item of ${JSON.stringify(edits)}){const existing=transforms.find(r=>r.file===item.file);if(existing)existing.edits.push(...item.edits);else transforms.push(item);}export {kinds,transforms};`);
const records=[];
function derive(name,source,edit){let code=readFileSync(source,'utf8');const patches=[];const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);patches.push({before,after});};edit(replace);
 code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
 const generated=join(out,name+'.mjs');writeFileSync(generated,code);records.push({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated),patches});return generated;
}
const init="let n08NativeBytes=0,n08NativeText='';globalThis.__n08NativeText=text=>{n08NativeBytes+=Buffer.byteLength(text);if(n08NativeBytes>65536)throw Error('N08_NATIVE_STDERR_BOUND');n08NativeText+=text;};";
const dump="finalCount++;clearInterval(n08Pulse);writeFileSync(out+'/native-compound-cost.jsonl',n08NativeText);writeFileSync(out+'/native-compound-cost-receipt.json',JSON.stringify({version:'native-compound-cost-collection/1',bytes:n08NativeBytes,maxBytes:65536,maxRecords:128}));";
const schedule=derive('schedule',resolve('scripts/engine-product/prepare-cold-schedule-stages.mjs'),replace=>{
 replace('const init=phases.init','let init=phases.init');replace('const dump=phases.dump','let dump=phases.dump');
 replace('const records=[];',`init+=${JSON.stringify(init)};dump=dump.replace('finalCount++;clearInterval(n08Pulse);',${JSON.stringify(dump)});\nconst records=[];`);
});
const prepared=derive('worker',resolve('scripts/engine-product/prepare-cold-worker-stages.mjs'),replace=>{
 replace("'./cold-worker-stage-hooks.mjs'",JSON.stringify(pathToFileURL(hooks).href));
 replace("resolve('scripts/engine-product/prepare-cold-schedule-stages.mjs')",JSON.stringify(schedule));
 replace("resolve('scripts/engine-product/cold-worker-stage-hooks.mjs')",JSON.stringify(hooks));
 replace('[source,contract,hooks,import.meta.filename]','[source,contract,hooks,import.meta.filename,'+[contract,hookSource,import.meta.filename].map(p=>JSON.stringify(p)).join(',')+']');
 // The base wrapper's insertion point follows the modified let declaration.
 replace("replace('const init=phases.init'","replace('let init=phases.init'");
 replace('\\nconst init=phases.init`);','\\nlet init=phases.init`);');
});
writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,contractSha256:hashFile(contract),hookSource,hookSourceSha256:hashFile(hookSource),hooks,hooksSha256:hashFile(hooks),edits,records},null,2));
await import(pathToFileURL(prepared).href);
