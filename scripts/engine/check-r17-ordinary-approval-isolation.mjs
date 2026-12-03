import assert from 'node:assert/strict';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {mock} from 'node:test';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {StudioChangeSetService} from '../../studio/workspace/changesets/index.ts';
import {startChangeSetApprovalWorker} from '../../studio/workspace/changesets/preview-executor.ts';
import {r17Operations,r17SourceFiles} from './r17-authoring-fixture-v5.ts';
import {verifyStoredAuthoringReceipt} from './r17-authoring-stored-receipt.mjs';
import {previewScratchNames} from '../r9/scratch-inventory.mjs';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const contractPath='docs/design/R17-ORDINARY-APPROVAL-ISOLATION-v1.json',fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',fixture=readJson(fixturePath);
const base=resolve('artifacts/engine-functional/r17-ordinary-approval-isolation');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'functional-')),artifacts=[];
process.env.TMP=process.env.TEMP=process.env.TMPDIR=join(out,'temp');mkdirSync(process.env.TMP);
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(out,'compute');
const put=(name,value)=>{const p=join(out,name+'.json');writeFileSync(p,JSON.stringify(value,null,2)+'\n');artifacts.push(p);};
const source=root=>Object.fromEntries(r17SourceFiles(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)]));
const storedPath=(root,id)=>join(root,'.aigame/local/changes',id.replace(':','_')+'.json');
const audit=root=>existsSync(join(root,'.aigame/audit.jsonl'))?readFileSync(join(root,'.aigame/audit.jsonl'),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
const open=(seed,name,legacy=false)=>{
 const root=join(out,seed.preset,name);
 for(const[p,h]of Object.entries(seed.sourceHashes)){assert.equal(hashFile(join(seed.root,p)),h);mkdirSync(dirname(join(root,p)),{recursive:true});copyFileSync(join(seed.root,p),join(root,p));}
 const options={projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe')},registry=new StudioCommandRegistry(options);
 return{root,registry,changes:new StudioChangeSetService({...options,registry,...(legacy?{}:{defaultReviewProtocol:'changeset-review/2'})})};
};
const scratch=()=>previewScratchNames(tmpdir());
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/changesets/preview-worker.ts','studio/workspace/compute-service-host.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,outdir:join(out,'unused'),logLevel:'silent'});
const cases=[];
for(const seed of fixture.presets){
 cases.push({id:`P89-01/${seed.preset}/ordinary-approval-24-source-and-undo`,async run(){
  const s=open(seed,'parity'),reference=open(seed,'reference'),initial=source(s.root),scratchBefore=scratch(),transactions=[];
  let parentPreviews=0,workers=0;const progress=[];
  const create=s.registry.createPreviewRegistry.bind(s.registry),prepare=s.registry.prepareChangeSetApproval.bind(s.registry);
  const first=mock.method(s.registry,'createPreviewRegistry',(...args)=>{parentPreviews++;return create(...args);});
  const second=mock.method(s.registry,'prepareChangeSetApproval',(...args)=>{workers++;return prepare(...args.slice(0,3),{...args[3],onProgress:phase=>progress.push(phase)});});
  const raw={preset:seed.preset,initial,transactions,qualification:'NOT_RUN',formalAdmission:false};
  try{
   for(let cycle=0;cycle<3;cycle++)for(const[slot,operation]of r17Operations(s.root,seed.preset,cycle).entries()){
    const before=source(s.root);assert.deepEqual(before,source(reference.root));
    const proposal=await s.changes.propose({summary:`Ordinary async approval ${cycle}/${slot}`,operations:[operation]});assert.deepEqual(source(s.root),before);
    const revision=s.changes.openReviewSnapshot(proposal.id).revision,workerBefore=workers,previewBefore=parentPreviews,progressBefore=progress.length;
    let yielded=false;const timer=setTimeout(()=>{yielded=true;},0);let approved;
    try{approved=await s.changes.approveAsync(proposal.id,undefined,{expectedReviewRevision:revision});}finally{clearTimeout(timer);}
    assert.equal(yielded,true);assert.equal(parentPreviews-previewBefore,0);assert.equal(workers-workerBefore,1);assert.deepEqual(progress.slice(progressBefore),['building']);
    assert.equal(approved.status,'approved');assert(approved.approval);assert.deepEqual(approved.files,proposal.files);assert.deepEqual(source(s.root),before);
    const applied=s.changes.apply(proposal.id);assert.equal(applied.status,'applied');reference.registry.execute(operation.command,operation.input);
    const after=source(s.root);assert.notDeepEqual(after,before);assert.deepEqual(after,source(reference.root));
    const path=storedPath(s.root,proposal.id),stored=readJson(path),receiptPath=join(s.root,'.aigame/local/transaction-receipts',stored.transactionId+'.json'),receipt=readJson(receiptPath);
    verifyStoredAuthoringReceipt({proposal,before,after},stored,receipt);
    transactions.push({cycle,slot,operation,proposal,before,after,storedProposal:{path,sha256:hashFile(path)},transactionReceipt:{path:receiptPath,sha256:hashFile(receiptPath)},parentPreviewCalls:0,workerCalls:1,eventLoopYielded:true});
   }
   raw.undos=[];
   for(const transaction of transactions.toReversed()){
    assert.equal(s.registry.execute('history.undo',{}).changed,true);assert.equal(reference.registry.execute('history.undo',{}).changed,true);
    assert.deepEqual(source(s.root),transaction.before);assert.deepEqual(source(s.root),source(reference.root));raw.undos.push({cycle:transaction.cycle,slot:transaction.slot,restored:source(s.root)});
   }
   assert.equal(transactions.length,24);assert.equal(workers,24);assert.equal(parentPreviews,0);assert.deepEqual(source(s.root),initial);assert.deepEqual(scratch(),scratchBefore);
   for(const transaction of transactions)for(const action of ['changeset.propose','changeset.approve','changeset.apply'])assert.equal(audit(s.root).filter(e=>e.changeId===transaction.proposal.id&&e.action===action&&e.status==='ok').length,1);
   return{approvals:24,applications:24,undos:24,parentPreviewRegistryCreations:0,actualPreparationWorkers:24,sourceRestored:true,qualification:'NOT_RUN'};
  }catch(error){raw.error=error.stack;throw error;}finally{first.mock.restore();second.mock.restore();s.registry.dispose();reference.registry.dispose();put(seed.preset+'-parity',raw);}
 }});
 for(const mode of ['cancel-building','stale-source','changed-revision','closed-owner','wrong-identity','wrong-selection','wrong-diff'])cases.push({id:`P89-01/${seed.preset}/ordinary-approval-${mode}`,async run(){
  const s=open(seed,mode),operation=r17Operations(s.root,seed.preset,0)[7],before=source(s.root),scratchBefore=scratch(),raw={preset:seed.preset,mode,before,qualification:'NOT_RUN',formalAdmission:false};let next;
  try{
   const proposal=await s.changes.propose({summary:'Ordinary approval lifetime',operations:[operation]}),revision=s.changes.openReviewSnapshot(proposal.id).revision;raw.proposal=proposal;raw.progress=[];
   if(mode==='cancel-building'){
    const controller=new AbortController(),task=startChangeSetApprovalWorker({kind:'changeset-approval',requestId:seed.preset+'-cancel',projectRoot:s.root,kernelCliPath:resolve('target/debug/kernelctl.exe'),inspectorExecutable:resolve('target/debug/ai-game-player.exe'),changeId:proposal.id,expectedProposalHash:proposal.proposalHash},{signal:controller.signal,onProgress:phase=>{raw.progress.push(phase);if(phase==='building')controller.abort();}});
    await assert.rejects(task.result,e=>{raw.rejection={code:e.code,name:e.name,message:e.message};return e.code==='CHANGESET_PREVIEW_CANCELLED';});await task.closed;raw.closedConfirmed=true;assert(raw.progress.includes('building'));raw.afterBoundary=source(s.root);
   }else{
    const original=s.registry.prepareChangeSetApproval.bind(s.registry);
    const forwarding=mock.method(s.registry,'prepareChangeSetApproval',async(...args)=>{
     const candidate=await original(...args.slice(0,3),{...args[3],onProgress:phase=>raw.progress.push(phase)});raw.realWorkerCompleted=true;
     raw.preparationIdentity={changeId:candidate.changeId,proposalHash:candidate.proposalHash,baseFingerprint:candidate.baseFingerprint,selectedOperationIds:candidate.selectedOperationIds};
     if(mode==='stale-source')s.registry.execute(operation.command,{...operation.input,data:{volume:0.625}});
     if(mode==='changed-revision'){const path=storedPath(s.root,proposal.id);writeFileSync(path,readFileSync(path,'utf8')+'\n');}
     if(mode==='closed-owner')s.registry.dispose();
     if(mode==='wrong-identity')candidate.changeId='changeset:wrong-owner';
     if(mode==='wrong-selection')candidate.selectedOperationIds=[];
     if(mode==='wrong-diff')candidate.materialized.diffs[0].afterText+=' ';
     raw.afterBoundary=source(s.root);return candidate;
    });
    try{await assert.rejects(s.changes.approveAsync(proposal.id,undefined,{expectedReviewRevision:revision}),e=>{raw.rejection={code:e.code??null,name:e.name,message:e.message};return mode==='closed-owner'?e.name==='AbortError':e.code===(mode==='stale-source'?'CHANGESET_BASE_CHANGED':mode==='changed-revision'?'CHANGESET_REVIEW_STALE':'CHANGESET_PREVIEW_CHANGED');});}
    finally{forwarding.mock.restore();}
    assert.equal(raw.realWorkerCompleted,true);assert.deepEqual(raw.progress,['building']);
   }
   const pending=readJson(storedPath(s.root,proposal.id));assert.equal(pending.status,'awaitingApproval');assert.equal(pending.approval,null);assert.deepEqual(source(s.root),raw.afterBoundary);
   if(mode==='stale-source')assert.notDeepEqual(raw.afterBoundary,before);else assert.deepEqual(raw.afterBoundary,before);
   assert.equal(audit(s.root).filter(e=>e.changeId===proposal.id&&e.action==='changeset.approve'&&e.status==='ok').length,0);assert.deepEqual(scratch(),scratchBefore);
   next=mode==='closed-owner'?open(seed,mode+'-fresh-owner'):s;const recoveredBefore=source(next.root),fresh=await next.changes.propose({summary:'Fresh approval after rejection',operations:[operation]});
   assert.equal((await next.changes.approveAsync(fresh.id,undefined,{expectedReviewRevision:next.changes.openReviewSnapshot(fresh.id).revision})).status,'approved');assert.deepEqual(source(next.root),recoveredBefore);next.changes.apply(fresh.id);assert.equal(next.registry.execute('history.undo',{}).changed,true);assert.deepEqual(source(next.root),recoveredBefore);assert.deepEqual(scratch(),scratchBefore);
   raw.freshProposal=fresh.id;raw.finalSource=source(s.root);return{realWorker:true,rejectedWithoutApproval:true,sourcePreservedAtRejection:true,closedScratch:true,freshRecovery:true,qualification:'NOT_RUN'};
  }catch(error){raw.error=error.stack;throw error;}finally{s.registry.dispose();if(next&&next!==s)next.registry.dispose();put(seed.preset+'-'+mode,raw);}
 }});
 cases.push({id:`P89-01/${seed.preset}/ordinary-approval-status-errors`,async run(){
  const s=open(seed,'status-errors'),operation=r17Operations(s.root,seed.preset,0)[7],rows=[];
  try{
   for(const status of ['approved','rejected','applied']){
    const p=await s.changes.propose({summary:'Approval status compatibility',operations:[operation]});
    if(status==='rejected')s.changes.reject(p.id);else await s.changes.approveAsync(p.id);
    if(status==='applied')s.changes.apply(p.id);
    const before=source(s.root),storedBefore=readFileSync(storedPath(s.root,p.id),'utf8'),auditBefore=audit(s.root);
    assert.throws(()=>s.changes.approve(p.id),{code:'CHANGESET_NOT_AWAITING_APPROVAL'});
    await assert.rejects(s.changes.approveAsync(p.id),{code:'CHANGESET_NOT_AWAITING_APPROVAL'});
    assert.deepEqual(source(s.root),before);assert.equal(readFileSync(storedPath(s.root,p.id),'utf8'),storedBefore);assert.deepEqual(audit(s.root),auditBefore);
    rows.push({status,rejection:'CHANGESET_NOT_AWAITING_APPROVAL',sourceAndRecordPreserved:true});
    if(status==='applied')assert.equal(s.registry.execute('history.undo',{}).changed,true);
   }
   return{statuses:rows,unchangedSynchronousReference:true};
  }finally{s.registry.dispose();put(seed.preset+'-status-errors',rows);}
 }});
 cases.push({id:`P89-01/${seed.preset}/ordinary-approval-partial-selection`,async run(){
  const s=open(seed,'partial',true),reference=open(seed,'partial-reference',true),initial=source(s.root),op=r17Operations(s.root,seed.preset,0)[7],first={...op,input:{...op.input,data:{volume:0.625}}};const raw={preset:seed.preset,initial};
  try{
   const proposal=await s.changes.propose({summary:'Partial ordinary approval',operations:[first,op]}),selected=[proposal.operations[0].id];
   const approved=await s.changes.approveAsync(proposal.id,selected);assert.deepEqual(approved.selectedOperationIds,selected);assert.notDeepEqual(approved.files,proposal.files);assert.deepEqual(source(s.root),initial);
   s.changes.apply(proposal.id);reference.registry.execute(first.command,first.input);assert.deepEqual(source(s.root),source(reference.root));raw.proposal=proposal;raw.approved=approved;raw.after=source(s.root);
   assert.equal(s.registry.execute('history.undo',{}).changed,true);assert.deepEqual(source(s.root),initial);return{selectionPreserved:true,sourceParity:true,undoRestored:true,qualification:'NOT_RUN'};
  }catch(error){raw.error=error.stack;throw error;}finally{s.registry.dispose();reference.registry.dispose();put(seed.preset+'-partial',raw);}
 }});
}
const inputs=[process.argv[1],contractPath,fixturePath,...Object.keys(deps.metafile.inputs),...['kernelctl.exe','game-runtime.exe','ai-game-player.exe','studio-compute-guard.exe'].map(n=>resolve('target/debug',n)),...fixture.presets.flatMap(seed=>Object.keys(seed.sourceHashes).map(p=>join(seed.root,p)))];
await runEngineGate('R17','r17-studio-ai-delivery/1','P89-01-ordinary-approval-isolation',process.argv.includes('--baseline')?'BASELINE':'SCOPED_REAL_WORKER_APPROVAL_PARITY_AND_LIFETIME_NOT_GUI_OR_LATENCY',process.argv.includes('--status-only')?cases.filter(c=>c.id.endsWith('/ordinary-approval-status-errors')):cases,[...new Set(inputs)],()=>artifacts);
