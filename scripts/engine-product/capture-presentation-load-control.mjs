import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('artifacts/engine-product/N08/cold-native-capture-adapter-JZmrAh/capture.mjs'),priorPath=resolve('artifacts/engine-functional/N08/cold-native-stages/run-EoIQjg/result.json');
const prior=JSON.parse(readFileSync(priorPath,'utf8'));assert.equal(prior.status,'FAIL');assert.equal(hashFile(source),prior.hashes[source]);assert.deepEqual(prior.changedInputs,[]);
const mode=process.argv[3];assert(['draw','suppress'].includes(mode));
const contract=resolve('docs/development/contracts/N08-PRESENTATION-LOAD-CONTROL.json');let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'cold-native-stages','ORDINARY_COLD_NATIVE_STAGES_OVERLOADS_RETAINED'","'presentation-load-control','CONTROLLED_PRESENTATION_LOAD_DIAGNOSTIC_NOT_PERFORMANCE_ACCEPTANCE'");
replace("id:'ordinary-'+p.profile.preset+'-fifteen-second-existing-fence-and-draw-events'","id:'controlled-'+p.profile.preset+'-'+"+JSON.stringify(mode));
const start=code.indexOf("    state.warmupResumed=await command('runtime.resume'"),end=code.indexOf('    for (const [file, h] of Object.entries(p.projectHashes))',start);assert(start>0&&end>start);
replace(code.slice(start,end),`    state.mode=${JSON.stringify(mode)};state.initialProcesses=snapshot();
    await evaluate('window.__n08DrawControl='+JSON.stringify({suppress:state.mode==='suppress',drawn:0,blocked:0,prepared:0,blockedPrepare:0}));
    state.resumed=await command('runtime.resume',{continuous:true});assert.equal(state.resumed.status,'running');
    await wait('window.__n08Tick>=64||window.__n08RuntimeStatus!=="running"',30);
    state.continuousOutcome=await evaluate('({tick:window.__n08Tick,status:window.__n08RuntimeStatus})');
    if(state.continuousOutcome.status==='running')await command('runtime.pause');
    state.finalRuntime=await command('runtime.read_state');assert.equal(state.finalRuntime.status,'paused');
    state.control=await evaluate('({...window.__n08DrawControl})');state.canvas=await evaluate('({...document.querySelector(".game-runtime-editor .engine-viewport-webgl").dataset})');
    for(const key of ['drawn','blocked','prepared','blockedPrepare'])assert(Number.isSafeInteger(state.control[key])&&state.control[key]>=0&&state.control[key]<=1e6);
    if(state.mode==='suppress'){assert(state.control.blocked>0);assert.equal(state.control.drawn,0);assert.equal(state.control.prepared,0);assert.equal(state.canvas.renderTick,String(state.initial.tick));}
    else{assert(state.control.drawn>0);assert.equal(state.control.blocked,0);}
    state.runtimeOutcome={status:state.continuousOutcome.status,tick:state.finalRuntime.tick,overload:state.finalRuntime.hostScheduleOverload??null};
    if(state.runtimeOutcome.overload){assert.equal(state.runtimeOutcome.status,'paused');assert(state.runtimeOutcome.overload.initialDebtNs>100000000);}else{assert.equal(state.runtimeOutcome.status,'running');assert(state.runtimeOutcome.tick>=64);}
    state.runningProcesses=snapshot();assert(state.runningProcesses.nativeIdentities.some(r=>r.args.includes('--host-schedule')));
    const picturePath=readinessPath;state.pause={tick:state.finalRuntime.tick};saveState();
    await command('runtime.stop');await wait('!document.querySelector("[data-game-ui]")&&window.__n08Audio().contexts.length===0');
    state.audioClosed=await evaluate('window.__n08Audio()');assert.equal(state.audioClosed.liveCursors,0);assert.equal(state.audioClosed.starts,state.audioClosed.stops);
    state.ledger=read(join(out,'ledger.json'));artifacts.push(join(out,'ledger.json'));assert.equal(state.ledger.finalCount,1);
    const ledger=state.ledger.report;assert.equal(ledger.status,'COMPLETE');assert.equal(ledger.completionClock.status,'COMPLETE');assert.equal(ledger.omitted,0);assert.equal(ledger.completionClock.omitted,0);
    assert.equal(ledger.commits.length,ledger.afterTick);assert.equal(ledger.completionClock.commits.length,ledger.afterTick);let previous=0n;
    for(const[i,row]of ledger.completionClock.commits.entries()){assert.equal(row.tick,i+1);assert.equal(ledger.commits[i].tick,row.tick);assert.match(row.completedAtNs,/^(0|[1-9]\\d*)$/u);const time=BigInt(row.completedAtNs);assert(time>=previous);previous=time;}
    for(const name of ['schedule-timeline.json','native-compound-cost.jsonl','native-compound-cost-receipt.json']){const path=join(out,name);assert(existsSync(path));artifacts.push(path);}
    state.measurement={status:'CONTROLLED_LOAD_OBSERVED',qualification:'NOT_RUN',mode:state.mode,control:state.control,runtimeOutcome:state.runtimeOutcome,commits:ledger.afterTick,scope:'Intentional viewport suppression cannot satisfy any frame/presentation/performance acceptance. Actual overload is preserved independently of successful diagnostic collection.'};state.negativeControls=[];
`);
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,priorPath,contract,resolve('scripts/engine-product/prepare-presentation-load-control.mjs')].map(p=>JSON.stringify(p)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/presentation-load-capture-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),mode,edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
