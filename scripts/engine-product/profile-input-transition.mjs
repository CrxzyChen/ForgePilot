import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const gatePath=resolve('artifacts/engine-functional/N08/input-composed-marker/run-4Av2de/result.json'),gate=JSON.parse(readFileSync(gatePath,'utf8'));
assert.equal(gate.status,'FAIL');assert.deepEqual(gate.changedInputs,[]);
const source=Object.keys(gate.hashes).find(p=>p.includes('input-composed-capture-adapter-')&&p.endsWith('capture.mjs'));assert(source);assert.equal(hashFile(source),gate.hashes[source]);
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'input-composed-marker','ORDINARY_SEMANTIC_INPUT_COMPOSED_PIXEL_NOT_PHYSICAL_QUALIFICATION'","'input-transition-profile','ORDINARY_MAIN_CPU_DIAGNOSTIC_OVERLOAD_RETAINED_NOT_QUALIFICATION'");
replace('exitPromise, cdp, normal = false;', 'exitPromise, cdp, mainCdp, profiling=false, normal = false;');
replace("p.entry, '--remote-debugging-address=127.0.0.1'","p.entry, '--inspect=127.0.0.1:0', '--remote-debugging-address=127.0.0.1'");
replace('function saveState() {',`async function stopProfile(){
 if(!profiling)return;profiling=false;
 const {profile}=await mainCdp.call('Profiler.stop');await mainCdp.call('Profiler.disable');
 assert(profile.samples.length>0&&profile.samples.length<=40000);const text=JSON.stringify(profile);assert(Buffer.byteLength(text)<=32*1024*1024);
 const path=save('transition-main-cpu',profile);state.cpuProfile={path,sha256:hashFile(path),samples:profile.samples.length,durationMs:(profile.endTime-profile.startTime)/1000};
 mainCdp.close();mainCdp=undefined;saveState();
}
function saveState() {`);
replace("    if(state.inputMode==='continuous'){",`    if(state.inputMode==='continuous'){
      const inspector=readFileSync(join(out,'stderr.log'),'utf8').match(/Debugger listening on (ws:\\/\\/127\\.0\\.0\\.1:\\d+\\/[^\\s]+)/u);assert(inspector);mainCdp=await connect(inspector[1]);
      await mainCdp.call('Profiler.enable');await mainCdp.call('Profiler.setSamplingInterval',{interval:500});await mainCdp.call('Profiler.start');profiling=true;`);
replace("state.warmupRuntime=await evaluate('({tick:window.__n08Tick,status:window.__n08RuntimeStatus})');saveState();", "state.warmupRuntime=await evaluate('({tick:window.__n08Tick,status:window.__n08RuntimeStatus})');await stopProfile();saveState();");
replace('    try{state.diagnosticFailure=',"    try{await stopProfile();}catch(error){state.profileError=String(error);}\n    try{state.diagnosticFailure=");
replace('cdp?.close(); saveState();','mainCdp?.close();cdp?.close(); saveState();');
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,gatePath].map(p=>JSON.stringify(p)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-transition-profile-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),gatePath,gateSha256:hashFile(gatePath),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
