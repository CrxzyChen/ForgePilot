import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('artifacts/engine-product/N08/bounds-version-capture-adapter-AhVTbx/capture.mjs'),priorPath=resolve('artifacts/engine-functional/N08/bounds-version-window/run-5cLDwR/result.json');
const prior=JSON.parse(readFileSync(priorPath,'utf8'));assert.equal(prior.status,'FAIL');assert.equal(hashFile(source),prior.hashes[source]);assert.deepEqual(prior.changedInputs,[]);
const contract=resolve('docs/development/contracts/N08-COLD-HOST-PROFILE.json'),out=mkdtempSync(resolve('artifacts/engine-product/N08/cold-host-profile-adapter-'));
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'bounds-version-window','ORDINARY_PRIVATE_BOUNDS_VERSION_WORK_AND_GPU_DIAGNOSTIC_NOT_QUALIFICATION'","'cold-host-profile','ORDINARY_COLD_MAIN_RENDERER_CPU_PROFILES_OVERLOADS_RETAINED'");
replace('exitPromise, cdp, normal = false;', 'exitPromise, cdp, mainCdp, profiling=false, normal = false;');
replace("p.entry, '--remote-debugging-address=127.0.0.1'","p.entry, '--inspect=127.0.0.1:0', '--remote-debugging-address=127.0.0.1'");
replace('function saveState() {',`async function stopEarlyProfiles(){
 if(!profiling)return;profiling=false;state.earlyProfiles={};
 for(const[name,client]of [['main',mainCdp],['renderer',cdp]]){
  const before=(await client.call('Runtime.evaluate',{expression:'({now:performance.now(),origin:performance.timeOrigin})',returnByValue:true})).result.value;
  const result=await client.call('Profiler.stop');await client.call('Profiler.disable');const profile=result.profile;
  const text=JSON.stringify(profile);assert(profile.samples.length>0&&profile.samples.length<=40000);assert(Buffer.byteLength(text)<=32*1024*1024);
  const path=save('cold-'+name+'-cpu',profile);state.earlyProfiles[name]={path,sha256:hashFile(path),samples:profile.samples.length,durationMs:(profile.endTime-profile.startTime)/1000,stopClockBefore:before};
 }
 mainCdp.close();mainCdp=undefined;state.earlyBounds=await evaluate('window.__n08BoundsKeys.report()');validateBoundsWork(state.earlyBounds);saveState();
}
function saveState() {`);
replace("state.warmupResumed=await command('runtime.resume'",`const inspector=readFileSync(join(out,'stderr.log'),'utf8').match(/Debugger listening on (ws:\\/\\/127\\.0\\.0\\.1:\\d+\\/[^\\s]+)/u);assert(inspector,'OWNED_MAIN_INSPECTOR_MISSING');mainCdp=await connect(inspector[1]);
    state.profileStartClocks={};for(const[name,client]of [['main',mainCdp],['renderer',cdp]]){await client.call('Profiler.enable');await client.call('Profiler.setSamplingInterval',{interval:1000});await client.call('Profiler.start');state.profileStartClocks[name]=(await client.call('Runtime.evaluate',{expression:'({now:performance.now(),origin:performance.timeOrigin})',returnByValue:true})).result.value;}profiling=true;
    state.warmupResumed=await command('runtime.resume'`);
replace("saveState();assert.equal(state.warmupRuntime.status,'running',","await stopEarlyProfiles();saveState();assert.equal(state.warmupRuntime.status,'running',");
replace('    try{state.diagnosticFailure=',"    try{await stopEarlyProfiles();}catch(profileError){state.profileCaptureError=String(profileError);}\n    try{state.diagnosticFailure=");
replace('cdp?.close(); saveState();','mainCdp?.close();cdp?.close(); saveState();');
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,priorPath,contract].map(p=>JSON.stringify(p)).join(',')+',');
const generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),priorPath,priorSha256:hashFile(priorPath),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
