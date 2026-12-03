import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import type { StudioChangeSet } from '../../studio/contracts/commands/changesets.ts';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { createR17AuthoringFixture, r17Operations, r17Presets, r17Scene, r17SourceFiles } from './r17-authoring-fixture-v5.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const launchPath = process.argv[3]; assert(launchPath, 'Pass frozen private ordinary bundled launch');
const launch = readJson<any>(launchPath); assert.equal(launch.version, 'r17-bundled-authoring-launch/1');
for (const [path, hash] of Object.entries(launch.hashes)) assert.equal(hashFile(path), hash);
const bundledClient = (root: string) => nativeMcpClient(root, undefined, process.execPath, { command: process.execPath, args: [launch.server, '--project', root], env: launch.env });
const contractPath = 'docs/design/R17-AUTHORING-CONTRACT-v1.json';
const contract = readJson<any>(contractPath);
const prerequisite = 'artifacts/engine-functional/R17/P87-01/run-k8aAfv/result.json';
assert.equal(readJson<any>(prerequisite).cases.filter((c: any) => c.status === 'PASS').length, 4);
const base = resolve('artifacts/engine-functional/r17-bundled-authoring-parity');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'prepared-'));
const frozenFixturePath=process.argv[2]; assert(frozenFixturePath,'Pass admitted frozen R17 source/5 fixture'); const frozenFixture=readJson<any>(frozenFixturePath); assert.equal(frozenFixture.version,'r17-neutral-authoring-source/5');
const seeds: Array<{ root: string; preset: '2d' | '3d' | 'mixed'; files: string[] }> = frozenFixture.presets.map((p:any)=>({root:p.root,preset:p.preset as '2d'|'3d'|'mixed',files:Object.keys(p.sourceHashes).map(f=>join(p.root,f))})); for(const p of frozenFixture.presets)for(const [f,h]of Object.entries(p.sourceHashes))assert.equal(hashFile(join(p.root,f)),h);
const put = (name: string, value: unknown) => { const path = join(out, name); writeFileSync(path, JSON.stringify(value, null, 2) + '\n'); return path; };
const compiler = await build({entryPoints:[process.argv[1]!, 'studio/server/engine-mcp-server.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const frozenInputs = seeds.map(s => {
  const shadow = join(out, 'input-resolution', s.preset); cpSync(s.root, shadow, {recursive:true});
  const cycles = [0,1,2].map(cycle => {
    const operations = r17Operations(shadow,s.preset,cycle);
    for(const op of operations) if(op.command==='project.file.write') writeFileSync(join(shadow,String(op.input.path)),String(op.input.content));
    return {cycle:cycle+1,operations};
  });
  return {preset:s.preset,cycles};
});
const fixture = put('fixture.json',{identity:contract.fixture.id,version:frozenFixture.version,parameters:contract.fixture,qualification:'NOT_RUN',presets:seeds.map(s=>({preset:s.preset,root:s.root,sourceHashes:Object.fromEntries(s.files.map(p=>[relative(s.root,p).replaceAll('\\','/'),hashFile(p)])),sourceBytes:s.files.reduce((n,p)=>n+readFileSync(p).length,0),sourceFiles:s.files.length})),inputs:frozenInputs});
const sources=[...new Set([process.argv[1]!,contractPath,prerequisite,frozenFixturePath,launchPath,...launch.files,...Object.keys(launch.sources),'target/debug/ai-game-player.exe','third-party/ai-game-sans-sc/AIGameSansSC.ttf',...Object.keys(compiler.metafile!.inputs),...nativeRuntimeEvidenceSources(),'target/debug/kernelctl.exe','target/debug/game-runtime.exe',...seeds.flatMap(s=>s.files),fixture])].sort();
const preactor=put('preactor.json',{identity:'r17-baseline-preactor/1',sources:Object.fromEntries(sources.map(p=>[p,hashFile(p)])),fixedWarmOperations:8,measuredOperationsPerPreset:24,journeyCycles:3,hardware:{cpu:cpus()[0]?.model,logicalCpus:cpus().length,totalMemoryBytes:totalmem(),platform:platform(),osRelease:release(),node:process.version},budget:contract.budget,actorsStarted:0});
const rows:any[]=[];
const book=contract.caseParameters.map((c:any)=>({id:c.id,task:c.task,scenario:c.scenario,expected:c.expected,status:'NOT_RUN',location:null,scope:'INDEPENDENT_CONSTRUCTION_ONLY',formalAdmission:false}));
for(const c of readJson<any>(prerequisite).cases)Object.assign(book.find((b:any)=>b.id===c.id),{status:c.status,location:prerequisite,scope:'CONTRACT_ONLY'});
const setCase=(id:string,status:string,location:unknown,extra:unknown={})=>Object.assign(book.find((b:any)=>b.id===id),{status,location,...extra as object});
const error=(e:any)=>({code:e?.code??e?.name??'ERROR',message:String(e?.message??e),stack:String(e?.stack??e)});
const audits=(root:string)=>{const p=join(root,'.aigame/audit.jsonl');return existsSync(p)?readFileSync(p,'utf8').split('\n').filter(Boolean).map(s=>JSON.parse(s)):[];};
const open=(seed:typeof seeds[number],name:string)=>{
  const root=join(out,'actors',seed.preset,name);cpSync(seed.root,root,{recursive:true});
  const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe')});
  const changes=new StudioChangeSetService({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),registry});
  return {root,registry,changes};
};
const samples:any[]=[];
const measured=async(label:Record<string,unknown>,fn:()=>unknown)=>{
  const start=performance.now(),cpu=process.cpuUsage(),memoryBefore=process.memoryUsage();
  try {const result=await fn();samples.push({...label,ms:performance.now()-start,cpu:process.cpuUsage(cpu),memoryBefore,memoryAfter:process.memoryUsage(),status:'PASS'});return result;}
  catch(e){samples.push({...label,ms:performance.now()-start,cpu:process.cpuUsage(cpu),memoryBefore,memoryAfter:process.memoryUsage(),status:'FAIL',error:error(e)});throw e;}
};

