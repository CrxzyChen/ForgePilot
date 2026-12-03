import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { referenceMachine } from './reference-machine.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';

const profilePath='docs/testing/R17-OBSERVATION-COST-BASELINE-v1.json',profile=readJson(profilePath),fixture=readJson(profile.fixture);
const base=resolve('artifacts/engine-functional/r17-observation-cost-baseline');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),rows=[],references=new Map();
const raw=join(out,'observations.json');const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');flush();
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const files=new Set([process.argv[1],profilePath,profile.fixture,process.execPath,...Object.keys(deps.metafile.inputs),...nativeRuntimeEvidenceSources(),'target/debug/game-runtime.exe','target/debug/ai-game-player.exe','third-party/ai-game-sans-sc/AIGameSansSC.ttf']);
const jobs=profile.orders.flatMap((order,index)=>profile.presets.flatMap(preset=>order.map(mode=>{
  const seed=fixture.presets.find(s=>s.preset===preset),root=join(out,`${index+1}-${preset}-${mode}`);mkdirSync(root);
  for(const [p,h] of Object.entries(seed.sourceHashes)){
    const source=join(seed.root,p);assert.equal(hashFile(source),h);files.add(source);
    const target=join(root,p);mkdirSync(dirname(target),{recursive:true});copyFileSync(source,target);files.add(target);
  }
  return {preset,mode,repetition:index+1,root,seed};
})));
const preactor=join(out,'preactor.json');writeFileSync(preactor,JSON.stringify({actorsStarted:0,profile:profilePath,hardware:referenceMachine(),versions:process.versions,scope:profile.method,qualification:'NOT_RUN'},null,2)+'\n');files.add(preactor);
const stats=values=>{const sorted=values.toSorted((a,b)=>a-b);return{n:sorted.length,p50:sorted[Math.ceil(sorted.length*.5)-1],p95:sorted[Math.ceil(sorted.length*.95)-1],max:sorted.at(-1)};};
await runEngineGate('R17','r17-studio-ai-delivery/1','observation-cost-baseline','BASELINE',jobs.map(job=>({id:`${job.repetition}/${job.preset}/${job.mode}`,async run(){
  const {preset,mode,repetition,root,seed}=job,row={preset,mode,repetition,root,samples:[],options:profile.modes[mode]};rows.push(row);
  let session;
  try{
    const opening=performance.now();session=await NativeProjectSession.open(root,resolve('target/debug/game-runtime.exe'),{...row.options,render:false,seed:profile.seed,compilerBackend:{imageInspectorExecutable:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}});
    row.openMs=performance.now()-opening;row.nativePid=session.pid;row.sourceWork=session.sourceWork;
    for(let tick=0;tick<profile.warmTicks+profile.measuredTicks;tick++){
      const input=[{action:'input:neutral',phase:'value',value:tick%5}];
      const cpu=process.cpuUsage(),start=performance.now();const receipt=await session.advance([input]);
      const ms=performance.now()-start,parentCpu=process.cpuUsage(cpu);
      row.samples.push({tick,phase:tick<profile.warmTicks?'warm':'measured',ms,parentCpu,receipt});
      assert.equal(receipt.failure,null);assert.equal(receipt.start_tick,tick);assert.equal(receipt.next_tick,tick+1);assert.equal(receipt.sequence,tick);
      assert.equal(receipt.work.module_compilations,1);assert.deepEqual(session.sourceWork,row.sourceWork);
      assert.equal(receipt.timing!==undefined,mode==='counters');assert.equal(receipt.sdk_access_work!==undefined,mode==='counters');
      if(mode==='counters')assert.equal(receipt.timing.records.length,1);
      if(mode!=='projection')assert.equal(session.observationWork,null);
    }
    row.checkpoint=await session.checkpoint();row.observationWork=session.observationWork;
    assert.equal(session.tick,32);
    if(!references.has(preset))references.set(preset,row.checkpoint);else assert.deepEqual(row.checkpoint,references.get(preset));
    row.groups=['warm','measured'].map(phase=>({phase,...stats(row.samples.filter(s=>s.phase===phase).map(s=>s.ms))}));
    for(const [p,h] of Object.entries(seed.sourceHashes))assert.equal(hashFile(join(root,p)),h);
    row.status='PASS';return{ticks:32,checkpointEquivalent:true,mode,groups:row.groups,qualification:'NOT_RUN'};
  }catch(error){row.status='FAIL';row.error=String(error.stack??error);throw error;}
  finally{if(session){const closing=performance.now();await session.close();row.closeMs=performance.now()-closing;row.afterCloseObservation=session.observationWork;assert.equal(row.afterCloseObservation,null);}flush();}
}})),[...files],()=>[raw,preactor]);
