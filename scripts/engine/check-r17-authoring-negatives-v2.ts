import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { DevelopmentPolicyService } from '../../studio/settings/development-policy-service.ts';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { r17Hash, r17Operations, r17Scene, type AuthoringPreset } from './r17-authoring-fixture-v2.ts';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';
import type { StudioChangeSet } from '../../studio/contracts/commands/changesets.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const fixturePath=process.argv[2];assert(fixturePath,'Pass frozen R17 fixture.json');
const baseline=process.argv.includes('--baseline');
const fixture=readJson<any>(fixturePath);assert.equal(fixture.identity,'neutral-authoring-journey-v1');
const base=resolve('artifacts/engine-functional/r17-authoring-negatives');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-'));const rows:any[]=[];
const deps=await build({entryPoints:[process.argv[1]!, 'studio/server/engine-mcp-server.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
for(const s of fixture.presets){ for(const [p,h]of Object.entries(s.sourceHashes))assert.equal(hashFile(join(s.root,p)),h); const m=readJson<any>(join(s.root,'scripts/runtime.json')); assert.equal(m.version,'game-project/10'); assert.equal(m.seed,1701); }
function open(preset:AuthoringPreset,name:string){const seed=fixture.presets.find((p:any)=>p.preset===preset);const root=join(out,preset,name);cpSync(seed.root,root,{recursive:true});const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe')});const policy=new DevelopmentPolicyService(join(out,'host-policy'));const changes=new StudioChangeSetService({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),registry,authorizeProjectChange:c=>policy.authorizeChange(root,c)});return{root,registry,policy,changes};}
const err=(e:any)=>({code:e?.code??e?.name??'ERROR',message:String(e?.message??e)});
const audit=(root:string)=>{const p=join(root,'.aigame/audit.jsonl');return existsSync(p)?readFileSync(p,'utf8').split('\n').filter(Boolean).map(l=>JSON.parse(l)):[];};
async function attempt(label:string,preset:string,fn:()=>unknown){try{const detail=await fn();rows.push({label,preset,status:'PASS',detail});}catch(e){rows.push({label,preset,status:'FAIL',error:err(e)});if(!baseline)throw e;}}
const write=(root:string,path:string,value:unknown)=>({command:'project.file.write',input:{path,baseHash:r17Hash(readFileSync(join(root,path))),content:JSON.stringify(value,null,2)+'\n'}});
const rejection=(s:ReturnType<typeof open>,p:StudioChangeSet,before:string,code:string,fn:()=>unknown)=>{
  const path=join(s.root,'.aigame/local/changes',p.id.replace(':','_')+'.json'),record=readFileSync(path,'utf8');
  assert.throws(fn,(e:any)=>e?.code===code);assert.equal(workspaceFingerprint(s.root),before);assert.equal(readFileSync(path,'utf8'),record);
  const events=audit(s.root).filter(e=>e.action==='changeset.apply-validation'&&e.changeId===p.id);assert.equal(events.length,1);assert.equal(events[0].errorCode,code);return{code,sourceWrites:0,audit:events};
};

const result=await runEngineGate('R17','r17-studio-ai-delivery/1','P88-01-negatives',baseline?'BASELINE':'CURRENT_INDEPENDENT_CONSTRUCTION_SOURCE_NEGATIVES_NOT_FORMAL_R17_ACCEPTANCE',[
 {id:'P88-01-C2',async run(){
   for(const preset of ['2d','3d','mixed'] as const){
     await attempt('unapproved-and-expired-host-grant',preset,async()=>{const s=open(preset,'permissions');try{const op=r17Operations(s.root,preset,0)[7]!;const p=await s.changes.propose({summary:'Unapproved',operations:[op]});const before=workspaceFingerprint(s.root);const unapproved=rejection(s,p,before,'CHANGESET_APPROVAL_REQUIRED',()=>s.changes.apply(p.id));s.policy.update(s.root,'project-auto',0);const q=await s.changes.propose({summary:'Expiring',operations:[op]});s.changes.approveByProjectPolicy(q.id,q.proposalHash);s.policy.update(s.root,'manual',1);const expired=rejection(s,q,before,'CHANGESET_POLICY_EXPIRED',()=>s.changes.apply(q.id));return{unapproved,expired};}finally{s.registry.dispose();}});
     await attempt('stale-source-preserves-human-edit',preset,async()=>{const s=open(preset,'stale'),client=nativeMcpClient(s.root);try{const op=r17Operations(s.root,preset,0)[7]!;const p=await client.call<StudioChangeSet>('change.propose',{summary:'Stale',operations:[op]});s.registry.execute(op.command,{...op.input,data:{volume:.625}});const before=workspaceFingerprint(s.root);const r=await client.call<any>('change.apply',{id:p.id,proposalHash:p.proposalHash},true);assert.equal(r.code,'CHANGESET_BASE_CHANGED');assert.equal(workspaceFingerprint(s.root),before);const events=audit(s.root).filter(e=>e.action==='changeset.apply-validation'&&e.changeId===p.id);assert.equal(events.length,1);return{code:r.code,sourceWrites:0,audit:events};}finally{s.registry.dispose();await client.close();}});
     for(const mode of ['unknown-backend','unknown-version','invalid-reference','unsupported-navigation'] as const){
       if(mode==='unsupported-navigation'&&preset!=='2d')continue;
       await attempt(mode,preset,async()=>{const h=open(preset,mode+'-human'),a=open(preset,mode+'-ai');try{
         let op:ReturnType<typeof r17Operations>[number];
         if(mode==='invalid-reference')op={command:'scene.component.update',input:{scene:r17Scene,objectId:'fixture:paint',componentId:preset==='2d'?'fixture:shape':'fixture:material',data:preset==='2d'?{shape:'unregistered-shape'}:{texture:'image:missing'}}};
         else{const p='scripts/runtime.json',m=JSON.parse(readFileSync(join(h.root,p),'utf8'));if(mode==='unknown-backend')m.rendering={version:'unregistered-renderer/1'};if(mode==='unknown-version')m.version='game-project/99';if(mode==='unsupported-navigation')m.navigation={version:'native-scene-navigation/1',source:'assets/navigation/neutral.nav.json'};op=write(h.root,p,m);}
         const beforeH=workspaceFingerprint(h.root),beforeA=workspaceFingerprint(a.root);let humanError:any,aiError:any;
         try{h.registry.execute(op.command,op.input);}catch(e){humanError=err(e);}
         try{await a.changes.propose({summary:mode,operations:[op]});}catch(e){aiError=err(e);}
         const raw={command:op,beforeH,beforeA,afterH:workspaceFingerprint(h.root),afterA:workspaceFingerprint(a.root),humanError,aiError};rows.push({label:mode+'-raw',preset,status:humanError&&aiError&&raw.afterH===beforeH&&raw.afterA===beforeA?'PASS':'FAIL',detail:raw});
         assert(humanError&&aiError,'Both ordinary human commit and AI preflight must reject');assert.equal(raw.afterH,beforeH);assert.equal(raw.afterA,beforeA);return raw;
       }finally{h.registry.dispose();a.registry.dispose();}});
     }
     await attempt('cancel-and-project-switch-expire-prepared-proposal',preset,async()=>{const s=open(preset,'cancel');try{
       const op=r17Operations(s.root,preset,0)[7]!,before=workspaceFingerprint(s.root),controller=new AbortController();controller.abort();const start=performance.now();await assert.rejects(s.changes.propose({summary:'Cancel',operations:[op]},{signal:controller.signal}));assert(performance.now()-start<=2000);assert.equal(s.changes.list().length,0);assert.equal(workspaceFingerprint(s.root),before);
       const prepared=await s.changes.prepareProposalAsync({summary:'Switch',operations:[op]});s.registry.dispose();assert.throws(()=>s.changes.persistPreparedProposal(prepared));assert.equal(s.changes.list().length,0);assert.equal(workspaceFingerprint(s.root),before);return{cancellationMs:performance.now()-start,preparedWrites:0};
     }finally{s.registry.dispose();}});
   }
   return{controls:rows.filter(r=>!r.label.endsWith('-raw')).length,failures:rows.filter(r=>r.status==='FAIL'),scope:'SOURCE_REJECTION_AND_LIFETIME_NOT_SOLVER_OR_IO'};
 }},
 {id:'P88-01-C3',async run(){
   for(const preset of ['2d','3d','mixed'] as const)await attempt('inverse-preserves-unrelated-and-conflicts-with-owned-external-edit',preset,async()=>{
     const s=open(preset,'inverse'),client=nativeMcpClient(s.root);try{const sceneBefore=readFileSync(join(s.root,r17Scene));const p=await client.call<StudioChangeSet>('change.propose',{summary:'Inverse test',operations:[r17Operations(s.root,preset,0)[7]!]});await client.call('change.apply',{id:p.id,proposalHash:p.proposalHash});s.registry.execute('project.file.create',{path:'docs/local-rule.txt',content:'Preserve local rule\n'});const inverse=await client.call<StudioChangeSet>('change.propose_rollback',{id:p.id,expectedProposalHash:p.proposalHash,summary:'Owned source inverse'});await client.call('change.apply',{id:inverse.id,proposalHash:inverse.proposalHash});assert(readFileSync(join(s.root,r17Scene)).equals(sceneBefore));assert.equal(readFileSync(join(s.root,'docs/local-rule.txt'),'utf8'),'Preserve local rule\n');
       const q=await client.call<StudioChangeSet>('change.propose',{summary:'External conflict',operations:[r17Operations(s.root,preset,0)[7]!]});await client.call('change.apply',{id:q.id,proposalHash:q.proposalHash});s.registry.execute('scene.component.update',{scene:r17Scene,objectId:'fixture:audio',componentId:'fixture:audio-bus',data:{volume:.625}});const before=workspaceFingerprint(s.root);const conflict=await client.call<any>('change.propose_rollback',{id:q.id,expectedProposalHash:q.proposalHash,summary:'Conflicting inverse'},true);assert(conflict.code);assert.equal(workspaceFingerprint(s.root),before);
       const manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(out,'reopen-manager'),engineVersion:'0.4.0-preview.1'});try{manager.openProject(s.root);manager.closeProject();assert.equal(readFileSync(join(s.root,'docs/local-rule.txt'),'utf8'),'Preserve local rule\n');}finally{manager.closeProject();}
       return{ownedSourceBytesRestored:true,unrelatedFilePreserved:true,externalConflict:conflict.code,reopenPreserved:true,partialCommitRecovery:'NOT_RUN',templateReinitialization:'NOT_RUN'};
     }finally{s.registry.dispose();await client.close();}
   });
   return{inverseControls:3,partialCommitRecovery:'NOT_RUN',templateReinitialization:'NOT_RUN',fullCaseStatus:'INCOMPLETE'};
 }},
],[fixturePath,process.argv[1]!,...Object.keys(deps.metafile!.inputs),'target/debug/kernelctl.exe','target/debug/game-runtime.exe','target/debug/ai-game-player.exe','third-party/ai-game-sans-sc/AIGameSansSC.ttf',...fixture.presets.flatMap((s:any)=>Object.keys(s.sourceHashes).map(p=>join(s.root,p)))],()=>{const p=join(out,'observations.json');writeFileSync(p,JSON.stringify(rows,null,2)+'\n');return[p];});
const summary={identity:'r17-negative-baseline/1',scope:baseline?'BASELINE_RECORDING_ONLY':'CONSTRUCTION_CONTROLS_ONLY',report:join(result.output,'result.json'),controls:rows.filter(r=>!r.label.endsWith('-raw')),functionalFailures:rows.filter(r=>r.status==='FAIL'),fullCases:[{id:'P88-01-C2',status:rows.filter(r=>r.status==='FAIL').length?'FAIL':'PASS'},{id:'P88-01-C3',status:'NOT_RUN_PARTIAL_SOURCE_INVERSE_ONLY'}],formalAdmission:false};
writeFileSync(join(out,'summary.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify({out,report:summary.report,failures:summary.functionalFailures.length,formalAdmission:false}));
