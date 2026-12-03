/** Original full120 input checks, with an explicitly identified diagnostic scheduler. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('artifacts/engine-product/N08/input-game-picking-adapter-Unh3B3/capture.mjs');
const receipt=JSON.parse(readFileSync('artifacts/engine-functional/N08/input-game-picking/run-a7lYZv/result.json','utf8'));assert.equal(hashFile(source),receipt.hashes[source]);
const gatePath=resolve('artifacts/engine-product/N08/input-publication-capture-adapter-2FJ6hG/derivation.json'),gate=JSON.parse(readFileSync(gatePath,'utf8'));assert.equal(hashFile(gate.helper),gate.helperSha256);
const buildPath=resolve('artifacts/engine-product/N08/host-permit-probe-502d559m/result.json'),build=JSON.parse(readFileSync(buildPath,'utf8'));assert.equal(build.status,'PASS');assert.equal(hashFile(build.binary),build.binarySha256);
const prepared=JSON.parse(readFileSync(resolve(process.argv[2]),'utf8'));
const method=Object.keys(prepared.artifactHashes).filter(p=>p.endsWith('method.json')).map(p=>JSON.parse(readFileSync(p,'utf8'))).find(m=>m.identity==='n08-studio-window-clock-build-method/1');assert(method?.fullOrdinaryBuild);
const counts={};for(const e of method.edits){const name=e.path.replaceAll('\\','/').split('/').at(-1);counts[name]=(counts[name]??0)+1;}
assert.deepEqual(counts,{'workbench-runtime-store.ts':1,'main.tsx':1,'main.ts':1,'native-session-host.ts':6,'runtime-control-service.ts':12,'native-host-scheduler.ts':6});
let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,b);edits.push({before:a,after:b});}
replace("'input-game-picking','ORDINARY_GAME_INPUT_WITHOUT_UNUSED_EDITOR_PICKING_NOT_PHYSICAL_QUALIFICATION'","'host-permit-trace','FULL120_EXACT_CORE_SCHEDULER_DIAGNOSTIC_NOT_QUALIFICATION'");
for(const[a,b]of gate.patches.slice(1))replace(a,b);
replace("  for (const row of r.nativeIdentities) { assert.equal(resolve(row.executable).toLowerCase(), resolve(p.runtime.path).toLowerCase()); assert.equal(hashFile(row.executable), p.runtime.sha256); }",`  for (const row of r.nativeIdentities) { const scheduled=row.args.includes('--host-schedule');assert.equal(resolve(row.executable).toLowerCase(),resolve(scheduled?${JSON.stringify(build.binary)}:p.runtime.path).toLowerCase());assert.equal(hashFile(row.executable),scheduled?${JSON.stringify(build.binarySha256)}:p.runtime.sha256);assert.deepEqual(row.args.slice(1),scheduled?['--host-schedule','--trace-host-permits']:[]); }`);
replace("await evaluate('window.__n08FenceTrace.begin()');",`state.optionalDiagnostics=await evaluate('({fence:typeof window.__n08FenceTrace,gpu:typeof window.__n08GpuBatchTrace,schedule:typeof window.__n08ScheduleTrace,drawControl:typeof window.__n08DrawControl})');assert.deepEqual(state.optionalDiagnostics,{fence:'undefined',gpu:'undefined',schedule:'undefined',drawControl:'undefined'});
assert.equal(state.runningProcesses.nativeIdentities.filter(n=>n.args.includes('--host-schedule')).length,1);assert.equal(state.runningProcesses.nativeIdentities.filter(n=>!n.args.includes('--host-schedule')).length,1);
{const v=await mainCdp.call('Runtime.evaluate',{expression:'globalThis.__n08HostInputTrace.begin()',returnByValue:true});assert(!v.exceptionDetails);assert.equal(v.result.value,true);}`);
replace("if(index===19){state.presentationInputTrace=await evaluate('(()=>{window.__n08FenceTrace.end();return window.__n08FenceTrace.report();})()');assert.equal(state.presentationInputTrace.overflow,0);}",'');
replace('    mainCdp.close();mainCdp=undefined;',`{const v=await mainCdp.call('Runtime.evaluate',{expression:'globalThis.__n08HostInputTrace.end()',returnByValue:true});assert(!v.exceptionDetails);state.hostInputTrace=v.result.value;assert.equal(state.hostInputTrace.overflow,0);save('host-input-trace',state.hostInputTrace);}
    mainCdp.close();mainCdp=undefined;`);
replace("    for(const name of ['schedule-timeline.json','native-compound-cost.jsonl','native-compound-cost-receipt.json']){const path=join(out,name);assert(existsSync(path));artifacts.push(path);}","    state.optionalStageReports='ONLY_BOUNDED_HOST_PERMIT_TRACE';");
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[source,gatePath,gate.helper,buildPath,build.binary].map(p=>JSON.stringify(p)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/host-permit-capture-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({source,sha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated),buildPath,buildSha256:hashFile(buildPath),counts},null,2));await import(pathToFileURL(generated).href);
