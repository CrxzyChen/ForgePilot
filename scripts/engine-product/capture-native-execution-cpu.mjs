/** Same-window CPU samples and explicit native/browser spans; diagnostics only. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-native-message-tasks.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('N08-NATIVE-MESSAGE-TASKS.json','N08-NATIVE-EXECUTION-CPU.json');
const changes=[
  ['const names=[]; let inputs=0,active=true;','const names=[],deferred=[]; let inputs=0,active=true;'],
  ['names.push(name);performance.mark(name,{startTime,detail});','names.push(name);deferred.push({name,startTime,detail});'],
  ['const result={version:',"for(const row of deferred)performance.mark(row.name,{startTime:row.startTime,detail:row.detail});deferred.length=0;const result={version:"],
];
replace("const helper=join(out,'observer.mjs');",changes.map(([a,b])=>'helperReplace('+JSON.stringify(a)+','+JSON.stringify(b)+');').join('\n')+"\nconst helper=join(out,'observer.mjs');");
replace("'native-message-tasks','FIRST8_MESSAGE_DATA_GC_BROWSER_TASKS_FULL120_INPUT_NOT_QUALIFICATION'","'native-execution-cpu','FIRST8_SAME_CLOCK_NATIVE_CPU_FULL120_DIAGNOSTIC'");
const start=`await cdp.call('Profiler.enable');await cdp.call('Profiler.setSamplingInterval',{interval:250});await evaluate('performance.mark("cache-cpu-start-before")');await cdp.call('Profiler.start');await evaluate('performance.mark("cache-cpu-start-after")');`;
replace('serviceTrace=createGpuServiceTrace(cdp,evaluate,out);await serviceTrace.start();','serviceTrace=createGpuServiceTrace(cdp,evaluate,out);await serviceTrace.start();'+start.replaceAll('"','\\"'));
const stop=`await evaluate('performance.mark("cache-cpu-stop-before")');const cpu=(await cdp.call('Profiler.stop')).profile;await evaluate('performance.mark("cache-cpu-stop-after")');await cdp.call('Profiler.disable');assert(cpu.samples.length>0&&cpu.samples.length<=30000&&cpu.samples.length===cpu.timeDeltas.length);const bytes=JSON.stringify(cpu);assert(Buffer.byteLength(bytes)<=33554432);const cpuPath=join(out,'cache-task.cpuprofile');writeFileSync(cpuPath,bytes,{flag:'wx'});artifacts.push(cpuPath);state.cacheTaskCpu={path:cpuPath,samples:cpu.samples.length,intervalUs:250};`;
replace('if(index===7){state.gpuServiceTrace=','if(index===7){'+stop.replaceAll('"','\\"')+'state.gpuServiceTrace=');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-execution-cpu-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
