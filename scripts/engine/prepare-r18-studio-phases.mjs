import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'vite';
import {mikktspaceBundlePlugin} from '../mikktspace-bundle-plugin.mjs';
import {hashFile,readJson} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';

const profilePath=resolve('docs/testing/R18-STUDIO-PHASE-DIAGNOSTIC-v1.json'),profile=readJson(profilePath);
const workerDetail=process.argv.includes('--worker-detail');
const mixedReuse=process.argv.includes('--mixed-reuse');
const uiDetail=process.argv.includes('--ui-detail');
assert.equal(hashFile(profile.baseline),profile.baselineSha256);
const originalProfile=readJson(mixedReuse?'artifacts/engine-functional/r18-studio-phases/release-runtime-jcleiuem/profile.json':'docs/testing/R18-WORKBENCH-LONG-RUN-v1.json');
const preparedPath=originalProfile.preparedDelivery.path,prepared=readJson(preparedPath);
assert.equal(hashFile(preparedPath),originalProfile.preparedDelivery.sha256);
const originalBindings={...prepared.sources,...prepared.copied,...prepared.hashes};
const reviewedChanges=[];
if(mixedReuse){
 const candidate=resolve('studio/presentation/native-render-projection.ts');
 const baselinePath=resolve('artifacts/engine-functional/r18-mixed-mesh-projection/run-n9FGAP/frozen.json'),baseline=readJson(baselinePath);
 const old=readFileSync(baseline.source.snapshot,'utf8').replaceAll('\r\n','\n'),current=readFileSync(candidate,'utf8').replaceAll('\r\n','\n');
 const before='        if (this.#renderSelection && this.#definition.space === "3d" &&';
 const after='        // A mixed scene may contain an independently admitted 3D-only mesh.\n        // Dual-space parts and changed render sources still require full conversion.\n        if (this.#renderSelection &&\n            (this.#definition.space === "3d" || this.#definition.space === "mixed") &&';
 assert.equal(old.split(before).length,2);assert.equal(current,old.replace(before,after));
 for(const[p,h]of Object.entries(originalBindings))if(resolve(p)===candidate){assert.equal(h,baseline.source.sha256);reviewedChanges.push({path:p,oldSha256:h,currentSha256:hashFile(p),baseline:baselinePath});originalBindings[p]=hashFile(p);}
 assert(reviewedChanges.length>0);originalBindings[baselinePath]=hashFile(baselinePath);originalBindings[baseline.source.snapshot]=hashFile(baseline.source.snapshot);
}
for(const[p,h]of Object.entries(originalBindings))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r18-studio-phases');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'prepared-')),target=join(prepared.applicationRoot,'dist/electron','r18-phases-'+out.split(/[\\/]/u).at(-1));
const source=resolve('studio/workspace/runtime-control-service.ts');
let code=readFileSync(source,'utf8').replaceAll('\r\n','\n');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('    const started = performance.now();\n    const frames = Array.from(',
  '    const started = performance.now();\n    const phaseStartedStatus = this.#status;\n    let phaseNative = started, phaseUiStart = started, phaseUiEnd = started, phaseEnd = started, phaseComplete = false;\n    const frames = Array.from(');
replace('      const result = await pending;\n      const automatic =',
  '      const result = await pending;\n      phaseNative = performance.now();\n      const automatic =');
replace('      await this.#publishUiState(session, generation);\n      this.#duration =',
  '      phaseUiStart = performance.now();\n      await this.#publishUiState(session, generation);\n      phaseUiEnd = performance.now();\n      this.#duration =');
replace('      this.#emit();\n    } catch (error) {\n      for (const ids of sequences)',
  '      this.#emit();\n      phaseEnd = performance.now(); phaseComplete = true;\n    } catch (error) {\n      for (const ids of sequences)');
replace('      if (this.#busy === pending) this.#busy = undefined;',
  '      if (this.#busy === pending) this.#busy = undefined;\n      (globalThis as any).__r18TickPhases?.({started, native:phaseNative, uiStart:phaseUiStart, uiEnd:phaseUiEnd, end:phaseEnd, complete:phaseComplete, first, count, committed:session.tick, generation, status:phaseStartedStatus});');
