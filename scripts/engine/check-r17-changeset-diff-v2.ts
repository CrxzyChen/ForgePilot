import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import type { ChangeSetProposalInput, StudioFileDiff } from '../../studio/contracts/commands/changesets.ts';

const baseline=process.argv.includes('--baseline'), limit=262144;
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture=readJson<{version:string;presets:Array<{preset:string;root:string;sourceHashes:Record<string,string>}>}>(fixturePath);
assert.equal(fixture.version,'r17-neutral-authoring-source/5');const seed=fixture.presets.find(p=>p.preset==='2d')!;
for(const[p,h]of Object.entries(seed.sourceHashes))assert.equal(hashFile(join(seed.root,p)),h);
const base=resolve('artifacts/engine-functional/r17-changeset-diff');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(out,'owned-service');
const {StudioCommandRegistry}=await import('../../studio/workspace/studio-command-registry.ts');
const {StudioChangeSetService}=await import('../../studio/workspace/changesets/index.ts');
const {workspaceFingerprint}=await import('../../studio/workspace/workspace-fingerprint.ts');
const create=(path:string,content:string)=>({command:'project.file.create',input:{path,content}});
const write=(path:string,content:string)=>({command:'project.file.write',input:{path,content,baseHash:createHash('sha256').update('a'.repeat(133120)).digest('hex')}});
const specs=[
  {id:'two-medium-files-exceed-aggregate-preview',before:{} as Record<string,string>,operations:[create('notes/one.txt','a'.repeat(140000)),create('notes/two.txt','b'.repeat(140000))]},
  {id:'combined-before-and-after-exceed-preview',before:{'notes/changed.txt':'a'.repeat(133120)},operations:[write('notes/changed.txt','b'.repeat(133120))]},
  {id:'json-escaped-text-exceeds-preview',before:{},operations:[create('notes/escaped.txt','\t'.repeat(140000))]},
  {id:'sixteen-small-files-exceed-aggregate-preview',before:{},operations:Array.from({length:16},(_,i)=>create(`notes/small-${i}.txt`,'x'.repeat(20480)))},
];
const projects=specs.map(s=>{const root=join(out,s.id);cpSync(seed.root,root,{recursive:true});mkdirSync(join(root,'notes'));for(const[p,c]of Object.entries(s.before))writeFileSync(join(root,p),c);return{...s,root,fingerprint:workspaceFingerprint(root),proposal:{summary:s.id,operations:s.operations} as ChangeSetProposalInput};});
const boundaryProjects=baseline?[]:['ascii','unicode','escaped','binary'].map(kind=>{const root=join(out,`boundary-${kind}`);cpSync(seed.root,root,{recursive:true});mkdirSync(join(root,'notes'));return{kind,root,fingerprint:workspaceFingerprint(root)};});
const inputs=projects.flatMap(p=>[...Object.keys(seed.sourceHashes),...Object.keys(p.before)].map(f=>join(p.root,f)));
inputs.push(...boundaryProjects.flatMap(p=>Object.keys(seed.sourceHashes).map(f=>join(p.root,f))));
const deps=await build({entryPoints:[process.argv[1]!,'studio/workspace/compute-service-host.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const payload=join(out,'payloads.json');writeFileSync(payload,JSON.stringify(projects.map(p=>({id:p.id,proposal:p.proposal}))));
const preactor=join(out,'preactor.json');writeFileSync(preactor,JSON.stringify({actorsStarted:0,baseline,fixture:fixturePath,limitBytes:limit,measurement:'Actual JSON.stringify(files) UTF-8 bytes',projects:projects.map(p=>({id:p.id,fingerprint:p.fingerprint})),payloadSha256:hashFile(payload),qualification:'NOT_RUN',formalAdmission:false},null,2));
const observations:unknown[]=[];
function context(root:string,id:string){const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe')});const scratch=join(out,`${id}-scratch`);mkdirSync(scratch);const service=new StudioChangeSetService({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),previewDirectory:scratch,registry});return{registry,service,scratch};}
const cases=projects.map(p=>({id:p.id,async run(){const{registry,service,scratch}=context(p.root,p.id);const outcomes=[];try{
  for(const entry of ['direct','shared'] as const)try{const r=entry==='direct'?service.prepareProposal(p.proposal):await registry.prepareChangeSetProposal(p.proposal);outcomes.push({entry,status:'ACCEPTED',previewBytes:Buffer.byteLength(JSON.stringify(r.files)),files:r.files.length});}catch(reason){const e=reason as Error&{code?:string};outcomes.push({entry,status:'REJECTED',code:e.code,message:e.message});}
  observations.push({id:p.id,outcomes});assert.equal(workspaceFingerprint(p.root),p.fingerprint);assert.deepEqual(readdirSync(scratch),[]);const persisted=join(p.root,'.aigame/local/changes');assert(!existsSync(persisted)||readdirSync(persisted).length===0);
  for(const o of outcomes)assert.equal('code'in o?o.code:undefined,'CHANGESET_DIFF_BUDGET_EXCEEDED',JSON.stringify(o));
  return{outcomes,sourceWrites:0,persistedProposals:0,scratchCleaned:true};
}finally{registry.dispose();}}}));
for(const p of boundaryProjects)cases.push({id:p.kind==='binary'?'binary-keeps-original-hash-and-null-preview':`exact-preview-and-one-byte-over-${p.kind}`,async run(){const{registry,service,scratch}=context(p.root,p.kind);try{
  const path=`notes/exact-${p.kind}.txt`;
  const diff=(content:string):StudioFileDiff=>({path,beforeHash:null,afterHash:createHash('sha256').update(content).digest('hex'),beforeText:null,afterText:content});
  if(p.kind==='binary'){const content='\0'.repeat(300000);for(const entry of ['direct','shared'] as const){const proposal={summary:'Preserve binary hash/null review',operations:[create(path,content)]};const r=entry==='direct'?service.prepareProposal(proposal):await registry.prepareChangeSetProposal(proposal);assert.equal(r.files[0].afterText,null);assert.equal(r.files[0].afterHash,diff(content).afterHash);assert(Buffer.byteLength(JSON.stringify(r.files))<=limit);}assert.equal(workspaceFingerprint(p.root),p.fingerprint);assert.deepEqual(readdirSync(scratch),[]);return{outcomes:[],sourceWrites:0,persistedProposals:0,scratchCleaned:true,binaryHashPreserved:true,nullTextPreserved:true};}
  const available=limit-Buffer.byteLength(JSON.stringify([diff('')]));const unit=p.kind==='unicode'?'中':p.kind==='escaped'?'\t':'x',width=p.kind==='unicode'?3:p.kind==='escaped'?2:1;
  const content=unit.repeat(Math.floor(available/width))+'x'.repeat(available%width);assert.equal(Buffer.byteLength(JSON.stringify([diff(content)])),limit);
  for(const entry of ['direct','shared'] as const){const proposal={summary:'Exact aggregate preview',operations:[create(path,content)]};const r=entry==='direct'?service.prepareProposal(proposal):await registry.prepareChangeSetProposal(proposal);assert.equal(r.status,'awaitingApproval');assert.equal(Buffer.byteLength(JSON.stringify(r.files)),limit);assert.equal(r.files[0].afterText,content);
    const over={summary:'One byte over aggregate preview',operations:[create(path,content+'x')]};if(entry==='direct')assert.throws(()=>service.prepareProposal(over),{code:'CHANGESET_DIFF_BUDGET_EXCEEDED'});else await assert.rejects(()=>registry.prepareChangeSetProposal(over),{code:'CHANGESET_DIFF_BUDGET_EXCEEDED'});}
  assert.equal(workspaceFingerprint(p.root),p.fingerprint);assert.deepEqual(readdirSync(scratch),[]);const persisted=join(p.root,'.aigame/local/changes');assert(!existsSync(persisted)||readdirSync(persisted).length===0);
  return{outcomes:[],sourceWrites:0,persistedProposals:0,scratchCleaned:true,exactPreviewBytes:limit,overPreviewBytes:limit+1,textPreserved:true};
}finally{registry.dispose();}}});
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-01-changeset-diff',baseline?'BASELINE':'ACTUAL_AGGREGATE_DIFF_JSON_BYTES_AND_INCLUSIVE_BOUNDARIES',cases,[process.argv[1]!,fixturePath,preactor,payload,'docs/design/R17-CHANGESET-DIFF-CONTRACT-v1.json','docs/design/R17-DIFF-BASELINE-INPUT-CORRECTION-v2.json',...inputs,...Object.keys(deps.metafile!.inputs),...['kernelctl.exe','game-runtime.exe','ai-game-player.exe','studio-compute-guard.exe'].map(n=>resolve('target/debug',n))],()=>{const p=join(out,'observations.json');writeFileSync(p,JSON.stringify({observations,qualification:'NOT_RUN',formalAdmission:false},null,2));return[p];});
