import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeGameHostClient } from '../../studio/runtime-host/adapters/native-game-host-client.ts';
import { decodeNativeGameReply } from '../../studio/contracts/native-game-host.ts';
import { hashFile } from '../engine/evidence.ts';
const binary=resolve('target/release/ai-game-player.exe');
const content=resolve('artifacts/engine-product/N08/player-commit-endpoint-B7HBsa/fixture/mixed/engine-profile.player.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-host-observation-check-'));
const report={identity:'native-host-observation-check/1',status:'RUNNING',cases:[],hashes:Object.fromEntries([binary,content,import.meta.filename,'docs/development/contracts/N08-NATIVE-HOST-OBSERVATION.json'].map(p=>[resolve(p),hashFile(p)]))};
const owner='preview:observation-check';
const ordinary=['--package',content,'--native-host-stdio','native-game-host/1','--native-host-owner',owner];
const config=(name,frames=12)=>({version:'native-game-host-observation/1',frames,report:join(out,name+'.json')});
function rejected(name,args,code){
 const r=spawnSync(binary,args,{encoding:'utf8',windowsHide:true,timeout:20000,maxBuffer:65536});
 const row={name,args,code:r.status,stdout:r.stdout,stderr:r.stderr,status:'RUNNING'};report.cases.push(row);
 assert.notEqual(r.status,0);assert.notEqual(r.status,null);assert((r.stderr??'').includes(code),r.stderr);assert.equal(r.stdout,'');row.status='PASS';
}
try{
 for(const [name,c]of [
  ['zero',{...config('zero'),frames:0}],['overflow',{...config('overflow'),frames:4201}],
  ['unknown-version',{...config('version'),version:'unknown'}],['extra-field',{...config('extra'),extra:true}],
  ['relative',{...config('relative'),report:'relative.json'}],['missing-parent',{...config('missing'),report:join(out,'absent','report.json')}],
 ])rejected(name,[...ordinary,'--native-host-observation',JSON.stringify(c)],'NATIVE_HOST_OBSERVATION_CONFIGURATION');
 rejected('missing-value',[...ordinary,'--native-host-observation'],'NATIVE_HOST_OBSERVATION_CONFIGURATION');
 rejected('oversized',[...ordinary,'--native-host-observation','x'.repeat(4097)],'NATIVE_HOST_OBSERVATION_CONFIGURATION');
 rejected('duplicate',[...ordinary,'--native-host-observation',JSON.stringify(config('dup')),'--native-host-observation',JSON.stringify(config('dup2'))],'NATIVE_HOST_OBSERVATION_SELECTION');
 rejected('without-host',['--package',content,'--native-host-observation',JSON.stringify(config('no-host'))],'NATIVE_HOST_OBSERVATION_SELECTION');
 for(const flag of ['--native-window-input-trace','--profile-frames','--smoke','--native-debug-controls']){
  rejected('old-conflict:'+flag,[...ordinary,'--native-host-observation',JSON.stringify(config('conflict')),flag,'1'],'NATIVE_GAME_HOST_SELECTION');
 }
 const occupied=config('occupied');writeFileSync(occupied.report,'unchanged');
 rejected('exclusive-report',[...ordinary,'--native-host-observation',JSON.stringify(occupied)],'NATIVE_HOST_OBSERVATION_OPEN');
 assert.equal(readFileSync(occupied.report,'utf8'),'unchanged');
 const c=config('actual-window');
 const child=spawn(binary,[...ordinary,'--native-host-observation',JSON.stringify(c)],{windowsHide:true});
 let stdout='',stderr='',forced=false;
 const exited=new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));
 child.stdout.on('data',v=>{stdout+=v;});child.stderr.on('data',v=>{stderr=(stderr+v).slice(-65536);});
 const client=new NativeGameHostClient(child,owner),timer=setTimeout(()=>{forced=true;child.kill();},45000);
 try{
  await client.ready;const exit=await exited;assert.deepEqual(exit,{code:0,signal:null});assert(!forced);
  assert(client.closed&&client.terminal);assert(!client.terminalError);
  for(const key of ['workerReleased','audioReleased','rendererReleased','windowReleased'])assert.equal(client.terminal[key],true);
  const replies=stdout.trim().split('\n').map(line=>decodeNativeGameReply(Buffer.from(line),owner));
  assert.equal(replies.length,2);assert.equal(replies[0].status,'READY');assert.equal(replies[1].status,'CLOSED');
  const data=JSON.parse(readFileSync(c.report,'utf8'));assert.equal(data.kind,'ai-game-player/native-host-observation');
  assert.equal(data.framesPresented,12);assert.equal(data.observation.presentationRows.length,12);assert.equal(data.observation.overflow,false);
  assert.equal(data.completeFrameTimings.completedPresentations,12);assert.equal(data.completeFrameTimings.pendingCallbacks,0);
  assert.equal(data.gpuFrameTimings.status,'MEASURED');assert.equal(data.gpuFrameTimings.queryPairs,12);
  assert.equal(data.gpuFrameTimings.omittedSubmissions,0);assert.deepEqual(data.gpuFrameTimings.scopeErrors,[]);
  assert.equal(data.failure,null);assert(data.commitLedgerWorkerClosed);assert.equal(data.controllerWindowConstruction.residentOutputsAfterClose,0);
  assert.equal(data.frameProfileRetirement.status,'DRAINED');assert.equal(data.frameProfileRetirement.failure,null);
  assert(data.frameProfileRetirement.elapsedMs<1500);assert.equal(data.commitLedger.status,'MEASURED');
  assert.equal(data.commitLedger.failure,null);assert.equal(data.commitLedger.omitted,0);
  report.cases.push({name:'real-window-12-protocol-retirement',status:'PASS',path:c.report,sha256:hashFile(c.report),stdout,stderr,exit,forced});
 }finally{clearTimeout(timer);client.detach();if(child.exitCode===null&&child.signalCode===null){child.kill();await exited;}}
 for(const [path,hash]of Object.entries(report.hashes))assert.equal(hashFile(path),hash,path);
 report.status='PASS_SELECTION_AND_OBSERVED_HOST_NOT_PERFORMANCE';
}catch(error){report.status='FAIL';report.error=String(error.stack??error);process.exitCode=1;}
finally{writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({out,status:report.status,cases:report.cases.length,error:report.error}));}
