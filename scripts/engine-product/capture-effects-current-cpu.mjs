/** Bounded CPU samples alongside native cache tasks, with explicit clock brackets. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-fence-callback-trace.mjs');let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('N08-FENCE-CALLBACK-TRACE.json','N08-EFFECTS-CURRENT-CPU.json');
replace("helperReplace('if(inputs>20)','if(inputs>8)');","helperReplace('if(inputs>20)','if(inputs>16)');");
replace("helperReplace('inputCount:20','inputCount:8');","helperReplace('inputCount:20','inputCount:16');");
replace("helperReplace('assert.equal(markers.inputs,20)','assert.equal(markers.inputs,8)');","helperReplace('assert.equal(markers.inputs,20)','assert.equal(markers.inputs,16)');");
replace('First8inputs only;','First16inputs only;');
replace("'fence-callback-trace','FIRST8_NATIVE_CACHE_TASKS_GPU_FLOWS_FULL120_INPUT_NOT_QUALIFICATION'","'effects-current-cpu','FIRST16_NATIVE_CACHE_TASKS_AND_CPU_FULL120_INPUT_NOT_QUALIFICATION'");
const start=`await cdp.call('Profiler.enable');await cdp.call('Profiler.setSamplingInterval',{interval:250});await evaluate('performance.mark("cache-cpu-start-before")');await cdp.call('Profiler.start');await evaluate('performance.mark("cache-cpu-start-after")');`;
replace('serviceTrace=createGpuServiceTrace(cdp,evaluate,out);await serviceTrace.start();','serviceTrace=createGpuServiceTrace(cdp,evaluate,out);await serviceTrace.start();'+start.replaceAll('"','\\"'));
const stop=`await evaluate('performance.mark("cache-cpu-stop-before")');const cpu=(await cdp.call('Profiler.stop')).profile;await evaluate('performance.mark("cache-cpu-stop-after")');await cdp.call('Profiler.disable');assert(cpu.samples.length>0&&cpu.samples.length<=30000&&cpu.samples.length===cpu.timeDeltas.length);const bytes=JSON.stringify(cpu);assert(Buffer.byteLength(bytes)<=33554432);const cpuPath=join(out,'cache-task.cpuprofile');writeFileSync(cpuPath,bytes,{flag:'wx'});artifacts.push(cpuPath);state.cacheTaskCpu={path:cpuPath,samples:cpu.samples.length,intervalUs:250};`;
replace('if(index===7){state.gpuServiceTrace=', 'if(index===15){'+stop.replaceAll('"','\\"')+'state.gpuServiceTrace=');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/effects-current-cpu-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
