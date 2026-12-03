import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {appendFileSync,copyFileSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {build} from 'esbuild';
import {WorkspaceCommandCostObserver} from '../../studio/workspace/workspace-command-cost.ts';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {r17Operations,r17Scene,r17SourceFiles} from './r17-authoring-fixture-v5.ts';
import {referenceMachine} from './reference-machine.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const profilePath='docs/testing/R17-WORKSPACE-PHASE-OBSERVER-PAIR-v1.json',profile=readJson(profilePath);
const[preset,repetitionText,mode]=process.argv.slice(2),repetition=Number(repetitionText);
assert(profile.modes.includes(mode));assert(profile.presets.includes(preset));assert(profile.repetitions.includes(repetition));
assert.equal(profile.warmCycles,8);assert.equal(profile.measuredCycles,100);assert.equal(profile.operationsPerCycle,8);
assert.equal(profile.hotP95TargetMs,readJson(profile.contract).budget.warmSemanticOperationP95Ms);
assert.equal(readJson(profile.policy).identity,'engine-acceptance-policy/2');
const fixture=readJson(profile.fixture);assert.equal(fixture.version,'r17-neutral-authoring-source/5');
const base=resolve('artifacts/engine-functional/r17-workspace-phase-observer-pair');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),root=join(out,'project');mkdirSync(root);
const seed=fixture.presets.find(s=>s.preset===preset),seedInputs=[];
for(const[p,h]of Object.entries(seed.sourceHashes)){const source=join(seed.root,p);assert.equal(hashFile(source),h,p);seedInputs.push(source);const target=join(root,p);mkdirSync(dirname(target),{recursive:true});copyFileSync(source,target);}
const files=()=>Object.fromEntries(r17SourceFiles(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)]));
const original=files();assert.deepEqual(original,Object.fromEntries(Object.entries(seed.sourceHashes).sort(([a],[b])=>a.localeCompare(b))) );
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const inputs=[...new Set([process.argv[1],profilePath,profile.policy,profile.contract,profile.fixture,profile.operationSource,profile.referenceProfile,profile.phaseContract,process.execPath,
 'package-lock.json','node_modules/typescript/lib/typescript.js','node_modules/typescript/package.json','target/debug/kernelctl.exe','target/debug/game-runtime.exe','target/debug/ai-game-player.exe',
 'third-party/ai-game-sans-sc/AIGameSansSC.ttf',...seedInputs,...Object.keys(deps.metafile.inputs)])];
const artifacts=[],samples=[],transitions=[],batches=[],sha=v=>createHash('sha256').update(v).digest('hex');
const put=(name,value)=>{const p=join(out,name);writeFileSync(p,JSON.stringify(value,null,2)+'\n');if(!artifacts.includes(p))artifacts.push(p);return p;};
const hardware=referenceMachine(),preactor=put('preactor.json',{identity:profile.identity,preset,repetition,mode,entry:profile.entry,pid:process.pid,root,original,hardware,versions:process.versions,
 hashes:Object.fromEntries(inputs.map(p=>[p,hashFile(p)])),actorsStarted:0,qualification:'NOT_RUN'});
