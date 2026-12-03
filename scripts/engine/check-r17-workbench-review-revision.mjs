import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync,mkdirSync,mkdtempSync,writeFileSync,readFileSync,statSync,utimesSync,renameSync,rmSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { WorkbenchChangeReview } from '../../studio/electron/workbench-change-review.ts';
import { discoverTaskService } from '../../studio/tasks/index.ts';
import { serveComputeService } from '../../studio/workspace/compute-service.ts';
import { REVIEW_DELIVERY_LIMITS } from '../../studio/server/review-delivery-store.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { readJson,runEngineGate } from './evidence.ts';
const fixturePath=process.argv[2],baseline=process.argv.includes('--baseline');assert(fixturePath);
const fixture=readJson(fixturePath),parent=resolve('artifacts/engine-functional/r17-workbench-review-revision');mkdirSync(parent,{recursive:true});
const out=mkdtempSync(join(parent,'run-')),root=join(out,'project');cpSync(fixture.root,root,{recursive:true});
const kernelCliPath=join(fixture.appRoot,'target/debug/kernelctl.exe'),runtime=join(fixture.appRoot,'target/debug/game-runtime.exe');
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(out,'compute');let compute;
const connection=await discoverTaskService({directory:join(out,'compute'),endpoint:id=>`\\\\.\\pipe\\forgepilot-tasks-${id}`,start:async config=>{compute=await serveComputeService(config,{worldRuntimePath:runtime});}});
const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath}),changes=new StudioChangeSetService({projectRoot:root,kernelCliPath,registry,defaultReviewProtocol:'changeset-review/2'});
const sha=s=>createHash('sha256').update(s).digest('hex');
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/changesets/preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const measurements=[];
const recordPath=id=>join(root,'.aigame/local/changes',id.replace(':','_')+'.json');
const propose=summary=>changes.propose({summary,operations:[{command:'project.file.create',input:{path:'revision-control.txt',content:'revision controls'}}]});
const waitFor=async check=>{const deadline=performance.now()+10000;while(!check()){assert(performance.now()<deadline);await new Promise(r=>setTimeout(r,1));}};