const transformed=join(out,'runtime-control-service.instrumented.ts');writeFileSync(transformed,code);
writeFileSync(join(out,'edits.json'),JSON.stringify({source,sourceSha256:hashFile(source),privateLineEndingNormalization:'CRLF_TO_LF',edits},null,2)+'\n');
const overrides=new Map([[source,code]]);
if(uiDetail){
 const uiSource=resolve('studio/runtime-host/native-ui-host-v2.ts'),uiEdits=[];
 let ui=readFileSync(uiSource,'utf8').replaceAll('\r\n','\n');
 function uiReplace(before,after){assert.equal(ui.split(before).length,2,before);ui=ui.replace(before,after);uiEdits.push({before,after});}
 uiReplace('    const owned = copyNativeUiCommandV2(command);','    const phaseStart=performance.now();\n    let phaseAdmitted=phaseStart,phasePreflight=phaseStart,phaseReply=phaseStart,phaseComplete=false;\n    const owned = copyNativeUiCommandV2(command);');
 uiReplace('      .then(async () => {\n        this.#live();','      .then(async () => {\n        phaseAdmitted=performance.now();\n        this.#live();');
 uiReplace('        let value: unknown;','        phasePreflight=performance.now();\n        let value: unknown;');
 uiReplace('            : this.#client.request(command));','            : this.#client.request(command));\n          phaseReply=performance.now();');
 uiReplace('          this.#revision = row.revision as number;','          this.#revision = row.revision as number;\n          phaseComplete=true;');
 uiReplace('        this.#pendingBytes -= bytes;','        this.#pendingBytes -= bytes;\n        (globalThis as any).__r18UiPhases?.({kind:"request",op:owned.op,token:this.#token,sequence:this.#sequence,start:phaseStart,admitted:phaseAdmitted,preflight:phasePreflight,reply:phaseReply,end:performance.now(),complete:phaseComplete});');
 uiReplace('    const delta = reset','    const phaseStart=performance.now();\n    const delta = reset');
 uiReplace('    await this.#deliver(transaction.publication);','    const phaseDelivery=performance.now();\n    await this.#deliver(transaction.publication);\n    const phaseAcknowledged=performance.now();');
 uiReplace('    return transaction.publication;','    (globalThis as any).__r18UiPhases?.({kind:"publication",op:command?.op??"initial",token:this.#token,sequence:next,start:phaseStart,delivery:phaseDelivery,acknowledged:phaseAcknowledged,end:performance.now(),updates:transaction.updates.size,reset});\n    return transaction.publication;');
 overrides.set(uiSource,ui);
 writeFileSync(join(out,'ui-edits.json'),JSON.stringify({source:uiSource,sourceSha256:hashFile(uiSource),originalCases:['P91-02-C1','P91-02-C3'],missingAssertion:'Separate native UI request, publication validation and consumer delivery acknowledgement within the measured UI wait.',method:'Private main bundle only; bounded 4096 records per kind, no per-command I/O or new IPC; ordinary renderer ACK, ordered deltas and failure/retirement remain unchanged. Native request includes transport/scheduling; delivery includes renderer/IPC, not GPU presentation.',edits:uiEdits},null,2)+'\n');
}
if(workerDetail){
 const basis=resolve('artifacts/engine-functional/r18-studio-phases/prepared-sbc7VE/review.json');
 assert.equal(hashFile(basis),'1f889f95d7b2c331feb5e3a7acaa7dec944de0084bb21a70ef27b2c62d3e3603');
 const workerTarget=join(prepared.applicationRoot,'dist/electron','r18-worker-phases-'+out.split(/[\\/]/u).at(-1));
 const workerSource=resolve('studio/workspace/runtime-session-worker.ts'),projectSource=resolve('studio/runtime-host/native-project-session.ts'),serviceSource=resolve('studio/workspace/session-host-service.ts'),hostSource=resolve('studio/runtime-host/native-session-host.ts');
 const detailEdits=[];
 function transform(path,before,after){let text=overrides.get(path)??readFileSync(path,'utf8').replaceAll('\r\n','\n');assert.equal(text.split(before).length,2,before);overrides.set(path,text.replace(before,after));detailEdits.push({path,before,after});}
 transform(projectSource,'    const result = await this.#client.request<NativeAdvance>(', '    const phaseStart = performance.now();\n    const result = await this.#client.request<NativeAdvance>(');
 transform(projectSource,'      captureReplyFrame,\n    );\n    if (','      captureReplyFrame,\n    );\n    const phaseReply = performance.now();\n    if (');
 transform(projectSource,'    try {\n      const changes = transfer','    const phaseValidation = performance.now();\n    let phaseProjection = phaseValidation;\n    try {\n      const changes = transfer');
 transform(projectSource,'      if (result.failure === null && this.#render)\n        await this.#refreshControllerPoses','      phaseProjection = performance.now();\n      if (result.failure === null && this.#render)\n        await this.#refreshControllerPoses');
 transform(projectSource,'    this.#failed = result.failure !== null;\n    return result;',
  '    this.#failed = result.failure !== null;\n    (globalThis as any).__r18WorkerPhases?.({start:phaseStart,reply:phaseReply,validation:phaseValidation,projection:phaseProjection,end:performance.now(),first:current.tick,count:inputs.length,committed:result.next_tick,session:current.session});\n    return result;');
 transform(workerSource,"if (!parentPort) throw Error('Native session worker requires an owner.');",`const phaseRows:any[]=[];let phaseOverflow=0;\n(globalThis as any).__r18WorkerPhases=(row:any)=>{if(phaseRows.length<4096)phaseRows.push(row);else phaseOverflow++;};\nif (!parentPort) throw Error('Native session worker requires an owner.');`);
 transform(workerSource,'  const render=message.presentation?.render;', '  if(phaseRows.length||phaseOverflow){message.__r18WorkerPhases={records:phaseRows.splice(0),overflow:phaseOverflow};phaseOverflow=0;}\n  const render=message.presentation?.render;');
 transform(hostSource,'    switch (message.kind) {', '    if((message as any).__r18WorkerPhases){(globalThis as any).__r18CollectWorkerPhases?.((message as any).__r18WorkerPhases);delete (message as any).__r18WorkerPhases;}\n    switch (message.kind) {');
 transform(serviceSource,"new URL('../native-session-worker/worker.js', import.meta.url)",`new URL(${JSON.stringify(pathToFileURL(join(workerTarget,'worker.js')).href)})`);
 writeFileSync(join(out,'worker-edits.json'),JSON.stringify({basis:{path:basis,sha256:hashFile(basis)},newMissingAssertion:'Separate ordinary native request/parse, validation, projection and pose refresh within the dominant worker wait.',method:'Same fixed 30-second mixed window and five recovery events; no changed product source or native binary. Bounded timing rows accompany an existing worker reply, are removed before normal decoding and flush only on main quit. No extra request, IPC message or I/O per Tick.',preservedCaptureFailure:'prepared-fvQEv9 used dispose flush but retire-compiler terminates the worker without dispose; missing worker records are not a cost result.',edits:detailEdits},null,2)+'\n');
 const workerPlugin={name:'r18-worker-detail',enforce:'pre',transform(text,id){const replacement=overrides.get(resolve(id));if(replacement!==undefined)return{code:replacement,map:null};}};
 await build({configFile:false,plugins:[workerPlugin,mikktspaceBundlePlugin()],build:{outDir:workerTarget,emptyOutDir:false,target:'node22',sourcemap:true,lib:{entry:workerSource,formats:['es'],fileName:()=>'worker.js'},rolldownOptions:{external:id=>id==='electron'||id==='typescript'||id.startsWith('node:')}}});
 originalBindings[basis]=hashFile(basis);
 for(const p of walk(workerTarget))originalBindings[p]=hashFile(p);
}
const bundleEntry=join(out,'entry.ts');
writeFileSync(bundleEntry,`import ${JSON.stringify(source.replaceAll('\\','/').replace('workspace/runtime-control-service.ts','electron/main.ts'))};\n`);
await build({configFile:false,plugins:[{name:'r18-private-tick-phases',enforce:'pre',transform(text,id){const replacement=overrides.get(resolve(id));if(replacement!==undefined)return{code:replacement,map:null};}},mikktspaceBundlePlugin()],build:{outDir:target,emptyOutDir:false,target:'node22',sourcemap:true,lib:{entry:bundleEntry,formats:['es'],fileName:()=>'main.js'},rolldownOptions:{external:id=>id==='electron'||id==='typescript'||id.startsWith('node:')}}});
assert.equal(walk(target).filter(p=>p.endsWith('.js')&&readFileSync(p,'utf8').includes('__r18TickPhases')).length,1,'PROBE_NOT_BUNDLED_EXACTLY_ONCE');
const wrapper=join(out,'main.mjs'),phaseOutput=join(out,'phases.json');
let wrapperCode=readFileSync('scripts/engine/r18-long-run-workbench-main.mjs','utf8');
const importMarker="await import(pathToFileURL(resolve(process.env.AIGAME_STUDIO_ROOT,'dist/electron/main/main.js')).href);";
assert(wrapperCode.includes(importMarker));
wrapperCode=wrapperCode.replace(importMarker,`
const records=[],workerRecords=[],uiRequests=[],uiPublications=[];let overflow=0,workerOverflow=0,uiOverflow=0;
globalThis.__r18UiPhases=row=>{const target=row.kind==='request'?uiRequests:uiPublications;if(target.length<4096)target.push(row);else uiOverflow++;};
globalThis.__r18TickPhases=row=>{if(records.length<${profile.maximumRetainedAdvances})records.push(row);else overflow++;};
globalThis.__r18CollectWorkerPhases=value=>{workerOverflow+=value.overflow;for(const row of value.records){if(workerRecords.length<${profile.maximumRetainedAdvances})workerRecords.push(row);else workerOverflow++;}};
app.on('will-quit',()=>writeFileSync(${JSON.stringify(phaseOutput)},JSON.stringify({identity:'r18-studio-phases/1',records,overflow,workerRecords,workerOverflow,uiRequests,uiPublications,uiOverflow,qualification:'NOT_RUN'})));
await import(${JSON.stringify(pathToFileURL(join(target,'main.js')).href)});
`);
writeFileSync(wrapper,wrapperCode);
const actorPath=resolve('scripts/engine/check-r18-workbench-long-run.mjs');
let actor=readFileSync(actorPath,'utf8');
function actorReplace(before,after){assert.equal(actor.split(before).length,2,before);actor=actor.replace(before,after);}
actorReplace("from './evidence.ts'",`from ${JSON.stringify(pathToFileURL(resolve('scripts/engine/evidence.ts')).href)}`);
actorReplace("'r18-workbench-long-run/1'","'r18-studio-phase-diagnostic/1'");
actorReplace("resolve('scripts/engine/r18-long-run-workbench-main.mjs')",JSON.stringify(wrapper));
actorReplace("'artifacts/engine-functional/r18-workbench-long-run'","'artifacts/engine-functional/r18-studio-phases'");
actorReplace("'P91-01-long-run-action-preflight'","'P91-02-studio-phase-diagnostic'");
actorReplace("'ACTUAL_WORKBENCH_LONG_RUN_INVALIDATION_AND_RETIREMENT_NOT_NUMERICAL_QUALIFICATION'","'BOUNDED_PRIVATE_PHASE_OBSERVATION_NOT_NUMERICAL_QUALIFICATION'");
actorReplace("if(preflight){for(const action of profile.events)",`if(preflight){await delay(${profile.continuousSeconds*1000});for(const action of profile.events)`);
actorReplace("assert(existsSync(geometry));row.geometry=readJson(geometry);assert.equal(row.geometry.status,'ACTUAL_WINDOW');",
  "assert(existsSync(geometry));const geometryDeadline=performance.now()+5000;do{row.geometry=readJson(geometry);if(row.geometry.status!=='NOT_OBSERVED')break;await delay(100);}while(performance.now()<geometryDeadline);assert.equal(row.geometry.status,'ACTUAL_WINDOW');");
