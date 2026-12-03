import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { build } from 'esbuild';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { referenceMachine } from './reference-machine.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';

const profilePath='docs/testing/R17-OBSERVATION-COST-v2.json',profile=readJson(profilePath);
const fixture=readJson(profile.fixture);
const stats=values=>{const s=values.toSorted((a,b)=>a-b);return{n:s.length,p50:s[Math.ceil(s.length*.5)-1],p95:s[Math.ceil(s.length*.95)-1],max:s.at(-1)};};
if(process.argv[2]==='--child'){
  const job=readJson(process.argv[3]),{root,preset,mode}=job,seed=fixture.presets.find(s=>s.preset===preset);
  const row={...job,observerPid:process.pid,options:profile.modes[mode],samples:[]};let session;
  try{
    for(const [p,h] of Object.entries(seed.sourceHashes))assert.equal(hashFile(join(root,p)),h);
    const opening=performance.now();session=await NativeProjectSession.open(root,resolve('target/debug/game-runtime.exe'),{...row.options,render:false,seed:profile.seed,compilerBackend:{imageInspectorExecutable:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}});
    row.openMs=performance.now()-opening;row.nativePid=session.pid;row.sourceWork=session.sourceWork;
    for(let tick=0;tick<profile.warmTicks+profile.measuredTicks;tick++){
      const frame=[{action:'input:neutral',phase:'value',value:tick%5}];
      const cpu=process.cpuUsage(),start=performance.now();const receipt=await session.advance([frame]);
      const ms=performance.now()-start,parentCpu=process.cpuUsage(cpu);
      row.samples.push({tick,phase:tick<profile.warmTicks?'warm':'measured',ms,parentCpu,receipt});
      assert.equal(receipt.failure,null);assert.equal(receipt.start_tick,tick);assert.equal(receipt.next_tick,tick+1);assert.equal(receipt.sequence,tick);
      assert.equal(receipt.work.module_compilations,1);assert.deepEqual(session.sourceWork,row.sourceWork);
      assert.equal(receipt.timing!==undefined,mode==='counters');assert.equal(receipt.sdk_access_work!==undefined,mode==='counters');
      if(mode==='counters')assert.equal(receipt.timing.records.length,1);
      if(mode!=='projection')assert.equal(session.observationWork,null);
    }
    assert.equal(session.tick,108);row.observationWork=session.observationWork;
    if(mode==='projection')assert(row.observationWork?.components>0);
    const keys=readJson(join(root,'scenes/main.game.json')).objects.flatMap(o=>o.components.map(c=>({object:o.id,component:c.id})));
    row.finalObservation=await session.observeNative(keys);assert.equal(row.finalObservation.tick,108);assert.equal(row.finalObservation.components.length,keys.length);
    await assert.rejects(session.checkpoint(),error=>{row.checkpointRefusal={code:error.code,message:error.message};return error.code==='SDK_PHYSICS_SAVE_UNAVAILABLE';});
    row.groups=['warm','measured'].map(phase=>({phase,...stats(row.samples.filter(s=>s.phase===phase).map(s=>s.ms))}));
    for(const [p,h] of Object.entries(seed.sourceHashes))assert.equal(hashFile(join(root,p)),h);
    row.status='PASS';
  }catch(error){row.status='FAIL';row.error=String(error.stack??error);process.exitCode=1;}
  finally{
    if(session){const start=performance.now();await session.close();row.closeMs=performance.now()-start;row.afterCloseObservation=session.observationWork;assert.equal(row.afterCloseObservation,null);}
    writeFileSync(job.observation,JSON.stringify(row,null,2)+'\n');
  }
}else{
  const base=resolve('artifacts/engine-functional/r17-observation-cost-v2');mkdirSync(base,{recursive:true});
  const out=mkdtempSync(join(base,'run-')),artifacts=[],refs=new Map(),processes=[];
  const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
  const files=new Set([process.argv[1],profilePath,profile.policy,profile.priorFailure,profile.priorAnalysis,profile.fixture,process.execPath,...Object.keys(deps.metafile.inputs),...nativeRuntimeEvidenceSources(),'target/debug/game-runtime.exe','target/debug/ai-game-player.exe','third-party/ai-game-sans-sc/AIGameSansSC.ttf']);
  const jobs=profile.orders.flatMap((order,index)=>profile.presets.flatMap(preset=>order.map(mode=>{
    const seed=fixture.presets.find(s=>s.preset===preset),label=`${index+1}-${preset}-${mode}`,root=join(out,label);mkdirSync(root);
    for(const [p,h] of Object.entries(seed.sourceHashes)){const from=join(seed.root,p);assert.equal(hashFile(from),h);files.add(from);const target=join(root,p);mkdirSync(dirname(target),{recursive:true});copyFileSync(from,target);files.add(target);}
    const job={label,preset,mode,repetition:index+1,root,observation:join(out,label+'.json')},path=join(out,label+'-job.json');writeFileSync(path,JSON.stringify(job,null,2)+'\n');files.add(path);return{job,path};
  })));
  const preactor=join(out,'preactor.json');writeFileSync(preactor,JSON.stringify({actorsStarted:0,hardware:referenceMachine(),versions:process.versions,profile:profilePath,qualification:'NOT_RUN'},null,2)+'\n');files.add(preactor);
  const result=await runEngineGate('R17','r17-studio-ai-delivery/1','observation-cost-v2','BASELINE',jobs.map(({job,path})=>({id:job.label,async run(){
    const args=[process.argv[1],'--child',path],child=spawn(process.execPath,args,{windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}});
    let stdout='',stderr='';child.stdout.on('data',b=>{stdout+=b;});child.stderr.on('data',b=>{stderr+=b;});
    const code=await new Promise((done,reject)=>{child.once('error',reject);child.once('close',done);});
    const processPath=join(out,job.label+'-process.json');writeFileSync(processPath,JSON.stringify({command:process.execPath,args,pid:child.pid,exitCode:code,stdout,stderr},null,2)+'\n');artifacts.push(processPath,job.observation);processes.push({label:job.label,pid:child.pid,exitCode:code});
    assert.equal(code,0,stderr);const row=readJson(job.observation);assert.equal(row.status,'PASS',row.error);
    const semantic={ticks:row.samples.map(s=>s.receipt.ticks),components:row.finalObservation.components};
    if(!refs.has(job.preset))refs.set(job.preset,semantic);else assert.deepEqual(semantic,refs.get(job.preset));
    console.log(JSON.stringify({completed:job.label,status:row.status,p95:row.groups.find(g=>g.phase==='measured').p95}));
    return{mode:job.mode,preset:job.preset,repetition:job.repetition,ticks:108,observableStateEquivalent:true,checkpoint:'SDK_PHYSICS_SAVE_UNAVAILABLE',groups:row.groups};
  }})),[...files],()=>artifacts);
  console.log(JSON.stringify({gate:join(result.output,'result.json'),raw:out,status:result.report.status,processes}));
}
