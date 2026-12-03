// Ordinary shared host, unchanged mixed scene/render workload, one SDK save.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, copyFileSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createNativePlayerPackagePreparer } from '../../studio/workspace/player-build-service.ts';
import { NativeGameHostClient } from '../../studio/runtime-host/adapters/native-game-host-client.ts';
import { hashFile } from '../engine/evidence.ts';

const out=mkdtempSync(resolve('artifacts/engine-product/N08/async-save-close-')),projectRoot=join(out,'project');
const baseline=JSON.parse(readFileSync('artifacts/engine-product/N08/studio-engine-profile-prepared-yFn6AX/prepared.json','utf8'));
for(const [path,hash] of Object.entries(baseline.projectHashes)){
  assert.equal(hashFile(path),hash);const target=join(projectRoot,path.slice(baseline.project.length+1));
  mkdirSync(dirname(target),{recursive:true});copyFileSync(path,target);
}
const manifestPath=join(projectRoot,'scripts/runtime.json'),manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
manifest.persistence='native-persistence-mailbox/2';writeFileSync(manifestPath,JSON.stringify(manifest));
const modulePath=join(projectRoot,'scripts/combined.ts'),moduleSource=readFileSync(modulePath,'utf8');
const anchor='onFixedUpdate(ctx){';assert.equal(moduleSource.split(anchor).length,2);
writeFileSync(modulePath,moduleSource.replace(anchor,anchor+"\nif(ctx.tick===120)ctx.requestSave('host-boundary');\n"));
const project=JSON.parse(readFileSync(join(projectRoot,'project.aigame.json'),'utf8'));
const binary=resolve('target/release/ai-game-player.exe');
const prepared=createNativePlayerPackagePreparer({imageInspectorExecutable:binary,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')})(projectRoot,{id:project.id,name:project.name,version:'development'},manifest.scene,project.engine.version);
const packagePath=join(projectRoot,'host-control.player.json');writeFileSync(packagePath,JSON.stringify(prepared.payload));
const saveRoot=join(out,'saves');mkdirSync(saveRoot);
const report={identity:'native-host-close-during-save/1',status:'RUNNING',hashes:Object.fromEntries([binary,packagePath,manifestPath,modulePath,import.meta.filename].map(p=>[p,hashFile(p)])),observations:[],forced:false};
let child,client,exited,stderr='';
try{
  const owner='preview:close-during-save';
  child=spawn(binary,['--package',packagePath,'--save-root',saveRoot,'--native-host-stdio','native-game-host/1','--native-host-owner',owner],{windowsHide:true,env:{...process.env,AI_GAME_SAVE_PROFILE:'0'}});
  report.pid=child.pid;exited=new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));
  child.stderr.on('data',data=>{stderr=(stderr+data.toString()).slice(-65536);});
  client=new NativeGameHostClient(child,owner);await client.ready;
  const started=performance.now();
  while(performance.now()-started<15000){
    await client.request('read-state');const state=structuredClone(client.lastState);
    assert(!state.failed&&!state.overloaded);report.observations.push(state);
    if(state.asyncSave.pending?.stage==='io'){report.pendingAtClose=state;break;}
    await delay(state.tick>=115?1:50);
  }
  assert(report.pendingAtClose,'DID_NOT_OBSERVE_ACCEPTED_IO');
  const closing=performance.now();await client.request('close');report.closeAckMs=performance.now()-closing;
  assert(client.terminal);report.terminal=structuredClone(client.terminal);
  for(const key of ['workerReleased','audioReleased','rendererReleased','windowReleased'])assert.equal(report.terminal[key],true);
  report.status='PASS_ORDINARY_CLOSE_DURING_ACCEPTED_SAVE';
}catch(error){report.status='FAIL';report.error=String(error.stack??error);process.exitCode=1;}
finally{
  if(client&&!client.closed){try{await client.request('close');}catch(error){report.closeError=String(error);}}
  if(child){const retired=await Promise.race([exited,delay(10000).then(()=>null)]);if(retired===null){report.forced=true;child.kill();report.exit=await exited;}else report.exit=retired;
    if(report.forced||report.exit.code!==0){report.status='FAIL';process.exitCode=1;}}
  client?.detach();report.stderr=stderr;
  try{
    const saved=join(saveRoot,'host-boundary.json');assert(existsSync(saved));
    report.savedSha256=hashFile(saved);assert.equal(report.savedSha256,JSON.parse(readFileSync('artifacts/engine-product/N08/host-control-wait-R2YMdX/result.json','utf8')).save.sha256);
    for(const[path,hash]of Object.entries(report.hashes))assert.equal(hashFile(path),hash);
  }catch(error){report.status='FAIL';report.retirementError=String(error.stack??error);process.exitCode=1;}
  writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({out,status:report.status,error:report.error,retirementError:report.retirementError,closeAckMs:report.closeAckMs,forced:report.forced}));
}
