import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {ProjectManager} from '../../studio/project/project-manager.ts';
import {NativeStudioRuntime} from '../../studio/workspace/runtime-control-service.ts';
import {runEngineGate} from './evidence.ts';
const base=resolve('artifacts/engine-functional/r16-host-clock-control');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),bin=join(out,'bin');mkdirSync(bin);
const executable=join(bin,'game-runtime.exe');cpSync('target/debug/game-runtime.exe',executable);
const manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(out,'studio'),engineVersion:'test'});
const project=manager.createProject({parentDirectory:out,directoryName:'project',name:'Host clock failure recovery',preset:'empty-2d',initializeGit:false});
cpSync(resolve('fixtures/r10/native-project'),project.root,{recursive:true});
const summaries:ReturnType<NativeStudioRuntime['summary']>[]=[];
const runtime=new NativeStudioRuntime(project.root,executable,s=>{summaries.push(s);});
async function until(predicate:()=>boolean){for(let n=0;n<150;n++){if(predicate())return;await new Promise(yes=>setTimeout(yes,20));}throw Error('CONTROL_STATE_TIMEOUT:'+JSON.stringify(runtime.summary()));}
try{
 await runEngineGate('R16','r16-game-ui-audio/1','host-clock-control','FAILED_SESSION_AND_RESTART_CONSTRUCTION',[
  {id:'missing-clock-fails-continuous-session-and-rejects-continuation',async run(){
   await runtime.execute('runtime.start',{continuous:true});await until(()=>runtime.summary().status==='failed');
   const failure=runtime.summary();assert.match(JSON.stringify(failure),/NATIVE_HOST_CLOCK_SPAWN_FAILED/);
   await assert.rejects(runtime.execute('runtime.resume',{}),/Restart the failed native session/);
   return{failure,failedContinuationRejected:true};
  }},
  {id:'explicit-restart-after-clock-availability-and-pause-resume-stop',async run(){
   cpSync('target/debug/studio-host-clock.exe',join(bin,'studio-host-clock.exe'));
   await runtime.execute('runtime.restart',{continuous:true});await until(()=>runtime.summary().tick>=10);
   await runtime.execute('runtime.pause',{});const paused=runtime.summary();assert.equal(paused.status,'paused');
   await new Promise(yes=>setTimeout(yes,70));assert.equal(runtime.summary().tick,paused.tick);
   await runtime.execute('runtime.resume',{continuous:true});await until(()=>runtime.summary().tick>=paused.tick+5);
   const resumed=runtime.summary();await runtime.stop();assert.equal(runtime.summary().status,'stopped');
   return{pausedTick:paused.tick,resumedTick:resumed.tick,stopped:runtime.summary(),publications:summaries.length};
  }},
 ],['scripts/engine/check-r16-host-clock-control.ts','studio/workspace/runtime-control-service.ts','studio/workspace/continuous-tick-scheduler.ts','studio/runtime-host/native-host-clock.ts','studio/runtime-host/native-clock/src/main.rs','docs/design/R16-HOST-CLOCK-CONTRACT.json','target/debug/game-runtime.exe','target/debug/studio-host-clock.exe','Cargo.lock']);
}finally{await runtime.stop();}
