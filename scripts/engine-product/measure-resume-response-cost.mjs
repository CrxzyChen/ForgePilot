import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {NativeStudioRuntime} from '../../studio/workspace/runtime-control-service.ts';
import {NativeSessionHost} from '../../studio/runtime-host/native-session-host.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const preparedPath='artifacts/engine-product/N08/studio-engine-profile-prepared-WArona/prepared.json',p=read(preparedPath);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/resume-response-cost-')),root=join(out,'mixed');
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const inputs=[...Object.keys(deps.metafile.inputs),preparedPath,'docs/development/contracts/N08-RESUME-RESPONSE-COST.json',p.runtime.path,join(p.app,'target/debug/ai-game-player.exe'),'target/debug/kernelctl.exe'];
assert.equal(hashFile(p.runtime.path),p.runtime.sha256);
for(const[path,h]of Object.entries(p.projectHashes)){assert.equal(hashFile(path),h);const sub=relative(p.project,path);assert(!sub.startsWith('..')&&!sub.includes(':'));const dest=join(root,sub);mkdirSync(dirname(dest),{recursive:true});copyFileSync(path,dest);inputs.push(path);}
const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:p.runtime.path,playerExecutablePath:join(p.app,'target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
// Preserve the prototype method and invoke it with its original receiver below.
// eslint-disable-next-line @typescript-eslint/unbound-method
const originalSnapshot=registry.snapshot.bind(registry),originalExecute=NativeStudioRuntime.prototype.execute,originalClone=globalThis.structuredClone;
const rows=[],report=join(out,'phases.json');let active;
writeFileSync(report,JSON.stringify(rows));
function add(row){if(active){assert(active.phases.length<256);active.phases.push(row);}}
registry.snapshot=function(){if(!active)return originalSnapshot();const start=performance.now();try{return originalSnapshot();}finally{add({phase:'snapshot',start,end:performance.now()});}};
NativeStudioRuntime.prototype.execute=async function(...args){if(!active)return originalExecute.apply(this,args);const start=performance.now();try{return await originalExecute.apply(this,args);}finally{add({phase:'native-execute',start,end:performance.now()});}};
globalThis.structuredClone=function(value,...args){if(!active)return originalClone(value,...args);const start=performance.now();try{return originalClone(value,...args);}finally{add({phase:value?.backend==='game-runtime'&&value.renderSnapshot?'runtime-clone':'other-clone',start,end:performance.now()});}};
try{
 await runEngineGate('N08','engine-product-development/1','resume-response-cost','ACTUAL_NATIVE_COMMAND_PHASE_DIAGNOSTIC_NOT_WINDOW_QUALIFICATION',[{id:'twelve-warm-resume-responses-retain-authoritative-status-and-debt',async run(){
  await registry.executeNativeLive('runtime.run',{ticks:8,continuous:false,seed:1801,recordInputs:false});
  for(let i=1;i<75;i++)await registry.executeNativeLive('runtime.resume',{ticks:8,continuous:false});
  const state=await registry.executeNativeLive('runtime.connection.describe');assert.equal(state.tick,600);
  for(let i=0;i<12;i++){
   active={index:i,start:performance.now(),phases:[]};const row=active;rows.push(row);
   try{const r=await registry.executeAsync('runtime.resume',{continuous:true});row.returned={tick:r.data.tick,status:r.data.status,snapshotTick:r.snapshot.runtime.tick,snapshotStatus:r.snapshot.runtime.status};}
   catch(error){row.error=String(error);throw error;}
   finally{row.end=performance.now();active=undefined;writeFileSync(report,JSON.stringify(rows,null,2));}
   await delay(150);const after=await registry.executeNativeLive('runtime.read_state');row.after={tick:after.tick,status:after.status,overload:after.hostScheduleOverload??null,failure:after.failure??null};
   await registry.executeNativeLive('runtime.pause');writeFileSync(report,JSON.stringify(rows,null,2));
  }
  return{report,rows:rows.map(r=>({index:r.index,elapsedMs:r.end-r.start,phases:r.phases.map(v=>({phase:v.phase,ms:v.end-v.start})),after:r.after})),qualification:'NOT_RUN'};
 }}],inputs,()=>[report]);
}finally{active=undefined;registry.snapshot=originalSnapshot;NativeStudioRuntime.prototype.execute=originalExecute;globalThis.structuredClone=originalClone;try{await registry.executeNativeLive('runtime.stop');}finally{registry.dispose();await NativeSessionHost.shutdownIdleWorkers();}}
