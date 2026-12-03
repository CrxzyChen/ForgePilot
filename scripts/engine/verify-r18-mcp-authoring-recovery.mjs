import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {hashFile,readJson} from './evidence.ts';

const bindings={},sha=v=>createHash('sha256').update(v).digest('hex');
const bind=(path,expected)=>{const p=resolve(path),h=hashFile(p);if(expected!==undefined)assert.equal(h,expected,p);bindings[p]=h;return p;};
const read=path=>readJson(bind(path));
const ref=path=>({path:bind(path),sha256:hashFile(path)});
const oldGatePath='artifacts/engine-functional/R18/P92-01-mcp-authoring-recovery/run-zfZVdA/result.json';
const newGatePath='artifacts/engine-functional/R18/P92-01-mcp-authoring-recovery/run-WqH7Au/result.json';
const oldActor='artifacts/engine-functional/R18/P92-01-mcp-authoring-recovery/run-zfZVdA/actor-before.mjs';
const oldIndex='artifacts/engine-functional/r18-rollback-proposal-audit/index-before.ts';
const before=readFileSync(bind(oldIndex),'utf8'),after=readFileSync(bind('studio/workspace/changesets/index.ts'),'utf8');
const strip=s=>{const start=s.indexOf('  async proposeRollback('),end=s.indexOf('  #propose(',start);assert(start>0&&end>start);return s.slice(0,start)+'<reviewed proposeRollback method>'+s.slice(end);};
assert.equal(strip(before),strip(after),'Only the reviewed inverse-proposal method may differ');
const reviewedDrift=[];
for(const path of [oldGatePath,newGatePath,'artifacts/engine-functional/R18/rollback-proposal-audit-controls/run-z3SkHL/result.json','artifacts/engine-functional/R16/current-authoring-review-v2/run-Jz0QWs/result.json']){
 const report=read(path);assert.equal(report.status,'PASS');assert.deepEqual(report.failures,[]);assert.deepEqual(report.skips,[]);assert.deepEqual(report.changedInputs,[]);
 for(const[p,h]of Object.entries(report.hashes)){
  let snapshot;
  if(path===oldGatePath&&resolve(p)===resolve('studio/workspace/changesets/index.ts'))snapshot=oldIndex;
  if(path===oldGatePath&&resolve(p)===resolve('scripts/engine/check-r18-mcp-authoring-recovery.mjs'))snapshot=oldActor;
  if(snapshot){bind(snapshot,h);bind(p);reviewedDrift.push({path:resolve(p),before:h,current:hashFile(p),snapshot:ref(snapshot)});}else bind(p,h);
 }
 for(const[p,h]of Object.entries(report.artifactHashes))bind(p,h);
}
assert(reviewedDrift.length>=2);
for(const p of ['artifacts/r9-changeset-domain-LAYY4R/result.json','artifacts/r9-changeset-recovery-sBr6sC/result.json']){const r=read(p);assert.equal(r.passed,true);}
const base=resolve('artifacts/engine-functional/r18-mcp-authoring-recovery'),out=mkdtempSync(join(base,'verified-'));
const cells=[],humanOracle=[];let reviews=0,rejections=0,transactions=0;
const profile=read('docs/testing/R18-MCP-AUTHORING-RECOVERY-v3.json'),seeds=read(profile.sourceJourney.path);
for(const preset of ['3d','mixed','2d'])for(const mode of ['review-isolation','addressed-inverse-conflict']){
 const run=mode==='review-isolation'?'run-AI8VmS':'run-3PF91S';
 const path=join(base,run,preset+'-'+mode+'-observations.json'),row=read(path);
 assert.equal(row.status,'PASS');assert.equal(row.closed,true);if(mode==='review-isolation')assert.equal(row.foreignClosed,true);
 assert.equal(row.reviews.length,4);assert.equal(row.rejections.length,mode==='review-isolation'?4:1);assert.equal(row.applied.length,mode==='review-isolation'?2:4);
 assert.deepEqual(row.finalSource,row.expectedFinal??row.before);
 for(const[p,h]of Object.entries(row.finalSource))bind(join(row.root,p),h);
 const auditPath=join(row.root,'.aigame/audit.jsonl'),audit=readFileSync(bind(auditPath),'utf8').trim().split('\n').map(JSON.parse);assert.deepEqual(audit,row.audit);
 for(const rejection of row.rejections){
  const action=rejection.name==='change.propose_rollback'?'changeset.rollback-proposal-validation':'changeset.apply-validation';
  const expectedCount=row.rejections.filter(r=>r.changeId===rejection.changeId&&r.code===rejection.code).length;
  const matching=audit.filter(e=>e.changeId===rejection.changeId&&e.action===action&&e.errorCode===rejection.code&&e.status==='rejected');assert.equal(matching.length,expectedCount);
  for(const e of matching)for(const forbidden of ['message','input','details'])assert(!Object.hasOwn(e,forbidden));
 }
 if(mode==='review-isolation'){assert.equal(row.pending.status,'awaitingApproval');assert.equal(row.pending.approval,null);assert(!audit.some(e=>e.changeId===row.pending.id&&e.status==='ok'&&e.action==='changeset.policy-approve'));}
 const receiptDir=join(row.root,'.aigame/local/transaction-receipts');
 for(const p of row.applied){const receipts=readdirSync(receiptDir).map(f=>join(receiptDir,f)).filter(f=>readJson(f).identity.id===p.transactionId);assert.equal(receipts.length,1);const receipt=read(receipts[0]);assert.equal(receipt.identity.ownerId,p.id);assert.equal(receipt.identity.purpose,'apply');assert.equal(audit.filter(e=>e.changeId===p.id&&e.action==='changeset.apply'&&e.status==='ok').length,1);}
 for(const review of row.reviews){
  const snapshot=read(review.snapshotPath),json=JSON.stringify(snapshot);assert.equal(sha(json),review.manifest.snapshotHash);assert.equal(Buffer.byteLength(json),review.manifest.utf8Bytes);assert.equal(review.receiptGrantedApproval,false);
  for(const f of snapshot.change.files)for(const side of ['before','after']){
   const omitted=snapshot.omittedText.filter(t=>t.path===f.path&&t.side===side);assert(omitted.length<=1);const text=omitted[0]?.text??f[side+'Text'];assert.equal(text===null?null:sha(text),f[side+'Hash']);
  }
 }
 if(mode==='addressed-inverse-conflict'){
  assert.equal(row.rollbackRejectionAudit.length,1);
  const seed=seeds.find(s=>s.id===preset),root=join(out,preset+'-human-oracle');mkdirSync(root);
  for(const[p,h]of Object.entries(seed.completedSource)){const from=bind(join(seed.root,p),h);mkdirSync(dirname(join(root,p)),{recursive:true});copyFileSync(from,join(root,p));}
  const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe')});
  try{registry.execute(profile.operation.command,profile.operation.input);}finally{registry.dispose();}
  const snapshot=read(row.reviews[0].snapshotPath),expected={...seed.completedSource};for(const f of snapshot.change.files)expected[f.path]=f.afterHash;
  for(const[p,h]of Object.entries(expected))bind(join(root,p),h);
  humanOracle.push({preset,root,operation:profile.operation,completeSourceMatchesFirstMcpApply:true,sourceHashes:expected});
 }
 reviews+=row.reviews.length;rejections+=row.rejections.length;transactions+=row.applied.length;
 cells.push({preset,mode,raw:ref(path),reviews:row.reviews.length,rejections:row.rejections.length,transactions:row.applied.length,normalMainClose:true,normalForeignClose:row.foreignClosed??null});
}
const preservedFailures=[
 'artifacts/engine-functional/R18/P92-01-mcp-authoring-recovery/run-EuGTTV/result.json',
 'artifacts/engine-functional/r18-rollback-proposal-audit/failure-baseline.json',
 'artifacts/engine-functional/R16/authoring-apply-audit/run-2w0W75/result.json',
 'artifacts/engine-functional/R17/P88-01-mcp-complete-review-v2/run-ENz9bF/result.json',
].map(ref);
bind(process.argv[1]);
const result={identity:'r18-mcp-authoring-recovery-verification/1',status:'SIX_COMBINED_MCP_RECOVERY_CELLS_AND_THREE_HUMAN_SOURCE_ORACLES_VERIFIED',cells,humanOracle,reviews,rejections,transactions,normalMcpProcessCloses:9,
 currentReports:[ref(newGatePath),ref('artifacts/engine-functional/R18/rollback-proposal-audit-controls/run-z3SkHL/result.json'),ref('artifacts/engine-functional/R16/current-authoring-review-v2/run-Jz0QWs/result.json')],
 reviewedDrift,sourceApplicability:'Product diff is confined to proposeRollback rejection handling: known rollback conflict now records fixed-code metadata for the still-resolvable same proposal. No normal path, review transport, runtime or compilation behavior changed. The old three review-isolation cells exercised normal inverse only, and remain applicable; the three affected conflict cells were rerun with rebuilt current private bundles. Original source-services and current full-review regressions cover successful and failed approval paths.',
 preservedFailures,legacyCheckerReview:'The old R16 actor omits mandatory current review and expects an earlier rejection code; its already-existing current-protocol adapter passes all original five cases. The R17 v2 output-budget case expects a 262144-byte request identity to reach review output, but current transport rejects it at the existing4096-byte request metadata admission before the modified inverse function. Preserve that6/7 failure; do not claim all legacy gates passed.',
 limits:['Source-owned inverse and authoring only; no solver or external-I/O rollback.','Automation invokes trusted admitted MCP tools; no claim of testing external Codex permission UI.','No original case or formal task promoted; Player window, resource-worker interruption, repeated journeys, long-time and numerical/device qualification remain.'],qualification:'NOT_RUN',formalAdmission:false,bindings};
const path=join(out,'record.json');writeFileSync(path,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({record:path,sha256:hashFile(path),bindings:Object.keys(bindings).length,cells:cells.length,reviews,rejections,transactions,humanOracles:humanOracle.length}));
