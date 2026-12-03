import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {appendFileSync,copyFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {referenceMachine} from './reference-machine.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const profilePath='docs/testing/R17-HUMAN-QUERY-REPLAY-TAIL-v1.json',profile=readJson(profilePath);
const [preset,repetitionText]=process.argv.slice(2),repetition=Number(repetitionText);
assert(profile.presets.includes(preset));assert(profile.repetitions.includes(repetition));
assert.equal(profile.warmOperations,8);assert.equal(profile.measuredOperations,100);
assert.equal(readJson(profile.policy).identity,'engine-acceptance-policy/2');
assert.equal(profile.hotP95TargetMs,readJson(profile.contract).budget.warmSemanticOperationP95Ms);
const fixture=readJson(profile.fixture);assert.equal(fixture.version,'r17-neutral-authoring-source/5');
const base=resolve('artifacts/engine-functional/r17-human-query-replay-tail');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),root=join(out,'project');mkdirSync(root);
const seed=fixture.presets.find(s=>s.preset===preset),sourceInputs=[];
for(const[p,h]of Object.entries(seed.sourceHashes)){
 const source=join(seed.root,p);assert.equal(hashFile(source),h,p);sourceInputs.push(source);
 const target=join(root,p);mkdirSync(dirname(target),{recursive:true});copyFileSync(source,target);
}
const oracle=readJson(profile.oracle),oraclePath=Object.keys(oracle.artifactHashes).find(p=>p.endsWith('observations.json'));
assert.equal(hashFile(oraclePath),oracle.artifactHashes[oraclePath]);
const expected=readJson(oraclePath).find(r=>r.preset===preset&&r.first).first.hashes.map(h=>h.sha256);assert.equal(expected.length,24);
const recipe={version:'native-project-replay/1',seed:1701,ticks:24,inputs:Array.from({length:24},(_,tick)=>({tick,action:'input:neutral',phase:'value',value:tick%5})),expectedHashes:expected};
const replayFile=join(root,'replays/smoke.input.json');mkdirSync(dirname(replayFile),{recursive:true});writeFileSync(replayFile,JSON.stringify(recipe,null,2)+'\n');
const sourceFiles=[...new Set([...Object.keys(seed.sourceHashes),'replays/smoke.input.json'])];
const sourceHashes=()=>Object.fromEntries(sourceFiles.map(p=>[p,hashFile(join(root,p))]));
const before=sourceHashes(),selectedTypes=[...new Set(readJson(join(root,'scenes/main.game.json')).objects.flatMap(o=>o.components.map(c=>c.type)))].sort();
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const inputs=[...new Set([process.argv[1],profilePath,profile.policy,profile.contract,profile.fixture,profile.oracle,profile.referenceActor,oraclePath,process.execPath,
 'package-lock.json','node_modules/typescript/package.json','target/debug/kernelctl.exe','target/debug/game-runtime.exe','target/debug/ai-game-player.exe',
 'third-party/ai-game-sans-sc/AIGameSansSC.ttf',...sourceInputs,...sourceFiles.map(p=>join(root,p)),...Object.keys(deps.metafile.inputs)])];
const artifacts=[],samples=[],sessions=new Set(),sha=v=>createHash('sha256').update(v).digest('hex');
const put=(name,value)=>{const p=join(out,name);writeFileSync(p,JSON.stringify(value,null,2)+'\n');if(!artifacts.includes(p))artifacts.push(p);return p;};
const hardware=referenceMachine();
const preactor=put('preactor.json',{identity:profile.identity,entry:profile.entry,preset,repetition,pid:process.pid,root,hardware,versions:process.versions,
 before,expected,selectedTypes,hashes:Object.fromEntries(inputs.map(p=>[p,hashFile(p)])),qualification:'NOT_RUN',actorsStarted:0});
