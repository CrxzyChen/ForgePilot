import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {StudioChangeSetService} from '../../studio/workspace/changesets/index.ts';
import {WorkspaceCommandCostObserver as Observer} from '../../studio/workspace/workspace-command-cost.ts';
import {r17SourceFiles} from './r17-authoring-fixture-v5.ts';
import {hashFile,readJson} from './evidence.ts';
const contractPath='docs/design/R17-ASYNC-AUTHORING-PHASES-v1.json',fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',fixture=readJson(fixturePath);
const base=resolve('artifacts/engine-functional/r17-async-authoring-phases');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
process.env.TEMP=process.env.TMP=process.env.TMPDIR=join(out,'temp');mkdirSync(process.env.TEMP);process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(out,'compute');
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/changesets/preview-worker.ts','studio/workspace/compute-service-host.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,outdir:join(out,'unused'),logLevel:'silent'});
const inputs=[process.argv[1],contractPath,fixturePath,...Object.keys(deps.metafile.inputs),process.execPath,...['kernelctl.exe','game-runtime.exe','ai-game-player.exe','studio-compute-guard.exe'].map(n=>resolve('target/debug',n))];
for(const seed of fixture.presets)for(const[p,h]of Object.entries(seed.sourceHashes)){assert.equal(hashFile(join(seed.root,p)),h);inputs.push(join(seed.root,p));}
const bindings=Object.fromEntries([...new Set(inputs)].map(p=>[p,hashFile(p)]));
const source=root=>Object.fromEntries(r17SourceFiles(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)]));
const rows=[];let error=null;
const save=()=>writeFileSync(join(out,'result.json'),JSON.stringify({identity:'r17-async-authoring-phases-functional/1',status:error?'FAIL':rows.length===3?'SCOPED_REAL_ASYNC_PHASES_VERIFIED':'RUNNING',rows,error,bindings,qualification:'NOT_RUN',formalAdmission:false},null,2));save();
const check=(sample,required)=>{assert.equal(sample.format,'workspace-command-cost/3');assert.equal(sample.complete,true);assert.equal(sample.state,'SUCCEEDED');assert.equal(sample.droppedRecords,0);assert(sample.records.length<=128);assert(Buffer.byteLength(JSON.stringify(sample))<=65536);for(const phase of required)assert(sample.records.some(r=>r.phase===phase),phase);for(const r of sample.records){assert.equal(r.status,'SUCCEEDED');assert(r.startMs<=r.endMs);assert.equal(r.durationMs,r.endMs-r.startMs);assert(r.endMs<=sample.records[0].endMs);if(r.parentId!==null){assert(r.parentId<r.id);assert(sample.records[r.parentId].startMs<=r.startMs);}}};
try{
 for(const seed of fixture.presets){
  const operation=fixture.inputs.find(p=>p.preset===seed.preset).cycles[0].operations[7],results={};
  for(const mode of ['default','observed']){
   const root=join(out,seed.preset,mode);for(const p of Object.keys(seed.sourceHashes)){const to=join(root,p);mkdirSync(dirname(to),{recursive:true});copyFileSync(join(seed.root,p),to);}
   const options={projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe')},registry=new StudioCommandRegistry(options),changes=new StudioChangeSetService({...options,registry,defaultReviewProtocol:'changeset-review/2'}),initial=source(root);
   try{
    const proposalCost=new Observer('workspace-command-cost/3'),input={summary:'Neutral async phase attribution',operations:[operation]};
    const proposal=mode==='observed'?await proposalCost.run('change.propose',()=>changes.propose(input)):await changes.propose(input);
    assert.equal(proposal.status,'awaitingApproval');assert.equal(proposal.approval,null);assert.equal(proposal.files.length,1);assert.deepEqual(source(root),initial);
    const reviewCost=new Observer('workspace-command-cost/3'),args={id:proposal.id,proposalHash:proposal.proposalHash,path:proposal.files[0].path};
    const review=mode==='observed'?await reviewCost.run('change.review.file',()=>registry.readChangeSetFileReview(args)):await registry.readChangeSetFileReview(args);
    for(const side of ['before','after']){assert.equal(review[side].nextOffset,null);assert.equal(review[side].fileHash,proposal.files[0][side+'Hash']);assert.equal(review[side].text,proposal.files[0][side+'Text']);}
    const beforeScene=JSON.parse(review.before.text),afterScene=JSON.parse(review.after.text),expected=structuredClone(beforeScene);
    const object=expected.objects.find(o=>o.id==='fixture:audio'),component=object.components.find(c=>c.id==='fixture:audio-bus');component.data.volume=.75;assert.deepEqual(afterScene,expected);
    assert.deepEqual(source(root),initial);assert.equal(changes.read(proposal.id).status,'awaitingApproval');assert.equal(changes.read(proposal.id).approval,null);
    const row={proposal,review,source:initial};
    if(mode==='observed'){
     row.proposalCost=proposalCost.snapshot();row.reviewCost=reviewCost.snapshot();
     check(row.proposalCost,['authoring-preview-request','authoring-source-validation','authoring-persist','compute-service-discovery','compute-submit','compute-result','compute-close','compute-service-release']);
     check(row.reviewCost,['review-input-module-load','review-worker-module-load','review-worker-request']);
     const controller=new AbortController(),reason=new Error('owned abort');controller.abort(reason);const cancelled=new Observer('workspace-command-cost/3');
     await assert.rejects(cancelled.run('change.review.file',()=>registry.readChangeSetFileReview(args,{signal:controller.signal})),e=>e===reason);row.cancelledCost=cancelled.snapshot();assert.equal(row.cancelledCost.state,'FAILED');assert.equal(row.cancelledCost.complete,true);assert(!row.cancelledCost.records.some(r=>r.phase==='review-worker-request'));assert.deepEqual(source(root),initial);
    }
    results[mode]=row;
   }finally{registry.dispose();}
  }
  assert.deepEqual(results.default.proposal.files,results.observed.proposal.files);assert.deepEqual(results.default.source,results.observed.source);
  rows.push({preset:seed.preset,defaultAndObservedSourceParity:true,actualAsyncWorker:true,approvalStillRequired:true,results});save();
 }
 for(const[p,h]of Object.entries(bindings))assert.equal(hashFile(p),h,p);
}catch(e){error=String(e.stack??e);}finally{save();}
console.log(JSON.stringify({result:join(out,'result.json'),status:error?'FAIL':'SCOPED_REAL_ASYNC_PHASES_VERIFIED',presets:rows.length,error}));process.exitCode=error?1:0;
