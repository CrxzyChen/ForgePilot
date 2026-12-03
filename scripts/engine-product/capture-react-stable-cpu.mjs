/** Keep startup samples, but bracket them away from stable React attribution. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-REACT-STABLE-CPU.json');for(const r of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(r.path),r.sha256,r.path);
const source=resolve('scripts/engine-product/capture-receiver-native-scopes.mjs');let code=readFileSync(source,'utf8');
assert.equal(code.split('N08-RECEIVER-NATIVE-SCOPES.json').length,2);code=code.replace('N08-RECEIVER-NATIVE-SCOPES.json','N08-REACT-STABLE-CPU.json');
const start=`await cdp.call('Profiler.enable');await cdp.call('Profiler.setSamplingInterval',{interval:250});await evaluate('performance.mark("cache-cpu-start-before")');await cdp.call('Profiler.start');await evaluate('performance.mark("cache-cpu-start-after")');`;
const stop=`await evaluate('performance.mark("cache-cpu-stop-before")');const cpu=(await cdp.call('Profiler.stop')).profile;await evaluate('performance.mark("cache-cpu-stop-after")');await cdp.call('Profiler.disable');assert(cpu.samples.length>0&&cpu.samples.length<=30000&&cpu.samples.length===cpu.timeDeltas.length);const bytes=JSON.stringify(cpu);assert(Buffer.byteLength(bytes)<=33554432);const cpuPath=join(out,'cache-task.cpuprofile');writeFileSync(cpuPath,bytes,{flag:'wx'});artifacts.push(cpuPath);state.cacheTaskCpu={path:cpuPath,samples:cpu.samples.length,intervalUs:250};`;
const edits=[
 ['serviceTrace=createGpuServiceTrace(cdp,evaluate,out);await serviceTrace.start();','serviceTrace=createGpuServiceTrace(cdp,evaluate,out);await serviceTrace.start();'+start.replaceAll('"','\\"')],
 ['if(index===7){state.gpuServiceTrace=','if(index===7){'+stop.replaceAll('"','\\"')+'state.gpuServiceTrace='],
];
const anchor='const changes=[';assert.equal(code.split(anchor).length,2);code=code.replace(anchor,edits.map(([a,b])=>'replace('+JSON.stringify(a)+','+JSON.stringify(b)+');').join('\n')+'\n'+anchor);
code=code.replace("'receiver-native-scopes','FIRST8_CURRENT_CALL_DECODE_GC_BROWSER_FULL120_NOT_QUALIFICATION'","'react-stable-cpu','FIRST8_BRACKETED_CPU_CALL_NATIVE_BROWSER_FULL120_NOT_QUALIFICATION'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/react-stable-cpu-capture-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,contractSha256:hashFile(contract),source,sourceSha256:hashFile(source),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
