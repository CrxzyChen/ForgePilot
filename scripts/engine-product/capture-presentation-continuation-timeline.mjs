/** Fifteen seconds of existing production callbacks; not a performance gate. */
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
assert.equal(process.argv.length,5,'Expected prepared.json, failed ordinary gate, collector');
const source=resolve(process.argv[4]),failedPath=resolve(process.argv[3]),failed=JSON.parse(readFileSync(failedPath,'utf8'));
assert.equal(failed.status,'FAIL');assert.deepEqual(failed.changedInputs,[]);assert.equal(hashFile(source),failed.hashes[source]);
const contract=resolve('docs/development/contracts/N08-PRESENTATION-CONTINUATION-TIMELINE.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/fence-timeline-capture-adapter-'));
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'studio-engine-profile-window', 'CURRENT_ENGINE_LOAD_600_WARM_3600_MEASURED_NOT_FULL_QUALIFICATION'","'presentation-continuation-timeline','ORDINARY_FENCE_TIMELINE_DIAGNOSTIC_NOT_QUALIFICATION'");
replace("id: 'ordinary-'+p.profile.preset+'-4200-draws-current-native-clock-and-normal-retirement'","id:'ordinary-'+p.profile.preset+'-fifteen-second-existing-fence-and-draw-events'");
replace("assert(await evaluate('window.__n08BeginDraws()')); await command('runtime.resume', { continuous: true });", "await evaluate('window.__n08FenceTrace.begin()');assert(await evaluate('window.__n08BeginDraws()'));await command('runtime.resume',{continuous:true});");
const start=code.indexOf('    const started = performance.now(); let captured = false;'),end=code.indexOf("state.draws = await evaluate('window.__n08Draws.report()');",start);assert(start>0&&end>start);
replace(code.slice(start,end),`    await delay(15000);
    const trace=await evaluate('(()=>{window.__n08FenceTrace.end();return window.__n08FenceTrace.report();})()');
    const tracePath=join(out,'presentation-fence-timeline.json'),traceText=JSON.stringify(trace);writeFileSync(tracePath,traceText);artifacts.push(tracePath);state.timeline={path:tracePath,sha256:hashFile(tracePath),rows:trace.rows.length,overflow:trace.overflow,candidates:trace.candidates};saveState();
    assert(trace.rows.length>0&&trace.rows.length<=16384);assert.equal(trace.overflow,0);assert(Buffer.byteLength(traceText)<=2*1024*1024);
    state.profileRuntime=await command('runtime.read_state');state.runningProcesses=snapshot();assert(state.runningProcesses.nativeIdentities.some(r=>r.args.includes('--host-schedule')));assert(state.runningProcesses.nativeIdentities.some(r=>!r.args.includes('--host-schedule')));
    `);
replace('assert.equal(state.runningGeometry.audio.liveCursors,1);',"assert(['running','paused'].includes(state.profileRuntime.status));");
replace('state.measurement = measure(state); state.negativeControls = rejectCorruption();',`assert.equal(state.ledger.report?.status,'COMPLETE');assert.equal(state.ledger.report.completionClock?.status,'COMPLETE');assert.equal(state.ledger.report.omitted,0);assert.equal(state.ledger.report.completionClock.omitted,0);
    const rows=state.ledger.report.completionClock.commits;assert(rows.length===state.ledger.report.afterTick);let previous=BigInt(0);for(const[i,row]of rows.entries()){assert.equal(row.tick,i+1);assert.match(row.completedAtNs,/^(0|[1-9]\\d*)$/u);const now=BigInt(row.completedAtNs);assert(now>=previous);previous=now;}
    assert.equal(state.draws.status,'COLLECTING');assert.equal(state.draws.failedDraws,0);assert.equal(state.draws.owner.session,state.ledger.report.session);assert.equal(state.draws.owner.revision,state.ledger.report.revision);
    state.measurement={status:'TIMELINE_CAPTURED',qualification:'NOT_RUN',timeline:state.timeline,runtimeStatus:state.profileRuntime.status,overload:state.profileRuntime.hostScheduleOverload??null,commits:rows.length,draws:{attempts:state.draws.attempts,pending:state.draws.pending,complete:state.draws.frames.length},scope:'Existing zero-timeout fence polls and CPU callback boundaries only. A ready first poll is only an upper bound, not GPU elapsed time or physical presentation. All overloads retained.'};state.negativeControls=[];`);
replace('[process.argv[1],import.meta.filename,',`[process.argv[1],import.meta.filename,${[import.meta.filename,source,contract,failedPath].map(p=>JSON.stringify(p)).join(',')},`);
const generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated),edits},null,2));
await import(pathToFileURL(generated).href);