const transcript=join(out,'returns.jsonl');writeFileSync(transcript,'');artifacts.push(transcript);let totalBytes=0;
function groups(){return ['warm','measured'].flatMap(phase=>profile.commands.map(command=>{
 const rows=samples.filter(s=>s.phase===phase&&s.command===command),v=rows.map(s=>s.ms).toSorted((a,b)=>a-b),n=v.length,p95=v[Math.ceil(n*.95)-1];
 return {entry:profile.entry,preset,repetition,phase,command,n,p50:v[Math.ceil(n*.5)-1],p95,max:v.at(-1),exceedances:v.filter(ms=>ms>1000).length,
  completed:rows.filter(r=>r.status==='RETURNED').length,targetMs:1000,timingStatus:n!==(phase==='warm'?8:100)?'INCOMPLETE':p95<=1000?'WITHIN_TARGET':'EXCEEDS_TARGET'};
}));}
const flush=()=>put('samples.json',{samples,groups:groups(),distinctReplaySessions:[...sessions],transcriptBytes:totalBytes,qualification:'NOT_RUN'});
const gate=await runEngineGate('R17','r17-studio-ai-delivery/1','human-query-replay-tail','SELECTED_HUMAN_SOURCE_TAIL_NOT_FULL_QUALIFICATION',[{id:`${profile.entry}/${preset}/repetition-${repetition}`,async run(){
 const constructionStart=performance.now();
 const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
 put('construction.json',{constructionStart,constructionEnd:performance.now(),moduleLoading:'BEFORE_CONSTRUCTION_NOT_TIMED'});
 async function call(phase,command,index){
  const args=command==='runtime.run_replay'?{replay:'replays/smoke.input.json'}:{},startedAt=performance.now();
  let result,thrown;try{result=await registry.executeAsync(command,args);}catch(error){thrown=error;}
  const receivedAt=performance.now();
  const serialized=JSON.stringify(thrown?{error:String(thrown.stack??thrown)}:result);
  const row={phase,command,index,startedAt,receivedAt,ms:receivedAt-startedAt,status:thrown?'THREW':'RETURNED',returnSha256:sha(serialized),returnBytes:Buffer.byteLength(serialized)};
  samples.push(row);const line=JSON.stringify({...row,result:thrown?undefined:result,error:thrown?String(thrown.stack??thrown):undefined})+'\n';
  totalBytes+=Buffer.byteLength(line);assert(totalBytes<=64*1024*1024,'Full return transcript budget exceeded');appendFileSync(transcript,line);flush();
  if(thrown)throw thrown;assert.equal(result.command,command);assert.equal(result.changed,false);return result.data;
 }
 try{
  await call('cold','runtime.sdk.describe',0);let descriptor,components;
  for(const phase of ['warm','measured'])for(let index=0;index<(phase==='warm'?8:100);index++){
   const sdk=await call(phase,'runtime.sdk.describe',index);assert.equal(sdk.sdkVersion,'game-sdk/2');assert.equal(sdk.state,'selection-checked');assert.equal(sdk.qualification,'NOT_EVALUATED');descriptor??=sdk;assert.deepEqual(sdk,descriptor);
   const types=await call(phase,'component.types',index);assert(Array.isArray(types));for(const type of selectedTypes)assert(types.some(t=>t.type===type),type);components??=types;assert.deepEqual(types,components);
   const replay=await call(phase,'runtime.run_replay',index);assert.equal(replay.status,'completed');assert.equal(replay.passed,true);assert.equal(replay.comparison,'CHECKED');assert.equal(replay.tick,24);
   assert.deepEqual(replay.hashes.map(h=>h.sha256),expected);assert(replay.hashes.every(h=>h.matched===true));assert.equal(replay.fullHistoryRetained,0);assert(!sessions.has(replay.sessionId),'A new authoritative replay session is required');sessions.add(replay.sessionId);assert.deepEqual(sourceHashes(),before);
   if(phase==='warm'&&index===7||phase==='measured'&&(index+1)%25===0)console.log(JSON.stringify({preset,repetition,phase,completed:index+1}));
  }
  assert.equal(samples.length,325);assert.equal(sessions.size,108);assert(groups().every(g=>g.n===(g.phase==='warm'?8:100)));
  const afterHardware=referenceMachine();put('hardware-after.json',afterHardware);assert.equal(afterHardware.id,hardware.id);
  return {functional:'PASS',groups:groups(),completeReturns:325,independentReplays:108,checkedTicks:2592,sourceWrites:0,qualification:'NOT_RUN'};
 }finally{registry.dispose();flush();}
}}],[...inputs,preactor],()=>artifacts);
console.log(JSON.stringify({gate:join(gate.output,'result.json'),raw:out,preset,repetition,status:gate.report.status,timingGroups:groups().filter(g=>g.phase==='measured'),qualification:'NOT_RUN'}));
