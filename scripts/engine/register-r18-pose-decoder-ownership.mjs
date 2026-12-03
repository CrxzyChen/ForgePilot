import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {hashFile,readJson} from './evidence.ts';

const baselinePath='artifacts/engine-functional/R18/pose-decoder-ownership-before/run-BQksWg/result.json';
const passPath='artifacts/engine-functional/R18/pose-decoder-ownership/run-XivbNX/result.json';
const regressionPath='artifacts/engine-functional/R15/private-parsed-pose-ownership/run-NtIh2Y/result.json';
const phasePath='artifacts/engine-functional/r18-current-studio-phases/prepared-Jgz5gK/review.json';
const rendererPath='artifacts/engine-functional/r18-current-studio-phases/prepared-Jgz5gK/renderer-review.json';
const observationPath='artifacts/engine-functional/r18-current-studio-phases/preflight-Ka7BKP/observations.json';
const baseline=readJson(baselinePath),pass=readJson(passPath),regression=readJson(regressionPath),phase=readJson(phasePath),renderer=readJson(rendererPath),observations=readJson(observationPath);
const bindings={};
const bind=p=>{bindings[resolve(p)]=hashFile(p);return{path:resolve(p),sha256:hashFile(p)};};
assert.equal(baseline.status,'FAIL');assert.equal(baseline.cases.length,1);assert.match(baseline.cases[0].error,/224256 !== 0/u);
for(const[p,h]of Object.entries(baseline.hashes))assert.equal(hashFile(join(dirname(baselinePath),baseline.sourceSnapshots[p])),h);
for(const[p,h]of Object.entries(baseline.artifactHashes))assert.equal(hashFile(p),h);
for(const [report,count]of [[pass,3],[regression,5]]){
 assert.equal(report.status,'PASS');assert.equal(report.cases.length,count);
 for(const key of ['failures','skips','changedInputs'])assert.deepEqual(report[key],[]);
 assert(report.cases.every(c=>c.status==='PASS'));
 for(const[p,h]of Object.entries({...report.hashes,...report.artifactHashes})){assert.equal(hashFile(p),h,p);bind(p);}
}
assert.equal(pass.cases[0].details.captures,6);assert.equal(pass.cases[0].details.additionalAdmissionCopyBytes,0);
assert.equal(pass.cases[1].details.negativeControls,26);assert.equal(pass.cases[2].details.decodedPackets,17);assert.equal(pass.cases[2].details.copiedBytes,0);
assert.equal(pass.cases[2].details.retired.childProcesses,0);
assert.equal(phase.status,'VERIFIED_DIAGNOSTIC_ONLY');assert.equal(phase.qualification,'NOT_RUN');
assert.equal(renderer.status,'VERIFIED_DIAGNOSTIC_ONLY');assert.equal(renderer.qualification,'NOT_RUN');
const row=observations.rows[0];assert.equal(observations.rows.length,1);assert.equal(row.preset,'mixed');assert.equal(row.status,'PASS');
assert.equal(row.events.length,5);assert(row.events.every(e=>e.status==='PASS'));assert(row.sourcePreserved);
assert.equal(row.applicationExit.code,0);assert.deepEqual(row.allObservedRetirement.alive,[]);
for(const p of [phasePath,rendererPath,observationPath,baselinePath,passPath,regressionPath,process.argv[1],row.startImage.path,row.endImage.path])bind(p);
for(const[p,h]of Object.entries(phase.bindings)){assert.equal(hashFile(p),h,p);bind(p);}
const protectedFiles={'lib/roadmap.ts':'328db984ecd387281d00a7bc67c1ac61ab249c22df2dbbc2f111f1be552aad9e','docs/design/ENGINE-FUNCTIONAL-PLAN.json':'e0c5b07fae2c5dbe08a896b5996303077847919bf235e5fc299e107152cac8bd','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json':'17235509eff96614c912684c8725bfc89ac75b45ba06132bd52a8b8ae0fe4669','docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json':'36808b6572cf7e908f9880e329fa0ce9cbd4cff53028d4b78e333b5c4f662b65'};
for(const[p,h]of Object.entries(protectedFiles))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r18-pose-decoder-ownership');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'review-'));
const sources=['studio/runtime-host/adapters/native-animation-pose-transport.ts','studio/resource-validation/native-controller-render.ts'];
const sourceEpochs=sources.map((p,i)=>{
 const before=join(dirname(baselinePath),baseline.sourceSnapshots[p]),after=join(out,`source-${i}.ts`);copyFileSync(p,after);
 return{path:p,before:bind(before),after:bind(after),beforeSha256:baseline.hashes[p],afterSha256:hashFile(p),scope:i===0?'Use existing complete transferred admission for a fresh decoder-private exact-range buffer.':'Comment only: document the existing installed-decoder consumer.'};
});
const record={identity:'r18-pose-decoder-ownership-review/1',status:'PASS_PRIVATE_DECODER_WORK_AND_SEMANTICS',qualification:'NOT_RUN',formalAdmission:false,
 supersededRegistration:{path:'artifacts/engine-functional/r18-pose-decoder-ownership/review-agHFGy/registration.json',reason:'Initial registration script lint found an unused renderer review value. Final registration explicitly validates that review; product and test evidence unchanged.',executedScript:bind('artifacts/engine-functional/r18-pose-decoder-ownership/review-agHFGy/executed-register.mjs')},
 baseline:bind(baselinePath),current:bind(passPath),regression:bind(regressionPath),sourceEpochs,
 summary:{newCasesPassed:3,unchangedRegressionCasesPassed:5,fullCaptures:6,negativeControls:26,installedReleasePackets:17,authoritativeTicks:16,additionalAdmissionCopyBytesBefore:224256,additionalAdmissionCopyBytesAfter:0,newCaches:0,formalProgress:'33/48',r17ScopedCriteria:21,r18ScopedCriteria:16},
 checks:[{command:'node_modules/.bin/oxlint scripts/engine/check-r18-pose-decoder-ownership.mjs studio/runtime-host/adapters/native-animation-pose-transport.ts studio/resource-validation/native-controller-render.ts',exitCode:0,terminalChunk:'0d490a'},{command:'node_modules/.bin/tsc --noEmit --incremental false',exitCode:0,terminalChunk:'7957ce'}],
 phaseDiagnostic:{main:bind(phasePath),renderer:bind(rendererPath),observations:bind(observationPath),runningSingleTicks:phase.runningSingleTickRecords,phases:phase.phases,canvas:row.canvas,client:row.geometry.contentBounds,recoveries:row.events.map(e=>({kind:e.kind,status:e.status})),retiredOwners:row.allObservedRetirement.checked,
  sourceScope:'Current main/worker/renderer at capture after receiver-copy fix; this capture PRECEDES the decoder-copy fix recorded here. Other helpers/preload/workers retain their recorded build scopes. No after-fix FPS comparison.',visualInspection:'Start shows the populated mixed neutral scene running; end shows the scene paused after recovery. Actual canvas623x260, shell1280x720 at96DPI; not720p game qualification.'},
 limits:['Exactly one redundant private admission copy removed; exact-range slice and full validation remain. No new cache or capacity.','No claim of end-to-end speedup,60Hz,memory trend,GPU,physical input,full current Studio build or full original-case qualification.','Earlier phase/cost/long-run sources remain historical; no unchanged workloads rerun.','Baseline checker cleanup fallback and fixture/source evidence bindings improved after its frozen failure; original failure and input snapshots are preserved.'],bindings};
