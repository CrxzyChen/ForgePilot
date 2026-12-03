import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'esbuild';
import {executeRuntimeControl} from '../../studio/electron/runtime-control-bridge.ts';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {NativeSessionHost} from '../../studio/runtime-host/native-session-host.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const preparedPath='artifacts/engine-product/N08/studio-engine-profile-prepared-WArona/prepared.json',p=JSON.parse(readFileSync(preparedPath,'utf8'));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/runtime-control-ack-')),root=join(out,'mixed');
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const inputs=[...Object.keys(deps.metafile.inputs),preparedPath,'docs/development/contracts/N08-RUNTIME-CONTROL-ACK.json',p.runtime.path,join(p.app,'target/debug/ai-game-player.exe'),'target/debug/kernelctl.exe'];
assert.equal(hashFile(p.runtime.path),p.runtime.sha256);
for(const[path,h]of Object.entries(p.projectHashes)){assert.equal(hashFile(path),h);const sub=relative(p.project,path);assert(!sub.startsWith('..')&&!sub.includes(':'));const dest=join(root,sub);mkdirSync(dirname(dest),{recursive:true});copyFileSync(path,dest);inputs.push(path);}
let registry;
const scalar={backend:'game-runtime',status:'paused',sessionId:'session:test',generation:1,sequence:2,tick:3};
try{
 await runEngineGate('N08','engine-product-development/1','runtime-control-ack','CONTROL_OWNERSHIP_AND_ACTUAL_NATIVE_LIFECYCLE_NOT_FRAME_QUALIFICATION',[
  {id:'project-owner-and-two-command-allowlist-reject-before-execution',async run(){
   let calls=0;const owner={executeNativeLive:async()=>{calls++;return scalar;}};
   for(const[active,requested,current,command]of [[null,'root',true,'runtime.pause'],['root','other',true,'runtime.pause'],['root','root',false,'runtime.resume'],['root','root',true,'runtime.input'],['root','root',true,'runtime.run']])
    await assert.rejects(executeRuntimeControl(owner,active,requested,command,{},()=>current));
   assert.equal(calls,0);return{rejected:5,nativeCalls:0};
  }},
  {id:'switch-during-await-and-original-error-reject-without-success-receipt',async run(){
   let current=true;const owner={executeNativeLive:async()=>{await Promise.resolve();current=false;return scalar;}};
   await assert.rejects(executeRuntimeControl(owner,'root','root','runtime.resume',{},()=>current),/WORKSPACE_CHANGED/);
   const original=new Error('original-native-busy');await assert.rejects(executeRuntimeControl({executeNativeLive:async()=>{throw original;}},'root','root','runtime.resume',{},()=>true),e=>e===original);
   await assert.rejects(executeRuntimeControl({executeNativeLive:async()=>({...scalar,generation:undefined})},'root','root','runtime.pause',{},()=>true),/RUNTIME_CONTROL_IDENTITY/);
   return{staleRejected:true,originalErrorPreserved:true,missingIdentityRejected:true};
  }},
  {id:'scalar-receipt-does-not-touch-or-retain-large-state',async run(){
   const state={...scalar,get renderSnapshot(){throw Error('full-render-access');},get nativeAudioSnapshot(){throw Error('full-audio-access');}};
   const input={continuous:true};let called;
   const ack=await executeRuntimeControl({executeNativeLive:async(command,args)=>{called={command,args};return state;}},'root','root','runtime.resume',input,()=>true);
   assert.equal(called.args,input);assert.equal(called.command,'runtime.resume');assert.deepEqual(ack,{version:'studio-runtime-control/1',command:'runtime.resume',...scalar});
   assert(Object.values(ack).every(v=>v===null||['string','number'].includes(typeof v)));ack.tick=-1;assert.equal(state.tick,3);
   return{keys:Object.keys(ack),bytes:Buffer.byteLength(JSON.stringify(ack)),largeStateAccesses:0};
  }},
  {id:'actual-mixed-runtime-twelve-resumes-no-snapshot-or-large-clone-and-pause-barrier',async run(){
   registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:p.runtime.path,playerExecutablePath:join(p.app,'target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
   await registry.executeNativeLive('runtime.run',{ticks:8,continuous:false,seed:1801,recordInputs:false});
   for(let i=1;i<75;i++)await registry.executeNativeLive('runtime.resume',{ticks:8,continuous:false});
   const original=globalThis.structuredClone,snapshot=registry.snapshot.bind(registry);let snapshots=0,largeClones=0;
   registry.snapshot=()=>{snapshots++;return snapshot();};
   globalThis.structuredClone=(value,...args)=>{if(value?.backend==='game-runtime'&&value.renderSnapshot||value?.runtime?.backend==='game-runtime'&&value.runtime.renderSnapshot)largeClones++;return original(value,...args);};
   const receipts=[];let previous=600;
   try{
    for(let i=0;i<12;i++){
     const resume=await executeRuntimeControl(registry,root,root,'runtime.resume',{},()=>true);assert.equal(resume.status,'running');assert.equal(resume.tick,previous);
     for(let n=0;n<100;n++){const state=await registry.executeNativeLive('runtime.connection.describe');assert.equal(state.status,'running');if(state.tick>=previous+3)break;await delay(10);}
     const pause=await executeRuntimeControl(registry,root,root,'runtime.pause',{},()=>true);assert.equal(pause.status,'paused');assert(pause.tick>=previous+3);assert.equal(pause.sessionId,resume.sessionId);assert.equal(pause.generation,resume.generation);
     await delay(30);assert.equal((await registry.executeNativeLive('runtime.connection.describe')).tick,pause.tick);
     assert(Buffer.byteLength(JSON.stringify(resume))<=512);receipts.push({resume,pause});previous=pause.tick;
    }
    await assert.rejects(executeRuntimeControl(registry,root,root,'runtime.resume',{unsupported:true},()=>true),e=>e.code==='NATIVE_STUDIO_ARGUMENT_UNSUPPORTED');
    assert.equal(snapshots,0);assert.equal(largeClones,0);
   }finally{registry.snapshot=snapshot;globalThis.structuredClone=original;}
   const stopped=await registry.executeNativeLive('runtime.stop');assert.equal(stopped.status,'stopped');
   await assert.rejects(executeRuntimeControl(registry,root,root,'runtime.resume',{},()=>true));
   for(const[path,h]of Object.entries(p.projectHashes)){const copy=join(root,relative(p.project,path));assert.equal(hashFile(copy),h);}
   return{receipts,snapshots,largeClones,pauseBarriers:12,firstTick:600,lastTick:previous,sourceUnchanged:true};
  }},
 ],inputs);
}finally{if(registry){try{await registry.executeNativeLive('runtime.stop');}finally{registry.dispose();}}await NativeSessionHost.shutdownIdleWorkers();}
