import assert from 'node:assert/strict';
import {cpSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {StudioCommandRegistry} from '../studio/workspace/studio-command-registry.ts';
import {NativeSessionHost} from '../studio/workspace/session-host-service.ts';
import {SAVE_EVOLUTION_SOURCE_DEBUG} from '../studio/contracts/save-evolution-debug.ts';
import {SCRIPT_DEBUG_PROGRESS_COMMAND,SCRIPT_DEBUG_PROGRESS_LOAD} from '../studio/contracts/script-debug-progress.ts';
import {SCRIPT_DEBUG_SAVE_COMMAND,SCRIPT_DEBUG_SAVE} from '../studio/contracts/script-debug-save.ts';
/** Real old-release Application load and Runtime committed capture, never manufactured save bytes. */
export async function saveOldDebugProgress(root,origin,runtime,player,output){
 const slots=join(root,'.aigame/local/native-preview-saves');mkdirSync(slots,{recursive:true});cpSync(join(origin,'project/.aigame/local/native-preview-saves/progress.json'),join(slots,'progress.json'));
 const suffix=process.platform==='win32'?'.exe':'',registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl'+suffix),worldRuntimePath:runtime,playerExecutablePath:player,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),runtimeOwner:'studio-runtime-owner/1',runtimeExecution:'native-run-loop/1'});
 const call=async(c,a={})=>(await registry.executeAsync(c,a)).data,id=v=>({session:v.snapshot.session,revision:v.snapshot.revision,stop:v.snapshot.stop});
 const pause=async()=>{const end=Date.now()+120000;while(Date.now()<end){const v=await call('runtime.script_debug.read');if(v.snapshot.state==='paused')return v;await new Promise(r=>setTimeout(r,30));}throw Error('old release debug pause timeout');};
 try{
  await call('runtime.script_debug.start',{saveEvolution:SAVE_EVOLUTION_SOURCE_DEBUG});const initial=await pause();await call(SCRIPT_DEBUG_PROGRESS_COMMAND,{...id(initial),version:SCRIPT_DEBUG_PROGRESS_LOAD,slot:'progress'});const loaded=await pause();assert.notEqual(loaded.snapshot.session,initial.snapshot.session);
  const saved=await call(SCRIPT_DEBUG_SAVE_COMMAND,{...id(loaded),version:SCRIPT_DEBUG_SAVE,slot:'debug-v1',write:'replace'});assert(saved.sessionActive);assert.deepEqual(id(await call('runtime.script_debug.read')),id(loaded));assert.equal(saved.receipt.capturedTick,0);
  const path=join(slots,'debug-v1.json'),envelope=JSON.parse(readFileSync(path)),data=JSON.parse(envelope.payload);assert.equal(envelope.dataVersion,8);assert.equal(data.compatibility.progress.values.inventory.length,64);assert.equal(data.compatibility.progress.values.quests.length,32);assert(data.compatibility.identity.release.endsWith('release-1'));
  writeFileSync(join(output,'debug-v1-save.json'),JSON.stringify({status:'PASS',loaded,saved,envelope},null,2)+'\n');await call('runtime.stop');return path;
 }finally{await registry.retireRuntimeSessions();registry.dispose();await NativeSessionHost.shutdownIdleWorkers();}
}