try{
 await runEngineGate('R17','r17-studio-ai-delivery/1','P88-01-workbench-review-revision',baseline?'BASELINE':'SCOPED_RECURRING_DTO_WORKLOAD',[
  ...[[1,65536],[1,262144],[16,20480]].map(([count,size])=>({id:`exact-metadata-${count}x${size}-without-recurring-dto-work`,async run(){
   const proposal=await changes.propose({summary:`Neutral metadata ${count}x${size}`,operations:Array.from({length:count},(_,i)=>({command:'project.file.create',input:{path:`revision-${count}-${size}-${i}.txt`,content:'a'.repeat(size)}}))});
   const host=new WorkbenchChangeReview(changes,registry,new AbortController().signal);
   const opened=performance.now(),m=host.open({id:proposal.id,proposalHash:proposal.proposalHash}),openMs=performance.now()-opened;
   const originalRead=changes.read.bind(changes),originalStringify=JSON.stringify,originalParse=JSON.parse,originalClone=globalThis.structuredClone,originalVerify=changes.verifyReviewSnapshot.bind(changes);
   let reads=0,serializations=0,parses=0,clones=0,snapshot='';const samples=[],validations=[];
   if(originalVerify)changes.verifyReviewSnapshot=async function(...args){const value=await originalVerify.apply(this,args);validations.push(value);return value;};
   changes.read=function(...args){reads++;return originalRead.apply(this,args);};
   JSON.stringify=function(value,...args){if(value?.id===proposal.id&&Array.isArray(value.operations))serializations++;return originalStringify(value,...args);};
   JSON.parse=function(value,...args){if(typeof value==='string'&&value.includes(proposal.id)&&value.includes('"operations"'))parses++;return originalParse(value,...args);};
   globalThis.structuredClone=function(value,...args){if(value?.id===proposal.id&&Array.isArray(value.operations))clones++;return originalClone(value,...args);};
   try{for(let index=0;index<m.pageCount;index++){
    const start=performance.now(),page=await host.page({session:m.session,index});assert.equal(page.offset,snapshot.length);assert.equal(sha(page.jsonFragment),page.fragmentHash);snapshot+=page.jsonFragment;
    await host.acknowledgePage({session:m.session,index,nonce:page.nonce,fragmentHash:page.fragmentHash});samples.push(performance.now()-start);
   }}finally{changes.read=originalRead;changes.verifyReviewSnapshot=originalVerify;JSON.stringify=originalStringify;JSON.parse=originalParse;globalThis.structuredClone=originalClone;host.dispose();}
   assert.equal(sha(snapshot),m.snapshotHash);assert.deepEqual(JSON.parse(snapshot),proposal);
   const sample={count,size,pages:m.pageCount,snapshotBytes:Buffer.byteLength(snapshot),openMs,reads,serializations,parses,clones,pageAndAckMs:samples,validations};measurements.push(sample);writeFileSync(join(out,'measurements.json'),JSON.stringify(measurements,null,2));
   assert.deepEqual({reads,serializations,parses,clones},{reads:0,serializations:0,parses:0,clones:0});return sample;
  }})),
  {id:'durable-content-not-timestamps-invalidates-session',async run(){
   const p=await propose('revision control'),path=recordPath(p.id),original=readFileSync(path),before=statSync(path),results=[];
   for(const mode of ['same-size-restored-mtime','atomic-replacement','status','selection','delete']){
    const h=new WorkbenchChangeReview(changes,registry,new AbortController().signal),m=h.open({id:p.id,proposalHash:p.proposalHash});
    try{
     const value=JSON.parse(original);
     if(mode==='status')value.status='rejected';else if(mode==='selection')value.selectedOperationIds=['operation:other'];else value.summary='revision Control';
     if(mode==='delete')rmSync(path);
     else if(mode==='same-size-restored-mtime'){const updated=original.toString().replace('revision control','revision Control');assert.equal(Buffer.byteLength(updated),original.length);writeFileSync(path,updated);utimesSync(path,before.atime,before.mtime);}
     else if(mode==='atomic-replacement'){writeFileSync(path+'.replacement',JSON.stringify(value));renameSync(path+'.replacement',path);}
     else writeFileSync(path,JSON.stringify(value));
     await assert.rejects(h.page({session:m.session,index:0}),{code:'CHANGESET_REVIEW_STALE'});assert.equal(h.retention.sessions,0);results.push(mode);
    }finally{writeFileSync(path,original);h.dispose();}
   }
   const h=new WorkbenchChangeReview(changes,registry,new AbortController().signal),m=h.open({id:p.id,proposalHash:p.proposalHash});
   try{writeFileSync(path+'.replacement',original);renameSync(path+'.replacement',path);assert.equal((await h.page({session:m.session,index:0})).snapshotHash,m.snapshotHash);}finally{h.dispose();}
   return {invalidations:results,byteIdenticalReplacementAccepted:true};
  }},
  {id:'bounded-validation-no-queue-and-no-late-evidence',async run(){
   const p=await propose('concurrent validation'),original=changes.verifyReviewSnapshot.bind(changes);
   const results=[];
   for(const mode of ['cancel','owner','expiry']){
    const owner=new AbortController(),h=new WorkbenchChangeReview(changes,registry,owner.signal),m=h.open({id:p.id,proposalHash:p.proposalHash}),release=[];
    let calls=0;
    changes.verifyReviewSnapshot=async function(...args){calls++;await new Promise(r=>release.push(r));return original.apply(this,args);};
    try{
     const a=h.page({session:m.session,index:0}),b=h.page({session:m.session,index:0});
     const rejectedA=assert.rejects(a,mode==='expiry'?(error=>error.code==='CHANGESET_REVIEW_UNKNOWN'||error.name==='AbortError'):{name:'AbortError'}),rejectedB=assert.rejects(b,mode==='expiry'?(error=>error.code==='CHANGESET_REVIEW_UNKNOWN'||error.name==='AbortError'):{name:'AbortError'});
     await waitFor(()=>calls===2);await assert.rejects(h.page({session:m.session,index:0}),{code:'CHANGESET_REVIEW_BUSY'});assert.equal(calls,2);
     if(mode==='cancel')h.cancel({session:m.session});else if(mode==='owner')owner.abort();
     else{const now=performance.now.bind(performance);Object.defineProperty(performance,'now',{configurable:true,value:()=>now()+REVIEW_DELIVERY_LIMITS.ttlMs+1});}
     release.forEach(r=>r());await Promise.all([rejectedA,rejectedB]);assert.equal(h.retention.sessions,0);assert.equal(h.retention.pendingPages,0);results.push(mode);
    }finally{delete performance.now;changes.verifyReviewSnapshot=original;h.dispose();}
   }
   return {faultInjection:'controlled delayed real durable validation, no fabricated digest',validationLimit:2,queued:0,retiredWithoutDelivery:results};
  }},
  {id:'reread-reserves-before-await-and-concurrent-receipt-is-one-shot',async run(){
   const results=[];
   for(const mode of ['reread','concurrent-approve']){
    const p=await propose(mode),h=new WorkbenchChangeReview(changes,registry,new AbortController().signal),m=h.open({id:p.id,proposalHash:p.proposalHash});
    for(let index=0;index<m.pageCount;index++){const page=await h.page({session:m.session,index});await h.acknowledgePage({session:m.session,index,nonce:page.nonce,fragmentHash:page.fragmentHash});}
    const file=await h.readFile({session:m.session,path:p.files[0].path});await h.confirmFile({session:m.session,path:file.path,nonce:file.nonce});
    const proof=await h.complete({session:m.session,snapshotHash:m.snapshotHash}),args={session:m.session,snapshotHash:m.snapshotHash,receipt:proof.receipt};
    try{
     if(mode==='concurrent-approve'){
      const outcomes=await Promise.allSettled([h.approve(args),h.approve(args)]);writeFileSync(join(out,'concurrent-approval.json'),JSON.stringify(outcomes.map(x=>x.status==='fulfilled'?{status:x.status,changeStatus:x.value.status}:{status:x.status,error:{name:x.reason.name,code:x.reason.code,message:x.reason.message,stack:x.reason.stack}}),null,2));assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);assert.equal(outcomes.filter(x=>x.status==='rejected').length,1);assert.equal(changes.read(p.id).status,'approved');
     }else{
      const verify=changes.verifyReviewSnapshot.bind(changes);let release,first=true;
      changes.verifyReviewSnapshot=async function(...values){if(first){first=false;await new Promise(r=>{release=r;});}return verify(...values);};
      const pending=h.readFile({session:m.session,path:file.path}),rejected=assert.rejects(pending,{name:'AbortError'});
      try{await waitFor(()=>Boolean(release));await assert.rejects(h.approve(args),{code:'CHANGESET_REVIEW_INCOMPLETE'});assert.equal(changes.read(p.id).approval,null);}
      finally{h.cancel({session:m.session});release();await rejected;changes.verifyReviewSnapshot=verify;}
     }
     results.push(mode);
    }finally{h.dispose();}
   }
   return {verified:results,sourceApplied:false};
  }},
  {id:'actual-stream-abort-and-final-domain-revision-check',async run(){
   const p=await propose('domain revision control'),snapshot=changes.openReviewSnapshot(p.id),path=recordPath(p.id),original=readFileSync(path),fingerprint=workspaceFingerprint(root);
   const abort=new AbortController(),pending=changes.verifyReviewSnapshot(p.id,snapshot.revision,abort.signal);abort.abort();await assert.rejects(pending,{name:'AbortError'});
   const changed=JSON.parse(original);changed.summary+=' changed';writeFileSync(path,JSON.stringify(changed));
   try{await assert.rejects(changes.approveAsync(p.id,undefined,{expectedReviewRevision:snapshot.revision}),{code:'CHANGESET_REVIEW_STALE'});assert.equal(changes.read(p.id).approval,null);assert.equal(workspaceFingerprint(root),fingerprint);}
   finally{writeFileSync(path,original);}
   return {actualAsyncFileAbort:true,domainRejectsStaleReview:true,noSourceMutation:true};
  }},
  {id:'asynchronous-animation-preparation-rechecks-durable-revision',async run(){
   const animation=readJson('tests/fixtures/animation/analytic-chain.animation.json');animation.skins=[];
   const p=await changes.propose({summary:'Animation revision guard',operations:[{command:'project.file.create',input:{path:'animations/revision-guard.animation.json',content:JSON.stringify(animation)}}]});
   const snapshot=changes.openReviewSnapshot(p.id),path=recordPath(p.id),original=readFileSync(path),prepare=registry.prepareAnimationApproval.bind(registry),fingerprint=workspaceFingerprint(root);
   let prepared=false;
   registry.prepareAnimationApproval=async function(...args){const result=await prepare.apply(this,args);prepared=true;const changed=JSON.parse(original);changed.summary+=' changed after real preparation';writeFileSync(path,JSON.stringify(changed));return result;};
   try{await assert.rejects(changes.approveAsync(p.id,undefined,{expectedReviewRevision:snapshot.revision}),{code:'CHANGESET_REVIEW_STALE'});assert(prepared);assert.equal(changes.read(p.id).approval,null);assert.equal(workspaceFingerprint(root),fingerprint);}
   finally{registry.prepareAnimationApproval=prepare;writeFileSync(path,original);}
   return {actualAnimationWorkerPreparation:true,changedAfterPreparationRejected:true,approval:null,noSourceMutation:true};
  }},
 ],[process.argv[1],fixturePath,kernelCliPath,runtime,process.execPath,'package-lock.json','tests/fixtures/animation/analytic-chain.animation.json','docs/design/R17-WORKBENCH-REVIEW-REVISION-CONTRACT-v2.json',...Object.keys(deps.metafile.inputs)],()=>[join(out,'measurements.json')]);
}finally{registry.dispose();connection.close();await compute?.close();}
