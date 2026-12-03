// Ordinary shared host, unchanged mixed scene/render workload, one SDK save.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, copyFileSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createNativePlayerPackagePreparer } from '../../studio/workspace/player-build-service.ts';
import { NativeGameHostClient } from '../../studio/runtime-host/adapters/native-game-host-client.ts';
import { hashFile } from '../engine/evidence.ts';

const out=mkdtempSync(resolve('artifacts/engine-product/N08/async-save-wait-')),projectRoot=join(out,'project');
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
const report={identity:'native-host-async-save-wait/1',status:'RUNNING',method:{saveRequestedAtTick:120,targetTick:300,pollMs:100,deadlineMs:15000,scope:'two owner commands (capture/completion) plus independently overlapping IO; not input latency or sustained60Hz'},hashes:Object.fromEntries([binary,packagePath,manifestPath,modulePath,import.meta.filename].map(p=>[p,hashFile(p)])),observations:[],forced:false};
const profile=process.argv.includes('--save-phases');
report.method.savePhaseObservation=profile;
writeFileSync(join(out,'method.json'),JSON.stringify(report,null,2));
let child,client,exited,stderr='',pendingLine='',profileCount=0;
const phaseRecords=[];
try {
  const owner='preview:host-control-wait';
  child=spawn(binary,['--package',packagePath,'--save-root',saveRoot,'--native-host-stdio','native-game-host/1','--native-host-owner',owner],{windowsHide:true,env:{...process.env,AI_GAME_SAVE_PROFILE:profile?'1':'0'}});
  report.pid=child.pid;
  exited=new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));
  child.stderr.on('data',data=>{
    const chunk=data.toString();stderr=(stderr+chunk).slice(-65536);
    const lines=(pendingLine+chunk).split(/\r?\n/);pendingLine=lines.pop().slice(-65536);
    for(const line of lines){try{const value=JSON.parse(line);if(value.type==='native-save-phases'){profileCount++;if(phaseRecords.length<16)phaseRecords.push(value);}}catch{}}
  });
  client=new NativeGameHostClient(child,owner);await client.ready;
  const started=performance.now();
  while(performance.now()-started<report.method.deadlineMs){
    await client.request('read-state');const state=structuredClone(client.lastState);
    report.observations.push({atMs:performance.now()-started,state});
    assert(!state.failed && !state.overloaded,JSON.stringify(state));
    if(state.tick>=report.method.targetTick)break;
    await delay(report.method.pollMs);
  }
  const state=report.observations.at(-1).state;assert(state.tick>=report.method.targetTick);
  const work=state.executionWait;assert.equal(work.version,'native-host-wait/2');
  assert.equal(work.dispatchToReceipt[1].count,2);assert.equal(state.asyncSave.completedIo,1);assert.equal(state.asyncSave.pending,null);report.asyncSave=state.asyncSave;assert(work.dispatchToReceipt[1].totalMs>0);
  const saved=join(saveRoot,'host-boundary.json');assert(existsSync(saved));
  report.save={path:saved,sha256:hashFile(saved)};const baselineSave=JSON.parse(readFileSync('artifacts/engine-product/N08/host-control-wait-R2YMdX/result.json','utf8')).save;assert.equal(report.save.sha256,baselineSave.sha256);report.savedBytesMatchSynchronousBaseline=true;report.executionWait=work;
  report.status='PASS_ORDINARY_ASYNC_SAVE_WAIT_MEASURED_NOT_PERFORMANCE';
  report.stderr=stderr;
}catch(error){report.status='FAIL';report.error=String(error.stack??error);process.exitCode=1;}
finally{
  if(client&&!client.closed){try{await client.request('close');}catch(error){report.closeError=String(error);}}
  if(child){
    const retired=await Promise.race([exited,delay(10000).then(()=>null)]);
    if(retired===null){report.forced=true;child.kill();report.exit=await exited;}
    else report.exit=retired;
    if(report.forced||report.exit.code!==0){report.status='FAIL';process.exitCode=1;}
  }
  client?.detach();
  report.stderr=stderr;
  report.savePhases=phaseRecords;report.savePhaseRecordCount=profileCount;
  try {
    assert.equal(profileCount,profile?2:0);
    if(profile){
      assert.deepEqual(report.savePhases.map(p=>p.role).sort(),['capture','io']);
      for(const record of report.savePhases){
        assert.equal(record.status,record.role==='capture'?'captured':'saved');
        assert.equal(record.stages.length,10);assert.equal(record.captureTick,121);
        assert.equal(record.stages.reduce((sum,stage)=>sum+stage.elapsedNs,0),record.totalNs);
        assert(record.totalNs>0);
      }
      const capture=report.savePhases.find(p=>p.role==='capture'),io=report.savePhases.find(p=>p.role==='io');
      assert(capture.totalNs/1e6<=report.executionWait.dispatchToReceipt[1].totalMs);
      assert(io.totalNs/1e6<=report.asyncSave.totalIoMs);
    }
  }catch(error){report.status='FAIL';report.profileError=String(error.stack??error);process.exitCode=1;}
  for(const [path,hash]of Object.entries(report.hashes))assert.equal(hashFile(path),hash,path);
  writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({out,status:report.status,error:report.error,executionWait:report.executionWait,asyncSave:report.asyncSave,forced:report.forced}));
}
