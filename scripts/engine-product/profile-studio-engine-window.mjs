/** One bounded CPU diagnostic on the same ordinary mixed workload. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const source = resolve('artifacts/engine-product/N08/engine-profile-collector-oOXa5b/capture.mjs');
const failed = JSON.parse(readFileSync('artifacts/engine-functional/N08/studio-engine-profile-window/run-fO1Krj/result.json', 'utf8'));
assert.equal(failed.status, 'FAIL'); assert.deepEqual(failed.changedInputs, []); assert.equal(hashFile(source), failed.hashes[source]);
const contract = resolve('docs/development/contracts/N08-ENGINE-PROFILE-CPU.json');
const out = mkdtempSync(resolve('artifacts/engine-product/N08/engine-profile-cpu-adapter-'));
let code = readFileSync(source, 'utf8'); const edits = [];
function replace(before, after) { assert.equal(code.split(before).length, 2, before); code = code.replace(before, after); edits.push({ before, after }); }
replace("'studio-engine-profile-window', 'CURRENT_ENGINE_LOAD_600_WARM_3600_MEASURED_NOT_FULL_QUALIFICATION'", "'studio-engine-profile-cpu', 'BOUNDED_CURRENT_RENDERER_CPU_DIAGNOSTIC_NOT_QUALIFICATION'");
replace("id: 'ordinary-'+p.profile.preset+'-4200-draws-current-native-clock-and-normal-retirement'", "id:'ordinary-'+p.profile.preset+'-ten-second-renderer-cpu-profile'");
const start = code.indexOf('    const started = performance.now(); let captured = false;'), end = code.indexOf("state.draws = await evaluate('window.__n08Draws.report()');", start);
assert(start > 0 && end > start);
replace(code.slice(start, end), `    state.runningProcesses=snapshot();assert(state.runningProcesses.nativeIdentities.some(r=>r.args.includes('--host-schedule')));assert(state.runningProcesses.nativeIdentities.some(r=>!r.args.includes('--host-schedule')));
    await delay(10000);state.profileStart=await evaluate('({tick:window.__n08Tick,at:performance.now(),status:window.__n08RuntimeStatus})');
    await cdp.call('Profiler.enable');await cdp.call('Profiler.setSamplingInterval',{interval:1000});await cdp.call('Profiler.start');
    await delay(10000);const cpu=await cdp.call('Profiler.stop');await cdp.call('Profiler.disable');state.profileEnd=await evaluate('({tick:window.__n08Tick,at:performance.now(),status:window.__n08RuntimeStatus})');
    const cpuText=JSON.stringify(cpu.profile),cpuPath=join(out,'renderer-cpu.json');writeFileSync(cpuPath,cpuText);artifacts.push(cpuPath);state.cpu={path:cpuPath,sha256:hashFile(cpuPath),samples:cpu.profile.samples.length};saveState();
    assert(cpu.profile.samples.length>0&&cpu.profile.samples.length<=30000);assert(Buffer.byteLength(cpuText)<=32*1024*1024);
    `);
replace('state.measurement = measure(state); state.negativeControls = rejectCorruption();', `assert.equal(state.ledger.report?.status,'COMPLETE');assert.equal(state.ledger.report.completionClock?.status,'COMPLETE');assert.equal(state.ledger.report.omitted,0);assert.equal(state.ledger.report.completionClock.omitted,0);
    const rows=state.ledger.report.completionClock.commits;assert(rows.length===state.ledger.report.afterTick);let previous=BigInt(0);for(const[rowIndex,row]of rows.entries()){assert.equal(row.tick,rowIndex+1);assert.match(row.completedAtNs,/^(0|[1-9]\\d*)$/u);const now=BigInt(row.completedAtNs);assert(now>=previous);previous=now;}
    assert.equal(state.draws.status,'COLLECTING');assert.equal(state.draws.failedDraws,0);assert.equal(state.draws.owner.session,state.ledger.report.session);assert.equal(state.draws.owner.revision,state.ledger.report.revision);
    state.measurement={status:'PROFILE_CAPTURED',qualification:'NOT_RUN',cpu:state.cpu,start:state.profileStart,end:state.profileEnd,draws:{attempts:state.draws.attempts,pending:state.draws.pending,complete:state.draws.frames.length},commits:rows.length,scope:'V8 sampled CPU profile; partial draw evidence only. No fixed4200 window or performance qualification.'};state.negativeControls=[];`);
replace('[process.argv[1],import.meta.filename,', `[process.argv[1],import.meta.filename,${JSON.stringify(source)},${JSON.stringify(contract)},`);
const generated = join(out, 'capture.mjs'); writeFileSync(generated, code);
writeFileSync(join(out, 'derivation.json'), JSON.stringify({ source, sourceSha256: hashFile(source), generated, generatedSha256: hashFile(generated), contract, contractSha256: hashFile(contract), edits, scope: 'Separate CPU diagnostic, not a passing replacement for the failed full-window collector.' }, null, 2));
await import(pathToFileURL(generated).href);
