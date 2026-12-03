import assert from 'node:assert/strict';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {mock} from 'node:test';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {StudioChangeSetService} from '../../studio/workspace/changesets/index.ts';
import {startChangeSetApprovalWorker} from '../../studio/workspace/changesets/preview-executor.ts';
import {r17SourceFiles} from './r17-authoring-fixture-v5.ts';
import {previewScratchNames} from '../r9/scratch-inventory.mjs';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const profilePath='docs/testing/R18-AUTHORING-FAILURE-BASELINE-v1.json',profile=readJson(profilePath);
assert.equal(hashFile(profile.sourceJourney.path),profile.sourceJourney.sha256);
const seeds=readJson(profile.sourceJourney.path);
const base=resolve('artifacts/engine-functional/r18-authoring-failure-baseline');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),artifacts=[];
process.env.TMP=process.env.TEMP=process.env.TMPDIR=join(out,'temp');mkdirSync(process.env.TMP);
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(out,'compute');
const source=root=>Object.fromEntries(r17SourceFiles(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)]));
const storedPath=(root,id)=>join(root,'.aigame/local/changes',id.replace(':','_')+'.json');
const audit=root=>existsSync(join(root,'.aigame/audit.jsonl'))?readFileSync(join(root,'.aigame/audit.jsonl'),'utf8').split('\n').filter(Boolean).map(JSON.parse):[];
const inputs=[process.argv[1],profilePath,profile.sourceJourney.path,'target/debug/kernelctl.exe','target/debug/game-runtime.exe','target/debug/ai-game-player.exe','third-party/ai-game-sans-sc/AIGameSansSC.ttf'];
const open=(seed,name)=>{
 const root=join(out,seed.id,name);
 for(const[p,h]of Object.entries(seed.completedSource)){assert.equal(hashFile(join(seed.root,p)),h);mkdirSync(dirname(join(root,p)),{recursive:true});copyFileSync(join(seed.root,p),join(root,p));}
 const options={projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe')},registry=new StudioCommandRegistry(options);
 return{root,registry,changes:new StudioChangeSetService({...options,registry,defaultReviewProtocol:'changeset-review/2'})};
};
for(const seed of seeds){assert.equal(seed.status,'PASS');for(const p of Object.keys(seed.completedSource))inputs.push(join(seed.root,p));}
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/changesets/preview-worker.ts','studio/workspace/compute-service-host.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,outdir:join(out,'unused'),logLevel:'silent'});
const cases=seeds.flatMap(seed=>profile.modes.map(mode=>({id:`${seed.id}/${mode}`,async run(){
 const s=open(seed,mode),before=source(s.root),scratchBefore=previewScratchNames(tmpdir());let next;
 const raw={preset:seed.id,mode,root:s.root,before,progress:[],qualification:'NOT_RUN',formalAdmission:false};
 try{
  const operation=profile.operation,proposal=await s.changes.propose({summary:'Combined source failure '+mode,operations:[operation]});
  raw.proposal={id:proposal.id,proposalHash:proposal.proposalHash};
  const stored=readFileSync(storedPath(s.root,proposal.id));
  assert.throws(()=>s.changes.apply(proposal.id),{code:'CHANGESET_APPROVAL_REQUIRED'});
  assert.deepEqual(source(s.root),before);assert(readFileSync(storedPath(s.root,proposal.id)).equals(stored));
  raw.unapprovedAudit=audit(s.root).filter(e=>e.action==='changeset.apply-validation'&&e.changeId===proposal.id);
  assert.equal(raw.unapprovedAudit.length,1);assert.equal(raw.unapprovedAudit[0].errorCode,'CHANGESET_APPROVAL_REQUIRED');
  const revision=s.changes.openReviewSnapshot(proposal.id).revision;
  if(mode==='working-cancel'){
   const controller=new AbortController(),task=startChangeSetApprovalWorker({kind:'changeset-approval',requestId:seed.id+'-combined-cancel',projectRoot:s.root,kernelCliPath:resolve('target/debug/kernelctl.exe'),inspectorExecutable:resolve('target/debug/ai-game-player.exe'),changeId:proposal.id,expectedProposalHash:proposal.proposalHash},{signal:controller.signal,onProgress:phase=>{raw.progress.push(phase);if(phase==='building')controller.abort();}});
   await assert.rejects(task.result,e=>{raw.rejection={code:e.code,name:e.name,message:e.message};return e.code==='CHANGESET_PREVIEW_CANCELLED';});
   await task.closed;raw.workerRetirementConfirmed=true;assert(raw.progress.includes('building'));raw.afterBoundary=source(s.root);
  }else{
   const original=s.registry.prepareChangeSetApproval.bind(s.registry);
   const forwarding=mock.method(s.registry,'prepareChangeSetApproval',async(...args)=>{
    const candidate=await original(...args.slice(0,3),{...args[3],onProgress:phase=>raw.progress.push(phase)});raw.realWorkerCompleted=true;
    if(mode==='stale-source')s.registry.execute(operation.command,{...operation.input,data:{volume:0.625}});
    if(mode==='closed-owner')s.registry.dispose();
    raw.afterBoundary=source(s.root);return candidate;
   });
   try{await assert.rejects(s.changes.approveAsync(proposal.id,undefined,{expectedReviewRevision:revision}),e=>{raw.rejection={code:e.code??null,name:e.name,message:e.message};return mode==='closed-owner'?e.name==='AbortError':e.code==='CHANGESET_BASE_CHANGED';});}
   finally{forwarding.mock.restore();}
   assert.equal(raw.realWorkerCompleted,true);assert.deepEqual(raw.progress,['building']);
  }
  const pending=readJson(storedPath(s.root,proposal.id));assert.equal(pending.status,'awaitingApproval');assert.equal(pending.approval,null);assert.deepEqual(source(s.root),raw.afterBoundary);
  if(mode==='stale-source')assert.notDeepEqual(raw.afterBoundary,before);else assert.deepEqual(raw.afterBoundary,before);
  assert.equal(audit(s.root).filter(e=>e.changeId===proposal.id&&e.action==='changeset.approve'&&e.status==='ok').length,0);assert.deepEqual(previewScratchNames(tmpdir()),scratchBefore);
  next=mode==='closed-owner'?open(seed,mode+'-fresh-owner'):s;const recoveredBefore=source(next.root),fresh=await next.changes.propose({summary:'Recover combined authoring after '+mode,operations:[operation]});
  assert.equal((await next.changes.approveAsync(fresh.id,undefined,{expectedReviewRevision:next.changes.openReviewSnapshot(fresh.id).revision})).status,'approved');
  assert.deepEqual(source(next.root),recoveredBefore);next.changes.apply(fresh.id);assert.notDeepEqual(source(next.root),recoveredBefore);
  assert.equal(next.registry.execute('history.undo',{}).changed,true);assert.deepEqual(source(next.root),recoveredBefore);assert.deepEqual(previewScratchNames(tmpdir()),scratchBefore);
  raw.recoveryRoot=next.root;raw.freshProposal=fresh.id;raw.finalSource=source(s.root);raw.recoveredSource=source(next.root);raw.audit=audit(s.root);raw.recoveryAudit=audit(next.root);raw.status='PASS';
  return{unapprovedRejected:true,realWorker:true,sourcePreservedAtRejection:true,freshApprovalApplyUndo:true,scope:'SOURCE_AND_APPROVAL_LIFETIME_NOT_SOLVER_OR_EXTERNAL_IO'};
 }catch(error){raw.status='FAIL';raw.error=String(error.stack??error);throw error;}
 finally{s.registry.dispose();if(next&&next!==s)next.registry.dispose();const p=join(out,seed.id+'-'+mode+'.json');writeFileSync(p,JSON.stringify(raw,null,2)+'\n');artifacts.push(p);}
}})));
await runEngineGate('R18','r18-engine-qualification/1','P91-01-authoring-failure-baseline','COMPLETE_SOURCE_REAL_APPROVAL_WORKER_FAILURE_RECOVERY_NOT_CASE_ACCEPTANCE',cases,[...inputs,...Object.keys(deps.metafile.inputs)],()=>artifacts);
