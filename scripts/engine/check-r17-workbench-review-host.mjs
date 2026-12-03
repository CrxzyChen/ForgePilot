import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync,copyFileSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync } from 'node:fs';
import { join,resolve,basename } from 'node:path';
import { build } from 'esbuild';
import { WorkbenchChangeReview } from '../../studio/electron/workbench-change-review.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { discoverTaskService } from '../../studio/tasks/index.ts';
import { serveComputeService } from '../../studio/workspace/compute-service.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { validateChangeSetFileReview } from '../../studio/electron/renderer/changeset-file-review.ts';
import { REVIEW_DELIVERY_LIMITS } from '../../studio/server/review-delivery-store.ts';
import { readJson,hashFile,runEngineGate } from './evidence.ts';
const fixturePath=process.argv[2];assert(fixturePath,'Pass the independent textured GLB fixture config');
const fixture=readJson(fixturePath);
for(const [p,h]of Object.entries(fixture.fixtureSources))assert.equal(hashFile(p),h,p);
const parent=resolve('artifacts/engine-functional/r17-workbench-review-host');mkdirSync(parent,{recursive:true});
const out=mkdtempSync(join(parent,'run-')),root=join(out,'project');cpSync(fixture.root,root,{recursive:true});
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(out,'compute');
mkdirSync(join(out,'temporary'));process.env.TEMP=process.env.TMP=process.env.TMPDIR=join(out,'temporary');
const kernelCliPath=join(fixture.appRoot,'target/debug/kernelctl.exe'),player=join(fixture.appRoot,'target/debug/ai-game-player.exe');
let compute;
const connection=await discoverTaskService({directory:join(out,'compute'),endpoint:id=>`\\\\.\\pipe\\forgepilot-tasks-${id}`,start:async config=>{compute=await serveComputeService(config,{worldRuntimePath:join(fixture.appRoot,'target/debug/game-runtime.exe')});}});
const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath,playerExecutablePath:player});
const changes=new StudioChangeSetService({projectRoot:root,kernelCliPath,registry,defaultReviewProtocol:'changeset-review/2'});
const lifetime=new AbortController(),host=new WorkbenchChangeReview(changes,registry,lifetime.signal);
const sha=s=>createHash('sha256').update(s).digest('hex');
const textA='原始审阅🙂\t\n'.repeat(15000),textB='第二文件🙂\n'.repeat(16000);
const proposal=await changes.propose({summary:'Complete desktop host proposal',operations:[['host-a.txt',textA],['host-b.txt',textB]].map(([path,content])=>({command:'project.file.create',input:{path,content}}))});
const identity={id:proposal.id,proposalHash:proposal.proposalHash},fingerprint=workspaceFingerprint(root);
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/changesets/preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const open=(h=host,p=proposal)=>h.open({id:p.id,proposalHash:p.proposalHash});
const acknowledge=(h,page)=>h.acknowledgePage({session:page.session,index:page.index,nonce:page.nonce,fragmentHash:sha(page.jsonFragment)});
async function metadata(h,manifest){
  let snapshot='';
  for(let i=0;i<manifest.pageCount;i++){
    const page=await h.page({session:manifest.session,index:i});assert.equal(page.offset,snapshot.length);assert.equal(page.fragmentHash,sha(page.jsonFragment));
    assert(Buffer.byteLength(JSON.stringify(page))<=256*1024);snapshot+=page.jsonFragment;await acknowledge(h,page);
  }
  assert.equal(snapshot.length,manifest.utf16Units);assert.equal(Buffer.byteLength(snapshot),manifest.utf8Bytes);assert.equal(sha(snapshot),manifest.snapshotHash);
  return JSON.parse(snapshot);
}
async function files(h,manifest,p){
  for(const f of p.files){const file=await h.readFile({session:manifest.session,path:f.path});assert.equal(file.kind,'text');await validateChangeSetFileReview(p,f.path,file.value,new AbortController().signal);await h.confirmFile({session:file.session,path:file.path,nonce:file.nonce});}
}
async function complete(h=host,p=proposal){const manifest=open(h,p);assert.deepEqual(await metadata(h,manifest),p);await files(h,manifest,p);return h.complete({session:manifest.session,snapshotHash:manifest.snapshotHash});}
const proofArgs=proof=>({session:proof.session,receipt:proof.receipt,snapshotHash:proof.snapshotHash});
async function waitFor(check){const deadline=performance.now()+10000;while(!check()){assert(performance.now()<deadline,'reader did not start');await new Promise(r=>setTimeout(r,1));}}
let deliveredFile;
try{
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-01-workbench-review-host','SCOPED_HOST_PRECONDITIONS_NOT_DESKTOP_ADOPTION',[
  {id:'strict-version-input-and-owner-isolation',async run(){
    assert.throws(()=>host.open({...identity,owner:'caller'}),{code:'CHANGESET_ARGUMENT_INVALID'});
    assert.throws(()=>host.open({...identity,proposalHash:'0'.repeat(64)}),{code:'CHANGESET_REVIEW_STALE'});
    const legacy=changes.read(fixture.prepared[0].id);assert.throws(()=>open(host,legacy),{code:'CHANGESET_REVIEW_PROTOCOL_UNSUPPORTED'});
    const m=open(),other=new WorkbenchChangeReview(changes,registry,new AbortController().signal);
    try{await assert.rejects(()=>other.page({session:m.session,index:0}),{code:'CHANGESET_REVIEW_UNKNOWN'});assert.throws(()=>other.cancel({session:m.session}),{code:'CHANGESET_REVIEW_UNKNOWN'});assert.equal(host.retention.sessions,1);}finally{other.dispose();host.cancel({session:m.session});}
    await assert.rejects(host.approve({}),{code:'CHANGESET_REVIEW_REQUIRED'});
    assert.equal(changes.read(proposal.id).status,'awaitingApproval');return {crossOwnerRejected:true,unreviewedApprovalRejected:true};
  }},
  {id:'exact-metadata-page-and-file-completion-preconditions',async run(){
    const m=open();assert(m.pageCount>1);
    for(let i=0;i<m.pageCount;i++){
      const page=await host.page({session:m.session,index:i});
      await assert.rejects(()=>host.acknowledgePage({...page,fragmentHash:'0'.repeat(64)}),{code:'CHANGESET_ARGUMENT_INVALID'});
      await assert.rejects(()=>host.acknowledgePage({session:m.session,index:i,nonce:page.nonce,fragmentHash:'0'.repeat(64)}),{code:'CHANGESET_REVIEW_INCOMPLETE'});
      await acknowledge(host,page);
    }
    await assert.rejects(()=>host.complete({session:m.session,snapshotHash:m.snapshotHash}),{code:'CHANGESET_REVIEW_INCOMPLETE'});
    await assert.rejects(host.readFile({session:m.session,path:'missing.txt'}),{code:'CHANGESET_REVIEW_FILE_NOT_FOUND'});
    for(const [i,f] of proposal.files.entries()){
      const read=await host.readFile({session:m.session,path:f.path});assert.equal(read.kind,'text');
      const decoded=await validateChangeSetFileReview(proposal,f.path,read.value,new AbortController().signal);
      assert.equal(decoded.before,'');assert.equal(decoded.after,i===0?textA:textB);
      assert.equal(read.value.before.exists,false);assert.equal(read.value.after.fileHash,sha(decoded.after));deliveredFile=read.value;
      await assert.rejects(()=>host.confirmFile({session:m.session,path:f.path,nonce:'0'.repeat(64)}),{code:'CHANGESET_REVIEW_INCOMPLETE'});
      await host.confirmFile({session:m.session,path:f.path,nonce:read.nonce});
      if(i===0)await assert.rejects(()=>host.complete({session:m.session,snapshotHash:m.snapshotHash}),{code:'CHANGESET_REVIEW_INCOMPLETE'});
    }
    await assert.rejects(()=>host.complete({session:m.session,snapshotHash:'0'.repeat(64)}),{code:'REVIEW_DELIVERY_HASH'});
    const proof=await host.complete({session:m.session,snapshotHash:m.snapshotHash});assert.equal(proof.approvalGranted,false);assert.equal(proof.fileConfirmations,2);assert.equal(changes.read(proposal.id).approval,null);
    const reread=await host.readFile({session:m.session,path:proposal.files[1].path});
    await assert.rejects(host.approve(proofArgs(proof)),{code:'CHANGESET_REVIEW_INCOMPLETE'});
    await host.confirmFile({session:m.session,path:reread.path,nonce:reread.nonce});
    await assert.rejects(host.approve({...proofArgs(proof),selectedOperationIds:[proposal.operations[0].id]}),{code:'CHANGESET_SELECTION_INVALID'});
    host.cancel({session:m.session});return {fullUnicodeFiles:2,receiptDoesNotApprove:true,rereadInvalidatesConfirmation:true};
  }},
  {id:'unacknowledged-and-duplicate-pages-do-not-fill-missing-page',async run(){
    const m=open();await files(host,m,proposal);
    const first=await host.page({session:m.session,index:0});
    await assert.rejects(()=>host.complete({session:m.session,snapshotHash:m.snapshotHash}),{code:'REVIEW_DELIVERY_INCOMPLETE'});
    await acknowledge(host,first);
    await assert.rejects(()=>acknowledge(host,first),{code:'CHANGESET_REVIEW_INCOMPLETE'});
    await assert.rejects(()=>host.complete({session:m.session,snapshotHash:m.snapshotHash}),{code:'REVIEW_DELIVERY_INCOMPLETE'});
    assert.deepEqual(await metadata(host,m),proposal);assert.equal((await host.complete({session:m.session,snapshotHash:m.snapshotHash})).approvalGranted,false);
    host.cancel({session:m.session});return {returnedPageDoesNotComplete:true,duplicateCannotFillMissing:true};
  }},
  {id:'bounded-sessions-pages-and-fixed-monotonic-expiry',async run(){
    const sessions=Array.from({length:8},()=>open());assert.throws(()=>open(),{code:'REVIEW_DELIVERY_CAPACITY'});
    const pages=[];for(const m of sessions)pages.push(await host.page({session:m.session,index:0}));
    await assert.rejects(()=>host.page({session:sessions[0].session,index:1}),{code:'CHANGESET_REVIEW_BUSY'});
    await acknowledge(host,pages[0]);assert(await host.page({session:sessions[0].session,index:1}));
    assert.equal(host.retention.pendingPages,8);
    const now=performance.now.bind(performance);
    Object.defineProperty(performance,'now',{configurable:true,value:()=>now()+REVIEW_DELIVERY_LIMITS.ttlMs+1});
    try{await assert.rejects(()=>host.page({session:sessions[0].session,index:0}),{code:'CHANGESET_REVIEW_UNKNOWN'});assert.deepEqual(host.retention,{sessions:0,receipts:0,utf8Bytes:0,utf16Bytes:0,reads:0,pendingPages:0,fileRecords:0});}
    finally{delete performance.now;}
    const m=open();host.cancel({session:m.session});return {sessionLimit:8,pendingPageLimit:8,expiry:'controlled monotonic clock; production TTL unchanged',retentionReclaimed:true};
  }},
  {id:'two-active-reads-cancel-and-owner-disposal-drop-late-results',async run(){
    const completions=[];let calls=0;
    const reader={readChangeSetFileReview(){calls++;return new Promise(resolve=>completions.push(resolve));},readChangeSetResourceReview:registry.readChangeSetResourceReview.bind(registry),readChangeSetResourceModelReview:registry.readChangeSetResourceModelReview.bind(registry)};
    const abort=new AbortController(),h=new WorkbenchChangeReview(changes,reader,abort.signal),m=open(h);
    const a=h.readFile({session:m.session,path:proposal.files[0].path}),b=h.readFile({session:m.session,path:proposal.files[1].path});
    const rejectedA=assert.rejects(a,{name:'AbortError'}),rejectedB=assert.rejects(b,{name:'AbortError'});
    await assert.rejects(h.readFile({session:m.session,path:proposal.files[0].path}),{code:'CHANGESET_REVIEW_BUSY'});await waitFor(()=>calls===2);assert.equal(calls,2);
    await waitFor(()=>completions.length===2);abort.abort();completions.forEach(resolve=>resolve(deliveredFile));await Promise.all([rejectedA,rejectedB]);
    assert.equal(h.retention.reads,0);assert.equal(h.retention.fileRecords,0);assert.equal(h.retention.sessions,0);
    assert.throws(()=>open(h),{code:'CHANGESET_REVIEW_CLOSED'});h.dispose();
    return {faultInjection:'late trusted reader resolution, not native decoding',activeLimit:2,queued:0,lateResultsRejected:2};
  }},
  {id:'metadata-status-change-invalidates-owner-session',async run(){
    const m=open(),path=join(root,'.aigame/local/changes',proposal.id.replace(':','_')+'.json');
    // Use the actual durable record location, not a fake revision provider.
    const original=readFileSync(path),record=JSON.parse(original);record.summary+=' external metadata change';writeFileSync(path,JSON.stringify(record));
    try{await assert.rejects(()=>host.page({session:m.session,index:0}),{code:'CHANGESET_REVIEW_STALE'});assert.equal(host.retention.sessions,0);}finally{writeFileSync(path,original);}
    return {unchangedProposalHashDoesNotHideChangedMetadata:true};
  }},
  {id:'request-cancel-session-cancel-and-inflight-revision-retire-evidence',async run(){
    for(const mode of ['request','session','revision']){
      let release;
      const reader={readChangeSetFileReview:()=>new Promise(resolve=>{release=resolve;}),readChangeSetResourceReview:registry.readChangeSetResourceReview.bind(registry),readChangeSetResourceModelReview:registry.readChangeSetResourceModelReview.bind(registry)};
      const h=new WorkbenchChangeReview(changes,reader,new AbortController().signal),m=open(h),abort=new AbortController();
      const path=join(root,'.aigame/local/changes',proposal.id.replace(':','_')+'.json'),original=readFileSync(path);
      try{
        const pending=h.readFile({session:m.session,path:proposal.files[1].path},abort.signal);
        const rejected=assert.rejects(pending,mode==='revision'?{code:'CHANGESET_REVIEW_STALE'}:{name:'AbortError'});
        await waitFor(()=>Boolean(release));
        if(mode==='request')abort.abort();
        else if(mode==='session')h.cancel({session:m.session});
        else{const record=JSON.parse(original);record.status='rejected';writeFileSync(path,JSON.stringify(record));}
        release(deliveredFile);await rejected;
        assert.equal(h.retention.reads,0);assert.equal(h.retention.fileRecords,0);
        if(mode==='request')await assert.rejects(()=>h.confirmFile({session:m.session,path:proposal.files[1].path,nonce:'0'.repeat(64)}),{code:'CHANGESET_REVIEW_INCOMPLETE'});
        else assert.equal(h.retention.sessions,0);
      }finally{writeFileSync(path,original);h.dispose();}
    }
    return {faultInjection:'controlled late reader completion',requestAbort:true,sessionCancel:true,changedRevision:true,noLateEvidence:true};
  }},
  {id:'real-textured-glb-requires-native-and-geometry-read',async run(){
    const original=changes.read(fixture.prepared[0].id),operations=original.operations.map(({command,input,description})=>({command,input:structuredClone(input),description}));
    for(const operation of operations)if(operation.input.sourcePath){const path=join(root,'.aigame/local/asset-candidates','host-'+basename(operation.input.sourcePath));mkdirSync(join(root,'.aigame/local/asset-candidates'),{recursive:true});copyFileSync(operation.input.sourcePath,path);operation.input.sourcePath=path;}
    const p=await changes.propose({summary:'Host exact textured GLB review',operations}),m=open(host,p),path=fixture.prepared[0].path;
    const file=await host.readFile({session:m.session,path});assert.equal(file.kind,'resource');assert(file.model);
    for(const side of ['before','after']){assert.equal(file.value[side].fileHash,p.files.find(f=>f.path===path)[side+'Hash']);assert.equal(sha(file.value[side].bytes),file.value[side].fileHash);assert.equal(file.model[side].model.draw.geometry.meshes.length,2);assert.equal(file.model[side].model.draw.geometry.triangleCount,4);assert.equal(file.model[side].model.images.length,5);}
    await host.confirmFile({session:m.session,path,nonce:file.nonce});await assert.rejects(()=>host.complete({session:m.session,snapshotHash:m.snapshotHash}),{code:'CHANGESET_REVIEW_INCOMPLETE'});
    host.cancel({session:m.session});return {nativeAndWorkerEvidence:true,sides:2,geometryRequired:true,metadataFilesStillRequired:true,rendererPresentation:'NOT_RUN'};
  }},
  {id:'source-conflict-keeps-complete-approval-from-writing',async run(){
    const proof=await complete();writeFileSync(join(root,'external-conflict.txt'),'external change');
    try{await assert.rejects(host.approve(proofArgs(proof)),{code:'CHANGESET_BASE_CHANGED'});assert.equal(changes.read(proposal.id).approval,null);}
    finally{rmSync(join(root,'external-conflict.txt'));}
    await assert.rejects(host.approve(proofArgs(proof)),{code:'CHANGESET_REVIEW_UNKNOWN'});
    assert.equal(workspaceFingerprint(root),fingerprint);return {domainConflictPreserved:true,failedAttemptConsumesReceipt:true};
  }},
  {id:'complete-host-approval-atomic-apply-addressed-inverse',async run(){
    const proof=await complete();
    await assert.rejects(host.approve({...proofArgs(proof),receipt:'0'.repeat(64)}),{code:'CHANGESET_REVIEW_REQUIRED'});
    const approved=await host.approve(proofArgs(proof));assert.equal(approved.status,'approved');assert.equal(workspaceFingerprint(root),fingerprint);
    await assert.rejects(host.approve(proofArgs(proof)),{code:'CHANGESET_REVIEW_UNKNOWN'});
    assert.equal(changes.apply(proposal.id).status,'applied');assert.equal(readFileSync(join(root,'host-a.txt'),'utf8'),textA);assert.equal(readFileSync(join(root,'host-b.txt'),'utf8'),textB);
    const applied=changes.read(proposal.id),inverse=await changes.proposeRollback({id:applied.id,expectedProposalHash:applied.proposalHash,summary:'Restore host review fixture'});
    assert.equal(inverse.reviewProtocol,'changeset-review/2');const inverseProof=await complete(host,inverse);await host.approve(proofArgs(inverseProof));assert.equal(changes.apply(inverse.id).status,'applied');assert.equal(workspaceFingerprint(root),fingerprint);
    assert.equal(host.retention.sessions,0);return {approvedOperations:2,atomicAppliedFiles:2,addressedInverseRestoredSource:true,receiptOneShot:true};
  }},
],[process.argv[1],fixturePath,kernelCliPath,player,process.execPath,'package-lock.json','docs/design/R17-WORKBENCH-COMPLETE-REVIEW-CONTRACT-v2.json',...Object.keys(deps.metafile.inputs)],()=>[]);
}finally{host.dispose();registry.dispose();connection.close();await compute?.close();}
