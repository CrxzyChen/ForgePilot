/** Bounded diagnostic on the unchanged ordinary build; never performance qualification. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-MAIN-REENTRY-PROFILE.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/main-reentry-profile-adapter-'));
const helperSource=resolve('scripts/engine-product/scheduler-state-browser-trace.mjs');
let helper=readFileSync(helperSource,'utf8');
const helperEdits=[];
function patch(a,b){assert.equal(helper.split(a).length,2,a);helper=helper.replace(a,()=>b);helperEdits.push({before:a,after:b});}
patch("['devtools.timeline','blink.user_timing','cc','viz','benchmark','disabled-by-default-cc.debug.scheduler']",
 "['devtools.timeline','blink.user_timing','cc','disabled-by-default-cc.debug.scheduler','toplevel','blink','blink.bindings','v8.execute']");
patch("cpuProfiler:false,scope:","cpuProfiler:true,samplingIntervalUs:1000,scope:");
patch("   await evaluate('window.__n08MainGpu.start()');",
 `   await cdp.call('Profiler.enable');await cdp.call('Profiler.setSamplingInterval',{interval:1000});
   await cdp.call('Profiler.start');await evaluate('window.__n08MainGpu.start()');`);
patch("   assert.equal(scalar.status,'COMPLETE');",
 `   const cpu=(await cdp.call('Profiler.stop')).profile;await cdp.call('Profiler.disable');
   assert(cpu.samples.length>0&&cpu.samples.length<=20000);
   const cpuText=JSON.stringify(cpu);assert(Buffer.byteLength(cpuText)<=33554432);
   writeFileSync(join(out,'main-reentry-cpu.json'),cpuText,{flag:'wx'});
   assert.equal(scalar.status,'COMPLETE');`);
const helperPath=join(out,'browser-trace.mjs');writeFileSync(helperPath,helper);
const source=resolve('scripts/engine-product/capture-viz-frame-window.mjs');
let code=readFileSync(source,'utf8');
code=code.replaceAll('N08-VIZ-FRAME-WINDOW.json','N08-MAIN-REENTRY-PROFILE.json');
code=code.replace("resolve('scripts/engine-product/viz-frame-browser-trace.mjs')",JSON.stringify(helperPath));
code=code.replace("'viz-frame-window','CURRENT_WARM32_EXACT_FRAME_PIPELINE_ORIGINAL4200_NOT_QUALIFICATION'",
 "'main-reentry-profile','ORDINARY_WARM32_TASK_GC_DESERIALIZE_SAMPLING_ORIGINAL4200_DIAGNOSTIC'");
code=code.replace("'main-frame-gpu.json']","'main-frame-gpu.json','main-reentry-cpu.json']");
code=code.replace('[import.meta.filename,helper,contract]',`[import.meta.filename,helper,contract,${JSON.stringify(import.meta.filename)},${JSON.stringify(helperSource)}]`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,
 (_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),helperSource,
 helperSourceSha256:hashFile(helperSource),helperEdits,helperPath,helperSha256:hashFile(helperPath),
 contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
