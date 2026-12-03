import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync } from 'node:fs';
import { cpus,platform,release,totalmem } from 'node:os';
import { join,resolve } from 'node:path';
import { build } from 'esbuild';
import { envelopeClient } from './r17-launcher-envelope-client.mjs';
import { referenceMachine } from './reference-machine.ts';
import { r17Operations,r17Scene } from './r17-authoring-fixture-v5.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile,readJson,runEngineGate } from './evidence.ts';

const profilePath='docs/testing/R17-NATIVE-LAUNCHER-BASELINE-v1.json',profile=readJson(profilePath),fixture=readJson(profile.fixture);
const policyPath=profile.policy,policy=readJson(policyPath);
assert.equal(profile.warmOperations,8);assert.equal(profile.measuredOperationsPerPreset,24);assert.equal(profile.journeyCycles,3);
const mode='native-launcher-bundled',preparedPath=resolve(process.argv[2]),prepared=readJson(preparedPath);
assert.equal(prepared.status,'PREPARED_NOT_MEASURED');
for(const [p,h]of Object.entries(prepared.hashes))assert.equal(hashFile(p),h,p);
assert.equal(hashFile(profile.baselineActor.path),profile.baselineActor.sha256);
const parent=resolve('artifacts/engine-functional/r17-native-launcher-baseline');mkdirSync(parent,{recursive:true});const out=mkdtempSync(join(parent,'run-'));
const sources=[process.argv[1],profilePath,profile.fixture,policyPath,'docs/design/R17-AUTHORING-CONTRACT-v1.json','package-lock.json',process.execPath,'target/debug/kernelctl.exe','target/debug/game-runtime.exe','target/debug/ai-game-player.exe'];
let host={};
{ 
 const receipt=prepared.resourceReceipt;assert(receipt,'Provide verified ordinary resource desktop build receipt');const report=readJson(receipt);assert.equal(report.status,'PASS');
 for(const [p,h]of Object.entries({...report.hashes,...report.artifactHashes}))assert.equal(hashFile(p),h,p);
 const app=prepared.applicationRoot;
 host={applicationRoot:app,runtimeExecutable:prepared.runtimeExecutable,env:{AIGAME_STUDIO_ROOT:app}};
 sources.push(preparedPath,...Object.keys(prepared.hashes));
 sources.push(receipt,...Object.keys(report.hashes),...Object.keys(report.artifactHashes).filter(p=>p.startsWith(app)));
}
const deps=await build({entryPoints:[process.argv[1],'studio/server/engine-mcp-server.ts','studio/workspace/compute-service-host.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
sources.push(...Object.keys(deps.metafile.inputs),'node_modules/typescript/lib/typescript.js','node_modules/typescript/package.json');
for(const seed of fixture.presets)for(const [p,h]of Object.entries(seed.sourceHashes)){const path=join(seed.root,p);assert.equal(hashFile(path),h,path);sources.push(path);}
const artifacts=[],samples=[],journeys=[];
const put=(name,value)=>{const path=join(out,name);writeFileSync(path,JSON.stringify(value,null,2)+'\n');if(!artifacts.includes(path))artifacts.push(path);return path;};
const referenceBefore=referenceMachine();
const preactor=put('preactor.json',{identity:profile.identity,mode,reference:referenceBefore,runtimeVersions:prepared.runtimeVersions,policyIdentity:policy.identity,actorStarted:false,hashes:Object.fromEntries([...new Set(sources)].map(p=>[p,hashFile(p)])),hardware:{cpu:cpus(),totalMemoryBytes:totalmem(),platform:platform(),osRelease:release(),versions:process.versions},qualification:'NOT_RUN'});
const sha=value=>createHash('sha256').update(value).digest('hex');
const stats=values=>{const a=values.toSorted((a,b)=>a-b);return {n:a.length,p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1),exceedanceCount:a.filter(v=>v>1000).length};};
function summarize(){const groups=[];for(const preset of profile.presets)for(const phase of ['warm','measured'])for(const kind of ['query','proposal','review','apply','forward','restore']){const selected=samples.filter(s=>s.preset===preset&&s.phase===phase&&s.kind===kind);if(selected.length){const result=stats(selected.map(s=>s.ms));groups.push({preset,phase,kind,mode,path:'mcp',...result,failures:selected.filter(s=>s.status!=='PASS').length,targetMs:1000,targetRole:['forward','restore','query'].includes(kind)?'REGRESSION':'DIAGNOSTIC_COMPONENT',budgetStatus:result.p95<=1000?'WITHIN_TARGET':'EXCEEDS_TARGET',tailQualification:'NOT_RUN'});}}return groups;}
async function actor(seed){
 const root=join(out,seed.preset,'mcp'),humanRoot=join(out,seed.preset,'human');cpSync(seed.root,root,{recursive:true});cpSync(seed.root,humanRoot,{recursive:true});
 const human=new StudioCommandRegistry({projectRoot:humanRoot,kernelCliPath:resolve('target/debug/kernelctl.exe')}),transcript=join(out,seed.preset+'-wire.jsonl');writeFileSync(transcript,'');artifacts.push(transcript);
 const launchAt=performance.now(),client=envelopeClient(root,transcript,{...host,env:{...host.env,AIGAME_COMPUTE_SERVICE_DIRECTORY:join(out,seed.preset,'compute')}});
 artifacts.push(transcript+'-launch.json');
 let label={preset:seed.preset,phase:'cold',slot:0},request=0;
 async function call(name,args){const start=performance.now();try{const reply=await client.call(name,args,++request);const end=performance.now();const row={...label,kind:'request',name,start,end,ms:end-start,bytes:reply.bytes,status:reply.result.isError?'FAIL':'PASS'};samples.push(row);assert.equal(Boolean(reply.result.isError),false,JSON.stringify(reply.result.structuredContent));return reply.result.structuredContent;}catch(error){samples.push({...label,kind:'request-error',name,ms:performance.now()-start,status:'FAIL',error:String(error)});throw error;}}
 async function timed(kind,fn){const start=performance.now();try{const value=await fn();samples.push({...label,kind,ms:performance.now()-start,status:'PASS'});return value;}catch(error){samples.push({...label,kind,ms:performance.now()-start,status:'FAIL',error:String(error.stack??error)});throw error;}}
 async function review(p){return timed('review',async()=>{
  const value=await call('change.read',{id:p.id});let snapshot=value,proof={};
  if(value.version==='changeset-review/2'){
   const m=value.delivery;let json='';for(let index=0;index<m.pageCount;index++){const page=await call('change.review_page',{id:p.id,proposalHash:p.proposalHash,session:m.session,index});assert.equal(page.offset,json.length);assert.equal(page.fragmentHash,sha(page.jsonFragment));assert.equal(page.snapshotHash,m.snapshotHash);json+=page.jsonFragment;}
   assert.equal(sha(json),m.snapshotHash);assert.equal(Buffer.byteLength(json),m.utf8Bytes);snapshot=JSON.parse(json);
   const r=await call('change.review_complete',{id:p.id,proposalHash:p.proposalHash,session:m.session,snapshotHash:m.snapshotHash});assert.equal(r.approvalGranted,false);proof={reviewReceipt:r.receipt,reviewSnapshotHash:r.snapshotHash};
  }
  // Neutral source/5 operations only edit UTF-8 JSON. Every side must be complete.
  assert.equal(snapshot.id,p.id);assert.equal(snapshot.proposalHash,p.proposalHash);assert(snapshot.files.length>0);
  for(const file of snapshot.files)for(const side of ['before','after']){const text=file[side+'Text'],hash=file[side+'Hash'];assert.equal(text===null?null:sha(text),hash,`${file.path}/${side}`);}
  return {snapshot,proof};
 });}
 function assertFiles(snapshot){for(const file of snapshot.files){let bytes=null;try{bytes=readFileSync(join(root,file.path));}catch(error){assert.equal(error.code,'ENOENT');}assert.equal(bytes===null?null:sha(bytes),file.afterHash,file.path);}}
 async function restore(applied){for(const p of [...applied].reverse())await timed('restore',async()=>{const inverse=await call('change.propose_rollback',{id:p.id,expectedProposalHash:p.proposalHash,summary:'Neutral addressed source restoration'});const r=await review(inverse);assert.equal((await call('change.apply',{id:inverse.id,proposalHash:inverse.proposalHash,...r.proof})).status,'applied');assertFiles(r.snapshot);});}
 const original=workspaceFingerprint(root);
 try{
  await call('project.read_file',{path:r17Scene});samples.push({...label,kind:'cold-launch-first-result',ms:performance.now()-launchAt,status:'PASS'});
  for(const phase of ['warm','measured']){
   const applied=[];label={preset:seed.preset,phase,slot:0};
   for(let cycle=0;cycle<(phase==='warm'?1:3);cycle++){
    // Generate optimistic source hashes at each actual current revision.
    const operations=r17Operations(root,seed.preset,cycle);
    for(const [slot,op]of operations.entries()){
     label={preset:seed.preset,phase,cycle:cycle+1,slot:slot+1,command:op.command};
     await timed('query',()=>call('project.read_file',{path:r17Scene}));
     const before=workspaceFingerprint(root);
     await timed('forward',async()=>{
      const p=await timed('proposal',()=>call('change.propose',{summary:'Neutral phase baseline',operations:[op]}));assert.equal(p.status,'awaitingApproval');assert.equal(workspaceFingerprint(root),before);
      const r=await review(p);const result=await timed('apply',()=>call('change.apply',{id:p.id,proposalHash:p.proposalHash,...r.proof}));assert.equal(result.status,'applied');assertFiles(r.snapshot);applied.push(p);
     });
     if(phase==='measured'){await human.executeAsync(op.command,op.input);assert.equal(workspaceFingerprint(root),workspaceFingerprint(humanRoot));}
     assert.notEqual(workspaceFingerprint(root),before);put('samples.json',{samples,groups:summarize(),journeys,qualification:'NOT_RUN'});
    }
    journeys.push({preset:seed.preset,phase,cycle:cycle+1,operations:8,source:workspaceFingerprint(root),humanParity:phase==='measured'});
    console.log(JSON.stringify({preset:seed.preset,mode,phase,cycle:cycle+1,status:'FORWARD_COMPLETE'}));
   }
   label={preset:seed.preset,phase,slot:0,command:'change.propose_rollback'};await restore(applied);assert.equal(workspaceFingerprint(root),original);
  }
  return {preset:seed.preset,forward:24,warm:8,restored:true,humanSourceParity:true};
 }finally{human.dispose();await client.close();put('samples.json',{samples,groups:summarize(),journeys,qualification:'NOT_RUN',memory:'NOT_RUN_CONTROL_AND_CHILDREN',internalPhasePartition:'NOT_RUN'});}
}
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-01-native-launcher-baseline','NATIVE_LAUNCHER_REGRESSION_NOT_INSTALLED_RELEASE_QUALIFICATION',[
 ...fixture.presets.map(seed=>({id:mode+'-'+seed.preset+'-complete-phases-and-restoration',run:()=>actor(seed)})),
 {id:'fixed-coverage-and-policy',run(){for(const preset of profile.presets)for(const phase of ['warm','measured'])for(const kind of ['proposal','forward','apply','query','restore']){const found=samples.filter(s=>s.preset===preset&&s.phase===phase&&s.kind===kind);assert.equal(found.length,phase==='warm'?8:24,`${preset}/${phase}/${kind}`);assert(found.every(s=>s.status==='PASS'));}for(const [p,h]of Object.entries(readJson(preactor).hashes))assert.equal(hashFile(p),h,p);const after=referenceMachine();put('reference-after.json',after);assert.deepEqual(after,referenceBefore);return {groups:summarize(),formalAdmission:false,tailQualification:'NOT_RUN'};}}
],[...new Set(sources),preactor],()=>artifacts);