const transcript=join(out,'returns.jsonl');writeFileSync(transcript,'');artifacts.push(transcript);let transcriptBytes=0;
function groups(){return ['warm','measured'].flatMap(phase=>profile.slots.flatMap((slot,slotIndex)=>['query','forward','undo'].map(kind=>{
 const rows=samples.filter(r=>r.phase===phase&&r.slot===slotIndex&&r.kind===kind),v=rows.map(r=>r.ms).toSorted((a,b)=>a-b),n=v.length,p95=v[Math.ceil(n*.95)-1];
 return {preset,repetition,mode,entry:profile.entry,phase,slot:slotIndex,slotName:slot,kind,n,p50:v[Math.ceil(n*.5)-1],p95,max:v.at(-1),exceedances:v.filter(x=>x>1000).length,
 completeReturns:rows.filter(r=>r.status==='RETURNED').length,targetMs:1000,timingStatus:n!==(phase==='warm'?8:100)?'INCOMPLETE':p95<=1000?'WITHIN_TARGET':'EXCEEDS_TARGET'};
})));}
const flush=()=>put('samples.json',{samples,groups:groups(),transitions,batches,transcriptBytes,qualification:'NOT_RUN'});
const gate=await runEngineGate('R17','r17-studio-ai-delivery/1','workspace-phase-observer-pair','SELECTED_DIAGNOSTIC_USE_COMPARISON',[{id:`${preset}/repetition-${repetition}/${mode}`,async run(){
 const start=performance.now(),registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
 put('construction.json',{startedAt:start,receivedAt:performance.now(),moduleLoading:'BEFORE_CONSTRUCTION_NOT_TIMED'});
 async function call(label,command,input){
  const startedAt=performance.now();let result,error,cost=null;
  try{if(command==='readText')result=registry.readText(input.path);else if(mode==='on'){const observer=new WorkspaceCommandCostObserver('workspace-command-cost/1');try{result=await observer.run(command,()=>registry.executeAsync(command,input));}finally{cost=observer.snapshot();}}else result=await registry.executeAsync(command,input);}catch(e){error=e;}
  const receivedAt=performance.now(),serialized=JSON.stringify(error?{error:String(error.stack??error)}:result);
  const row={...label,command,input,cost,startedAt,receivedAt,ms:receivedAt-startedAt,status:error?'THREW':'RETURNED',returnSha256:sha(serialized),returnBytes:Buffer.byteLength(serialized)};
  samples.push(row);const line=JSON.stringify({...row,result:error?undefined:result,error:error?String(error.stack??error):undefined})+'\n';transcriptBytes+=Buffer.byteLength(line);
  assert(transcriptBytes<=profile.limits.transcriptBytesPerCell,'Complete return transcript budget');appendFileSync(transcript,line);if(error){flush();throw error;}if(mode==='on'&&command!=='readText'){assert.equal(cost.state,'SUCCEEDED');assert.equal(cost.complete,true);assert.equal(cost.command,command);}else assert.equal(cost,null);return result;
 }
 try{
  for(const phase of ['warm','measured']){
   let completed=0,batch=0;const count=phase==='warm'?8:100;
   while(completed<count){
    batch++;const stack=[];
    for(let cycle=0;cycle<3&&completed<count;cycle++){
     const operations=r17Operations(root,preset,cycle);assert.equal(operations.length,8);
     for(const[slot,op]of operations.entries()){
      const label={phase,batch,cycle,ordinal:completed,slot},before=files(),scene=readJson(join(root,r17Scene));
      const query=await call({...label,kind:'query'},'readText',{path:r17Scene});assert.equal(query.path,r17Scene);assert.equal(query.source,readFileSync(join(root,r17Scene),'utf8'));assert.equal(query.hash,before[r17Scene]);
      const target=op.command==='prefab.create'?op.input.path:op.command==='project.file.write'?op.input.path:r17Scene;
      const beforeText=Object.hasOwn(before,target)?readFileSync(join(root,target),'utf8'):null;
      const result=await call({...label,kind:'forward'},op.command,op.input);assert.equal(result.command,op.command);assert.equal(result.changed,true);
      const after=files(),changed=[...new Set([...Object.keys(before),...Object.keys(after)])].filter(p=>before[p]!==after[p]);assert.deepEqual(changed,[target]);
      const afterText=readFileSync(join(root,target),'utf8');
      if(op.command==='scene.component.update'){
       const expected=structuredClone(scene),component=expected.objects.find(o=>o.id===op.input.objectId).components.find(c=>c.id===op.input.componentId);component.data={...component.data,...op.input.data};assert.deepEqual(JSON.parse(afterText),expected);
      }else if(op.command==='project.file.write'){assert.equal(sha(beforeText),op.input.baseHash);assert.equal(afterText,op.input.content);}
      else{assert.equal(beforeText,null);assert.deepEqual(JSON.parse(afterText),{schemaVersion:'2.0.0-alpha.1',id:scene.id.split(':')[0]+':prefab/neutral',name:'Neutral',objects:[scene.objects.find(o=>o.id==='fixture:root')],rootObjectIds:['fixture:root']});}
      const transition={...label,command:op.command,input:op.input,target,before,after,beforeText,afterText};transitions.push(transition);stack.push(transition);
     }
     completed++;
    }
    for(const forward of stack.toReversed()){
     assert.deepEqual(files(),forward.after);const result=await call({...forward,kind:'undo',before:undefined,after:undefined,beforeText:undefined,afterText:undefined},'history.undo',{});
     assert.equal(result.command,'history.undo');assert.equal(result.changed,true);assert.deepEqual(files(),forward.before);
    }
    assert.deepEqual(files(),original);batches.push({phase,batch,completed,forwardCount:stack.length,undoCount:stack.length,restored:files()});flush();
    if(phase==='warm'||completed%15===0||completed===100)console.log(JSON.stringify({preset,repetition,phase,completed,batches:batch}));
   }
  }
  assert.equal(transitions.length,864);assert.equal(samples.length,2592);assert(groups().every(g=>g.n===(g.phase==='warm'?8:100)&&g.completeReturns===g.n));
  const after=referenceMachine();put('hardware-after.json',after);assert.equal(after.id,hardware.id);assert.deepEqual(files(),original);
  return {functional:'PASS',forward:864,undo:864,queries:864,perMeasuredSlot:100,groups:groups(),sourceRestored:true,qualification:'NOT_RUN'};
 }finally{registry.dispose();flush();}
}}],[...inputs,preactor],()=>artifacts);
console.log(JSON.stringify({gate:join(gate.output,'result.json'),raw:out,preset,repetition,mode,status:gate.report.status,timingGroups:groups().filter(g=>g.phase==='measured'),qualification:'NOT_RUN'}));