const result=await runEngineGate('R17','r17-studio-ai-delivery/1','P88-01-bundled-source-parity','CURRENT_ORDINARY_BUNDLED_BRANCH_AUTHORING_PARITY_AND_RAW_CONTROL_NOT_INSTALLED_OR_FORMAL_ACCEPTANCE',[
 {id:'fixture-control',run(){
   const f=readJson<any>(fixture);assert.deepEqual(f.parameters,contract.fixture);
   assert.equal(f.presets.length,3); for (const p of f.presets) { const m=readJson<any>(join(p.root,'scripts/runtime.json')); assert.equal(m.version,contract.fixtureContentVersion); assert.equal(m.seed,1701); assert.equal(m.animation.version,'native-scene-animation/1'); assert.equal(m.audio.version,'native-scene-audio/2'); assert.equal(m.ui.version,'native-ui-catalog/5'); }assert(f.presets.every((p:any)=>p.sourceBytes<=contract.budget.projectSourceBytes&&p.sourceFiles<=contract.budget.projectSourceFiles));
   for(const p of f.inputs){assert.equal(p.cycles.length,3);assert(p.cycles.every((c:any)=>c.operations.length===8));}
   return {fixture,fixtureSha256:hashFile(fixture),semanticInputs:72,sourceFrozenBeforeActors:true};
 }},
 {id:'P88-01-C1',async run(){
   for(const seed of seeds){
     const human=open(seed,'human'),ai=open(seed,'ai'),client=bundledClient(ai.root);
     try {
       const tools=(await client.listTools()).tools.map(t=>t.name);rows.push({kind:'discovery',preset:seed.preset,tools,description:human.registry.execute('runtime.sdk.describe').data,components:human.registry.execute('component.types').data});
       // Eight fixed warm operations per path use separate owned sources and never change measured inputs.
       const warm=open(seed,'warm-human'),warmAi=open(seed,'warm-ai'),warmClient=bundledClient(warmAi.root);
       try{
         await warmClient.listTools();
         for(const [slot,op] of r17Operations(warm.root,seed.preset,0).entries()){
           for(const path of ['human','ai'] as const){
             try {await measured({preset:seed.preset,path,phase:'warm',slot:slot+1},async()=>{if(path==='human')return warm.registry.execute(op.command,op.input);const p=await warmClient.call<StudioChangeSet>('change.propose',{summary:'R17 fixed warm',operations:[op]});return warmClient.call('change.apply',{id:p.id,proposalHash:p.proposalHash});});}catch(e){rows.push({kind:'warm-failure',preset:seed.preset,path,slot:slot+1,error:error(e)});}
           }
         }
       }finally{warm.registry.dispose();warmAi.registry.dispose();await warmClient.close();}
       for(let cycle=0;cycle<3;cycle++){
         const operations=r17Operations(human.root,seed.preset,cycle);
         for(const [slot,op] of operations.entries()){
           const row:any={kind:'semantic-parity',preset:seed.preset,cycle:cycle+1,slot:slot+1,input:op,before:{human:workspaceFingerprint(human.root),ai:workspaceFingerprint(ai.root)},status:'NOT_RUN'};
           for(const path of ['human','ai'] as const){
             try {await measured({preset:seed.preset,path,phase:'measured',cycle:cycle+1,slot:slot+1},async()=>{
               if(path==='human')return human.registry.execute(op.command,op.input);
               const before=workspaceFingerprint(ai.root);const p=await client.call<StudioChangeSet>('change.propose',{summary:'R17 neutral change',operations:[op]});
               assert.equal(workspaceFingerprint(ai.root),before,'AI preview wrote source');assert.equal(p.status,'awaitingApproval');
               const applied=await client.call<StudioChangeSet>('change.apply',{id:p.id,proposalHash:p.proposalHash});assert.equal(applied.status,'applied');
               const a=audits(ai.root).filter(e=>e.action==='changeset.apply'&&e.changeId===p.id);assert.equal(a.length,1);assert.equal(a[0].approvalAuthority.kind,'codex');
               row.proposal={id:p.id,hash:p.proposalHash};return applied;
             });row[path]={status:'PASS'};}catch(e){row[path]={status:'FAIL',error:error(e)};}
           }
           row.after={human:workspaceFingerprint(human.root),ai:workspaceFingerprint(ai.root)};
           row.status=row.human.status==='PASS'&&row.ai.status==='PASS'&&row.after.human===row.after.ai&&row.after.human!==row.before.human?'PASS':'FAIL';
           rows.push(row);
         }
       }
       try{const definition=prepareNativeProjectDefinition(human.root);rows.push({kind:'compiler-admission',preset:seed.preset,status:'PASS',counts:{components:definition.command.components.length,physics:definition.command.physics?.world.bodies.length,animation:definition.command.animation?.bindings.length,audio:definition.command.audio?.voices.length}});}catch(e){rows.push({kind:'compiler-admission',preset:seed.preset,status:'FAIL',error:error(e)});}
     }catch(e){rows.push({kind:'actor-setup',preset:seed.preset,status:'FAIL',error:error(e)});}finally{human.registry.dispose();ai.registry.dispose();await client.close();}
   }
   const parity=rows.filter(r=>r.kind==='semantic-parity');
   setCase('P88-01-C1',parity.length===72&&parity.every(r=>r.status==='PASS')?'PASS':'FAIL',join(out,'observations.json'),{scope:'AUTHORING_SOURCE_PARITY_ONLY',executed:parity.length,failed:parity.filter(r=>r.status==='FAIL').length});
   // Every planned case receives a status; integration/windows/device cases remain honestly unexecuted.
   assert.equal(parity.length,72); assert.equal(parity.filter(r=>r.status==='FAIL').length,0); assert.equal(rows.filter(r=>r.kind==='compiler-admission'&&r.status==='PASS').length,3); assert.equal(rows.filter(r=>r.kind==='warm-failure').length,0);
   const setupFailures=rows.filter(r=>r.kind==='actor-setup');
   assert(parity.length===72||setupFailures.length>0,'No silent missing actors');
   return {observations:rows.length,semanticChanges:parity.length,failures:parity.filter(r=>r.status==='FAIL').length,setupFailures};
 }},
 {id:'raw-control-measurement',run(){
   assert(samples.length>0);assert(samples.every(s=>Number.isFinite(s.ms)&&s.ms>=0&&Number.isFinite(s.cpu.user)&&s.memoryAfter.rss>0));
   const measuredSamples=samples.filter(s=>s.phase==='measured');
   const evidence=put('raw-samples.json',{version:'r17-control-samples/1',executionPath:'ORDINARY_BUNDLED_JS_BRANCH',launch:launchPath,launchSha256:hashFile(launchPath),samples,controlProcess:process.pid,childProcessRss:'NOT_RUN',equivalence:'Actual human and MCP commands on byte-identical source clones; selected field outputs checked with no counters changing input/state.',wholeRuntimeTickCost:'NOT_RUN',queueDepth:'NOT_RUN',fullHistoryWithoutConsumer:'NOT_RUN'});
   return {raw:evidence,samples:samples.length,measuredSamples:measuredSamples.length,scope:'CONTROL_PARENT_RAW_NOT_FULL_PERFORMANCE_QUALIFICATION'};
 }},
 {id:'fixed-inputs-and-budget',run(){
   const before=readJson<any>(preactor);assert.equal(before.actorsStarted,0);assert.deepEqual(before.budget,contract.budget);
   for(const [p,h] of Object.entries(before.sources))assert.equal(hashFile(p),h,p);
   return {preactor,hardware:before.hardware,budget:before.budget,sourceBindings:Object.keys(before.sources).length,budgetChanged:false};
 }},
], [...sources,preactor],()=>{
 const observations=put('observations.json',rows);
 for(const id of ['P87-02-C1','P87-02-C2','P87-02-C3','P87-02-C4'])setCase(id,'PENDING_BASELINE_REPORT',observations);
 return [fixture,preactor,observations,put('casebook-before-finalization.json',book),join(out,'raw-samples.json')].filter(existsSync);
});
for(const c of result.report.cases)if(c.id==='P88-01-C1')setCase(c.id,c.status,join(result.output,'result.json'),{scope:'CURRENT_AUTHORING_SOURCE_PARITY_ONLY'});
put('casebook.json',{identity:'r17-current-source-parity-support/1',contract:contractPath,fixture,gate:join(result.output,'result.json'),cases:book,failures:rows.filter(r=>r.status==='FAIL'),formalAdmission:false,qualification:'NOT_RUN',implementationAllowed:result.report.status==='PASS'});
console.log(JSON.stringify({prepared:out,result:result.output,currentSourceParity:result.report.status,authoring:book.find((c:any)=>c.id==='P88-01-C1'),formalAdmission:false}));
