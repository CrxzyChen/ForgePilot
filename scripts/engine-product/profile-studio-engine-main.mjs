/** Diagnose the actual ordinary main process, keeping overload failures explicit. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const source=resolve('artifacts/engine-product/N08/engine-profile-collector-ocgUNJ/capture.mjs');
const failedPath=resolve('artifacts/engine-functional/N08/studio-engine-profile-window/run-fTP9TR/result.json'),failed=JSON.parse(readFileSync(failedPath,'utf8'));
assert.equal(failed.status,'FAIL');assert.deepEqual(failed.changedInputs,[]);assert.equal(hashFile(source),failed.hashes[source]);
const contract=resolve('docs/development/contracts/N08-ENGINE-PROFILE-MAIN-CPU.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/engine-profile-main-adapter-'));
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'studio-engine-profile-window', 'CURRENT_ENGINE_LOAD_600_WARM_3600_MEASURED_NOT_FULL_QUALIFICATION'","'studio-engine-profile-main-cpu','ORDINARY_MAIN_CPU_DIAGNOSTIC_NOT_QUALIFICATION'");
replace("id: 'ordinary-'+p.profile.preset+'-4200-draws-current-native-clock-and-normal-retirement'","id:'ordinary-'+p.profile.preset+'-fifteen-second-main-cpu-profile'");
replace('exitPromise, cdp, normal = false;', 'exitPromise, cdp, mainCdp, normal = false;');
replace("p.entry, '--remote-debugging-address=127.0.0.1'", "p.entry,'--inspect=127.0.0.1:0', '--remote-debugging-address=127.0.0.1'");
replace("assert(await evaluate('window.__n08BeginDraws()')); await command('runtime.resume', { continuous: true });", `const inspector=readFileSync(join(out,'stderr.log'),'utf8').match(/Debugger listening on (ws:\\/\\/127\\.0\\.0\\.1:\\d+\\/[^\\s]+)/u);assert(inspector,'OWNED_MAIN_INSPECTOR_MISSING');
    mainCdp=await connect(inspector[1]);await mainCdp.call('Profiler.enable');await mainCdp.call('Profiler.setSamplingInterval',{interval:1000});await mainCdp.call('Profiler.start');
    state.profileStartedAt=performance.now();assert(await evaluate('window.__n08BeginDraws()'));await command('runtime.resume',{continuous:true});`);
const start=code.indexOf('    const started = performance.now(); let captured = false;'),end=code.indexOf("state.draws = await evaluate('window.__n08Draws.report()');",start);
assert(start>0&&end>start);
replace(code.slice(start,end), `    await delay(15000);const cpu=await mainCdp.call('Profiler.stop');await mainCdp.call('Profiler.disable');mainCdp.close();mainCdp=undefined;
    const cpuPath=join(out,'main-cpu.json'),cpuText=JSON.stringify(cpu.profile);writeFileSync(cpuPath,cpuText);artifacts.push(cpuPath);state.cpu={path:cpuPath,sha256:hashFile(cpuPath),samples:cpu.profile.samples.length,durationMs:(cpu.profile.endTime-cpu.profile.startTime)/1000};saveState();
    assert(cpu.profile.samples.length>0&&cpu.profile.samples.length<=40000);assert(Buffer.byteLength(cpuText)<=32*1024*1024);
    state.profileRuntime=await command('runtime.read_state');state.runningProcesses=snapshot();assert(state.runningProcesses.nativeIdentities.some(r=>r.args.includes('--host-schedule')));assert(state.runningProcesses.nativeIdentities.some(r=>!r.args.includes('--host-schedule')));
    `);
replace('assert.equal(state.runningGeometry.audio.liveCursors,1);', "assert(['running','paused'].includes(state.profileRuntime.status));");
replace('state.measurement = measure(state); state.negativeControls = rejectCorruption();', `assert.equal(state.ledger.report?.status,'COMPLETE');assert.equal(state.ledger.report.completionClock?.status,'COMPLETE');assert.equal(state.ledger.report.omitted,0);assert.equal(state.ledger.report.completionClock.omitted,0);
    const rows=state.ledger.report.completionClock.commits;assert(rows.length===state.ledger.report.afterTick);let previous=BigInt(0);for(const[i,row]of rows.entries()){assert.equal(row.tick,i+1);assert.match(row.completedAtNs,/^(0|[1-9]\\d*)$/u);const now=BigInt(row.completedAtNs);assert(now>=previous);previous=now;}
    assert.equal(state.draws.status,'COLLECTING');assert.equal(state.draws.failedDraws,0);assert.equal(state.draws.owner.session,state.ledger.report.session);assert.equal(state.draws.owner.revision,state.ledger.report.revision);
    state.measurement={status:'PROFILE_CAPTURED',qualification:'NOT_RUN',cpu:state.cpu,runtimeStatus:state.profileRuntime.status,overload:state.profileRuntime.hostScheduleOverload??null,commits:rows.length,draws:{attempts:state.draws.attempts,pending:state.draws.pending,complete:state.draws.frames.length},scope:'Main V8 sample weights only; overload preserved; no4200 qualification.'};state.negativeControls=[];`);
replace('cdp?.close(); saveState();', 'mainCdp?.close();cdp?.close(); saveState();');
replace('[process.argv[1],import.meta.filename,',`[process.argv[1],import.meta.filename,${JSON.stringify(source)},${JSON.stringify(contract)},${JSON.stringify(failedPath)},`);
const generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated),edits},null,2));
await import(pathToFileURL(generated).href);