const actorOutput=join(out,'actor.mjs');writeFileSync(actorOutput,actor);
const diagnosticProfile=join(out,'profile.json');
let executionPrepared=originalProfile.preparedDelivery;
if(mixedReuse){
 const delivery=structuredClone(prepared);
 for(const group of ['sources','copied'])for(const change of reviewedChanges)if(Object.hasOwn(delivery[group],change.path))delivery[group][change.path]=change.currentSha256;
 delivery.scope='Current source applicability reviewed for the explicitly rebuilt main/native-session-worker preview path only. Other original bundles remain historical; no whole Studio rebuild or qualification.';
 delivery.reviewedChanges=reviewedChanges;
 const path=join(out,'delivery.json');writeFileSync(path,JSON.stringify(delivery,null,2)+'\n');executionPrepared={path,sha256:hashFile(path)};
}
writeFileSync(diagnosticProfile,JSON.stringify({...originalProfile,preparedDelivery:executionPrepared,identity:profile.identity,phaseDiagnostic:{path:profilePath,sha256:hashFile(profilePath)}},null,2)+'\n');
for(const[p,h]of Object.entries(originalBindings))assert.equal(hashFile(p),h,p);
const bindings={...originalBindings,...Object.fromEntries([process.argv[1],profilePath,source,actorPath,'scripts/engine/r18-long-run-workbench-main.mjs',...walk(out),...walk(target)].map(p=>[resolve(p),hashFile(p)]))};
const receipt=join(out,'prepared.json');
writeFileSync(receipt,JSON.stringify({identity:profile.identity,status:'PREPARED_NOT_EXECUTED',actor:actorOutput,profile:diagnosticProfile,phaseOutput,bindings,reviewedChanges,originalAppFilesUnchanged:true,productSourceChanged:mixedReuse,scope:mixedReuse?'Current main and native-session worker rebuilt with the reviewed mixed3Dmesh reuse. Original renderer and other workers retained; only this actual preview path is current evidence. Release runtime/Player pair; other native helpers remain development.':'Private phase-only rebuild.',qualification:'NOT_RUN',formalAdmission:false},null,2)+'\n');
console.log(JSON.stringify({prepared:receipt,actor:actorOutput,profile:diagnosticProfile,phaseOutput}));
