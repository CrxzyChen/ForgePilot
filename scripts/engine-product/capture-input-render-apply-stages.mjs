/** Same original input/pixel/lifecycle assertions; optional stage profiling absent. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-INPUT-OPTIONAL-DIAGNOSTICS-OFF.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
const source=resolve(spec.collectorSource),receipt=resolve(spec.sourceReceipt),gate=JSON.parse(readFileSync(receipt,'utf8'));
assert.equal(hashFile(source),gate.hashes[source]);
const prepared=JSON.parse(readFileSync(resolve(process.argv[2]),'utf8'));
const methods=Object.keys(prepared.artifactHashes).filter(p=>p.endsWith('method.json')).map(p=>({path:p,...JSON.parse(readFileSync(p,'utf8'))}));
const method=methods.find(p=>p.identity==='n08-studio-window-clock-build-method/1');assert(method?.fullOrdinaryBuild);
assert.equal(method.edits.length,34);
// oxlint-disable-next-line typescript/require-array-sort-compare -- Deliberately verifies the existing ASCII filename order from the build contract.
assert.deepEqual([...new Map(method.edits.map(r=>[JSON.stringify(r),r])).values()].map(r=>r.path.replaceAll('\\','/').split('/').at(-1)).sort(),['EngineViewport.tsx','main.ts','main.tsx','native-project-session.ts','native-render-bridge.ts','native-session-host.ts','runtime-control-service.ts','runtime-session-worker.ts','webgl3d-renderer.ts','workbench-runtime-store.ts']);
assert(!JSON.stringify(method).includes('__n08GpuBatchTrace'));
assert(!JSON.stringify(method).includes('--trace-compound-cost'));
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'input-game-picking','ORDINARY_GAME_INPUT_WITHOUT_UNUSED_EDITOR_PICKING_NOT_PHYSICAL_QUALIFICATION'","'input-render-apply-stages','ALL120_MAIN_RENDER_APPLY_PHASES_NOT_QUALIFICATION'");
replace("await evaluate('window.__n08FenceTrace.begin()');",`await evaluate('window.__n08Milestones.begin(document.querySelector(".game-runtime-editor .engine-viewport-webgl"))');state.optionalDiagnostics=await evaluate('({fence:typeof window.__n08FenceTrace,gpu:typeof window.__n08GpuBatchTrace,schedule:typeof window.__n08ScheduleTrace,drawControl:typeof window.__n08DrawControl})');assert.deepEqual(state.optionalDiagnostics,{fence:'undefined',gpu:'undefined',schedule:'undefined',drawControl:'undefined'});assert(state.runningProcesses.nativeIdentities.length>0);for(const native of state.runningProcesses.nativeIdentities)assert(!native.args.includes('--trace-compound-cost'));`);
replace("if(index===19){state.presentationInputTrace=await evaluate('(()=>{window.__n08FenceTrace.end();return window.__n08FenceTrace.report();})()');assert.equal(state.presentationInputTrace.overflow,0);}","if(index===119){state.publicationMilestones=await evaluate('window.__n08Milestones.end()');assert.equal(state.publicationMilestones.version,'n08-input-publication-milestones/1');assert.equal(state.publicationMilestones.overflow,0);assert.equal(state.publicationMilestones.invalid,0);assert(state.publicationMilestones.retired);}");
replace("    for(const name of ['schedule-timeline.json','native-compound-cost.jsonl','native-compound-cost-receipt.json']){const path=join(out,name);assert(existsSync(path));artifacts.push(path);}","    state.optionalStageReports='NOT_ENABLED';");
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,receipt,contract].map(p=>JSON.stringify(p)).join(',')+',');
replace("assert.deepEqual(state.retirement.alive, []); assert(!state.logOverflow); normal = true; state.status = 'PASS'; saveState();", "assert.deepEqual(state.retirement.alive, []); assert(!state.logOverflow);const hostStagesPath=join(out,'input-host-stages.json');assert(existsSync(hostStagesPath));state.hostInputStages=read(hostStagesPath);assert.equal(state.hostInputStages.identity,'n08-input-host-stages/1');assert.equal(state.hostInputStages.overflow,0);assert.equal(state.hostInputStages.rows.length,720);assert.equal(state.hostInputStages.pid,read(join(out,'startup.json')).pid);assert.equal(state.hostInputStages.threadId,0);artifacts.push(hostStagesPath);const rpcPath=join(out,'input-worker-stages.json');const rpc=read(rpcPath);assert.equal(rpc.identity,'n08-input-worker-stages/1');assert.equal(rpc.rows.length,120);assert.equal(rpc.overflow,0);assert.equal(rpc.pid,state.hostInputStages.pid);assert.equal(rpc.threadId,0);state.workerInputStages=rpc;artifacts.push(rpcPath);normal = true; state.status = 'PASS'; saveState();");
const workerContract=resolve('docs/development/contracts/N08-INPUT-WORKER-MILESTONES.json');for(const[p,h]of Object.entries(JSON.parse(readFileSync(workerContract,'utf8')).sourceHashes))assert.equal(hashFile(p),h,p);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-render-apply-stages-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),receipt,receiptSha256:hashFile(receipt),contract,contractSha256:hashFile(contract),edits,buildMethod:method.path,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
