import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,statSync,utimesSync,unlinkSync} from 'node:fs';
import {join,resolve,relative} from 'node:path';
import ts from 'typescript';
import type {FunctionalPlan} from '../../lib/engine-development.ts';
import {CheckedEvidenceDigests} from './checked-evidence-digests.ts';
import {planningEvidencePaths} from './planning-evidence-prefetch.ts';
import {hashFile,runEngineGate} from './evidence.ts';
import contract from '../../docs/design/ENGINE-PLANNING-BOUNDED-PREFETCH-CONTRACT.json' with {type:'json'};

mkdirSync('artifacts/engine-functional/planning-bounded-prefetch-tests',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/planning-bounded-prefetch-tests/run-'));
const sha=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex');
const inputs=['scripts/engine/check-planning-bounded-prefetch.ts','scripts/engine/checked-evidence-digests.ts','scripts/engine/evidence-digest-worker.ts',
 'scripts/engine/planning-evidence-prefetch.ts','scripts/check-engine-functional-planning.ts',
 'docs/design/ENGINE-PLANNING-BOUNDED-PREFETCH-CONTRACT.json','docs/design/ENGINE-PLANNING-WORKER-PREFETCH-ADDENDUM.json',...contract.snapshots.map(s=>s.path)];
function syntax(path:string){
 const source=ts.createSourceFile(path,readFileSync(path,'utf8'),ts.ScriptTarget.Latest,true);
 const assertions:string[]=[],validations:string[]=[],mutations:string[]=[];
 function visit(node:ts.Node){
  if(ts.isCallExpression(node)&&ts.isPropertyAccessExpression(node.expression)&&node.expression.expression.getText(source)==='assert')assertions.push(node.getText(source));
  if(ts.isFunctionDeclaration(node)&&node.name?.text==='validate')validations.push(node.getText(source));
  if(ts.isForOfStatement(node)&&node.initializer.getText(source)==='const mutation')mutations.push(node.getText(source));
  ts.forEachChild(node,visit);
 }
 visit(source);return{assertions,validations,mutations};
}
await runEngineGate('R11','r11-runtime-foundation/1','planning-bounded-prefetch','EVIDENCE_VALIDATION_NOT_ENGINE_PERFORMANCE',[
 {id:'real-byte-hashes-path-alias-dedup-bounded-buffers-handles-and-full-second-read',async run(){
  const paths:string[]=[],expected:string[]=[];
  for(let i=0;i<12;i++){
   const bytes=Buffer.alloc(i===0?0:1048576*2+31+i,i+1),path=join(out,`bytes-${i}`);
   // Non-uniform boundaries expose buffer/offset mistakes across read iterations.
   if(bytes.length){bytes[0]=255;bytes[1048576-1]=127;bytes[1048576]=37;bytes[bytes.length-1]=201;}
   writeFileSync(path,bytes);paths.push(path);expected.push(sha(bytes));
  }
  const owner=new CheckedEvidenceDigests();
  const pending=owner.prefetch([...paths,...paths.map(p=>relative(process.cwd(),p))]);
  assert.throws(()=>owner.hash(paths[0]!),/already in progress/);
  await assert.rejects(owner.prefetch(paths),/already in progress/);
  await pending;
  paths.forEach((path,i)=>assert.equal(owner.hash(path),expected[i]));
  assert.equal(owner.work.hashReads,12);assert.equal(owner.work.uniqueFiles,12);
  assert.deepEqual(owner.resources,{openFiles:0,peakOpenFiles:4,buffers:0,peakBuffers:4,bufferBytes:1048576});
  const firstBytes=owner.work.bytesRead;
  await owner.prefetch(paths);assert.equal(owner.work.hashReads,12);
  await owner.verifyUnchangedAsync();
  assert.equal(owner.work.hashReads,24);assert.equal(owner.work.bytesRead,firstBytes*2);
  assert.equal(owner.resources.openFiles,0);assert.equal(owner.resources.buffers,0);
  return{work:owner.work,resources:owner.resources,fullSecondRead:true};
 }},
 {id:'missing-and-read-errors-deferred-to-original-request-order-and-resources-closed',async run(){
  const a=join(out,'missing-first'),b=join(out,'missing-second'),directory=join(out,'directory'),valid=join(out,'valid');
  mkdirSync(directory);writeFileSync(valid,'valid');
  const owner=new CheckedEvidenceDigests();
  await owner.prefetch([a,directory,b,valid]);
  assert.equal(owner.hash(valid),sha('valid'));
  assert.throws(()=>owner.hash(b),(error:unknown)=>error instanceof Error&&error.message.includes('missing-second'));
  assert.throws(()=>owner.hash(a),(error:unknown)=>error instanceof Error&&error.message.includes('missing-first'));
  assert.throws(()=>owner.hash(directory),/EISDIR|EPERM|EACCES/);
  writeFileSync(a,'created-after-failed-read');
  assert.throws(()=>owner.hash(a),/ENOENT/);
  const next=new CheckedEvidenceDigests();await next.prefetch([a]);assert.equal(next.hash(a),sha('created-after-failed-read'));
  await owner.verifyUnchangedAsync();
  assert.equal(owner.resources.openFiles,0);assert.equal(owner.resources.buffers,0);
  return{deferredFailures:true,originalRequestOrder:true,resources:owner.resources};
 }},
 {id:'same-size-restored-mtime-mutation-deletion-and-completion-failure-order',async run(){
  const first=join(out,'mutated-first'),second=join(out,'deleted-second');
  writeFileSync(first,'first');writeFileSync(second,'second');
  const before=statSync(first),owner=new CheckedEvidenceDigests();await owner.prefetch([first,second]);
  assert.equal(owner.hash(first),sha('first'));assert.equal(owner.hash(second),sha('second'));
  writeFileSync(first,'other');utimesSync(first,before.atime,before.mtime);unlinkSync(second);
  assert.equal(statSync(first).size,before.size);
  await assert.rejects(owner.verifyUnchangedAsync(),error=>error instanceof Error&&error.message.startsWith('Evidence changed during validation: '+first));
  writeFileSync(first,'first');await assert.rejects(owner.verifyUnchangedAsync(),/ENOENT/);
  const next=new CheckedEvidenceDigests();writeFileSync(first,'other');await next.prefetch([first]);
  assert.equal(next.hash(first),sha('other'));await next.verifyUnchangedAsync();
  assert.equal(owner.resources.openFiles,0);assert.equal(owner.resources.buffers,0);
  return{sameSizeMutationRejected:true,deletedFileRejected:true,completionOrderPreserved:true,independentInvocations:true};
 }},
 {id:'prefetch-receipt-routing-pending-source-exclusion-and-malformed-data-deferral',run(){
  const receipt=join(out,'receipt.json');
  writeFileSync(receipt,JSON.stringify({artifactHashes:{'raw-original':'hash'},hashes:{'current-source':'hash'},sourceSnapshots:{'current-source':'inputs/0'}}));
  const task={id:'test',status:'PASSED',kind:'baseline',evidence:[receipt]};
  const plan={rounds:[{tasks:[task]}]} as unknown as FunctionalPlan;
  assert.deepEqual(planningEvidencePaths(plan,[]),['raw-original',resolve(out,'inputs/0')]);
  assert.deepEqual(planningEvidencePaths(plan,['test']),['raw-original']);
  task.kind='implementation';assert.deepEqual(planningEvidencePaths(plan,[]),['raw-original','current-source']);
  task.status='PLANNED';assert.deepEqual(planningEvidencePaths(plan,[]),[]);task.status='PASSED';
  writeFileSync(receipt,'{malformed');assert.deepEqual(planningEvidencePaths(plan,[]),[]);
  unlinkSync(receipt);assert.deepEqual(planningEvidencePaths(plan,[]),[]);
  return{baselineSnapshotRouting:true,pendingSourceExclusion:true,malformedReceiptDefersToOriginalValidation:true};
 }},
 {id:'frozen-original-planner-assertions-and-validation-byte-identical',run(){
  for(const snapshot of contract.snapshots)assert.equal(hashFile(snapshot.path),snapshot.sha256);
  const before=syntax(contract.snapshots[0]!.path),after=syntax('scripts/check-engine-functional-planning.ts');
  assert.deepEqual(after,before);
  assert.equal(after.mutations.length,1);
  assert.equal(after.assertions.filter(s=>s.startsWith('assert.throws')).length,1);
  const source=readFileSync('scripts/check-engine-functional-planning.ts','utf8');
  assert(source.includes('negativeChecks: 4'));
  return{assertions:after.assertions.length,originalValidateByteIdentical:true,fourOriginalNegativeMutationsRetained:true};
 }}
],inputs);
