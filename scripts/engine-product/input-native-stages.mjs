/** Derive the current worker diagnostic, preserving its frozen original files. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-INPUT-NATIVE-STAGES.json');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),row.sha256,row.path);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-native-stage-adapter-')),records=[];
function derive(name,source,edit){source=resolve(source);let code=readFileSync(source,'utf8');const edits=[];
  const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
  code=edit(replace,code)??code;
  code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
  const generated=join(out,name+'.mjs');writeFileSync(generated,code);records.push({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated),edits});return generated;
}
const hooks=derive('hooks','scripts/engine-product/input-worker-stage-hooks.mjs',replace=>{
  replace('/** Isolated-build instrumentation;',`import {extendNativeStages} from ${JSON.stringify(pathToFileURL(resolve('scripts/engine-product/input-native-stage-hooks.mjs')).href)};\n/** Isolated-build instrumentation;`);
  replace('  return `{','  extendNativeStages(add);\n  return `{');
});
const capture=derive('capture','scripts/engine-product/capture-current-presentation-queue.mjs',replace=>{
  replace("assert(!native.args.includes('--trace-compound-cost'))", "assert(native.args.includes('--trace-compound-cost')&&native.args.includes('--trace-compound-after-tick=600'))");
});
const host=derive('host','scripts/engine-product/input-host-stages.mjs',replace=>{
  replace("capture:'capture-current-presentation-queue.mjs'",'capture:'+JSON.stringify(capture));
});
const generated=derive('worker','scripts/engine-product/input-worker-stages.mjs',replace=>{
  replace("'./input-worker-stage-hooks.mjs'",JSON.stringify(pathToFileURL(hooks).href));
  replace("resolve('scripts/engine-product/input-host-stages.mjs')",JSON.stringify(host));
  replace("const contract=resolve('docs/development/contracts/N08-INPUT-WORKER-STAGES.json')","const contract=resolve('docs/development/contracts/N08-INPUT-NATIVE-STAGES.json')");
  replace('"resolve(\'docs/development/contracts/N08-INPUT-WORKER-STAGES.json\')"','"resolve(\'docs/development/contracts/N08-INPUT-NATIVE-STAGES.json\')"');
  replace("code=code.replace(old,'docs/development/contracts/N08-INPUT-WORKER-STAGES.json')","code=code.replace(old,'docs/development/contracts/N08-INPUT-NATIVE-STAGES.json')");
  replace("'input-worker-stages','CURRENT120_WORKER_INPUT_AND_RENDERER_QUEUE_DIAGNOSTIC_NOT_QUALIFICATION'","'input-native-stages','CURRENT120_NATIVE_INPUT_AND_RENDERER_QUEUE_DIAGNOSTIC_NOT_QUALIFICATION'");
  replace('state.workerInputStages=rpc;artifacts.push(rpcPath);normal = true;', "state.workerInputStages=rpc;artifacts.push(rpcPath);const nativePath=join(out,'input-native-compound.json');const native=read(nativePath);assert.equal(native.identity,'n08-input-native-compound/1');assert.equal(native.clientOverflow,0);assert.equal(native.text.trim().split(String.fromCharCode(10)).length,128);assert(native.bytes<=65536);state.nativeInputStages=native;artifacts.push(nativePath);normal = true;");
});
writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,contractSha256:hashFile(contract),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),records},null,2));
await import(pathToFileURL(generated).href);