const recordPath=join(out,'record.json');writeFileSync(recordPath,JSON.stringify(record,null,2)+'\n');
const ref={status:record.status,...bind(recordPath),summary:record.summary,qualification:'NOT_RUN',formalAdmission:false};
const files=['docs/testing/ENGINE-DELIVERY-QUEUE-v1.json','docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json','docs/testing/R16-ACCEPTANCE-V2-STATUS.json'];
const metadata=[];
for(const p of files){
 const value=readJson(p),before=hashFile(p);value.currentPoseDecoderOwnership=ref;
 if(p.includes('ENGINE-DELIVERY-QUEUE')){
  value.deliveryFocus.r18ExecutedOriginalCriteria=16;
  value.deliveryFocus.newProductImplementationThisReview=true;
  value.deliveryFocus.currentPoseDecoderOwnership=ref;
  value.queue.find(q=>q.id==='studio-frame-commit-association').firstAction='Current phase capture and decoder copy fix are complete. Reuse1352running-single-Tick phases and renderer CPU profile; do not repeat unchanged30second/18window/60minute captures. Next performance implementation must target measured renderer draw work/UI delivery contention or native-wait work, preserve ordered UI acknowledgements and all authoritative Ticks, and establish a focused failure/work baseline. Do not treat another isolated copy reduction as60Hz. Independent bounded-memory calibration remains priority0; deferred GPU/audio and unavailable192DPI stay separate.';
 }
 if(p.includes('R18-INDEPENDENT'))for(const id of ['P91-01-C3','P91-02-C1','P92-01-C4']){
  const c=value.originalCases.find(c=>c.id===id);assert(c.currentExecution);c.currentExecution.supplementalPoseDecoderOwnership=ref;
 }
 writeFileSync(p,JSON.stringify(value,null,2)+'\n');metadata.push({path:p,beforeSha256:before,afterSha256:hashFile(p)});
}
const round='docs/rounds/ROUND-18-ENGINE-QUALIFICATION.md',text=readFileSync(round,'utf8'),heading=text.indexOf('\n');
const note=`\n\n2026-10-17 交付瓶颈修复：原生姿态解码器现接管新建私有数值缓冲区，每个32角色包少复制224,256字节，完整校验及公共复制语义保留。6份完整捕获、26个损坏输入、实际Release运行时17包/16Tick和5个原客户端回归案例通过；类型与定向lint通过。修复前失败保留。先前30秒分段采样的5项恢复均通过，但该采样早于本次解码修复，不能作为修复后帧率；仍未完成60Hz、GPU/输入、内存趋势资格。R18范围16/24、正式33/48不变。见[本次修复与范围](../../${recordPath.replaceAll('\\','/').slice(resolve('.').replaceAll('\\','/').length+1)})。`;
const before=hashFile(round),marker='2026-10-17 交付瓶颈修复：原生姿态解码器';
const previousLine=text.split(/\r?\n/u).find(line=>line.startsWith(marker));
writeFileSync(round,previousLine?text.replace(previousLine,note.trim()):text.slice(0,heading)+note+'\n'+text.slice(heading+1));metadata.push({path:round,beforeSha256:before,afterSha256:hashFile(round)});
for(const[p,h]of Object.entries(protectedFiles))assert.equal(hashFile(p),h,p);
const plan=readJson('docs/design/ENGINE-FUNCTIONAL-PLAN.json');assert.equal(plan.rounds.flatMap(r=>r.tasks).filter(t=>t.status==='PASSED').length,33);
assert.equal(readJson(files[1]).currentOriginalCriteriaSummary.executedOriginalCriteria,16);
writeFileSync(join(out,'registration.json'),JSON.stringify({identity:'r18-pose-decoder-ownership-registration/1',status:'PASS',review:ref,metadata,protectedFiles,formalProgress:'33/48',qualification:'NOT_RUN'},null,2)+'\n');
console.log(JSON.stringify({review:recordPath,registration:join(out,'registration.json'),bindings:Object.keys(bindings).length,formalProgress:'33/48',r18ScopedCriteria:16}));
