import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {NativeGameHostClient} from '../../studio/runtime-host/adapters/native-game-host-client.ts';
import {hashFile} from '../engine/evidence.ts';
const file=resolve(process.argv[2]),p=JSON.parse(readFileSync(file,'utf8'));for(const[path,h]of Object.entries(p.hashes))assert.equal(hashFile(path),h,path);
const out=mkdtempSync(join(dirname(file),'native-')),capture=join(out,'observation.json'),save=join(out,'saves');mkdirSync(save);
const owner='preview:replacement-'+p.mode,report={status:'RUNNING',mode:p.mode,cases:[],hashes:{[file]:hashFile(file),[import.meta.filename]:hashFile(import.meta.filename)},controlReplies:[]};
let child,client,exit,stderr='';
try{
 child=spawn(p.binary,['--package',p.package,'--save-root',save,'--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames:p.method.frames,report:capture})],{windowsHide:true});
 exit=new Promise((r,j)=>{child.once('error',j);child.once('close',(code,signal)=>r({code,signal}));});child.stderr.on('data',v=>stderr=(stderr+v.toString()).slice(-65536));
 client=new NativeGameHostClient(child,owner);await client.ready;
 const deadline=performance.now()+45000;
 while(!client.closed&&performance.now()<deadline){
  const start=performance.now();try{await client.request('read-state');report.controlReplies.push({elapsedMs:performance.now()-start,state:structuredClone(client.lastState)});}catch(e){if(!client.closed)throw e;}
  await delay(30);
 }
 assert(client.closed,'observation failed to retire');report.exit=await exit;assert.deepEqual(report.exit,{code:0,signal:null});
 assert(report.controlReplies.length>0);assert(report.controlReplies.every(r=>!r.state.failed&&!r.state.overloaded),'replacement must not trigger Tick overload');
 const data=JSON.parse(readFileSync(capture,'utf8'));report.measurement={path:capture,sha256:hashFile(capture)};
 assert.equal(data.failure,null);assert.equal(data.framesPresented,p.method.frames);assert(data.commitLedgerWorkerClosed);assert.equal(data.frameProfileRetirement.status,'DRAINED');
 const host=data.hostDispatchFinal;assert.equal(host.failed,false);assert.equal(host.ended,true);assert.equal(host.awaitingRestore,false);assert.equal(host.replacementPreparation.pending,null);
 assert(host.replacementPreparation.completedIo>0);assert(host.replacementPreparation.last.backgroundNs>0);assert(host.replacementPreparation.last.ownerFinishNs>0);
 assert.equal(data.controllerWindowConstruction.residentOutputsAfterClose,0);assert.equal(data.controllerWindowConstruction.presentation.outputs,128);
 assert.equal(host.audioLane.direct.pending,0);report.preparation=host.replacementPreparation;report.terminal=client.terminal;
 if(p.mode==='load'){assert(host.asyncSave.completedIo>0);report.save={path:join(save,'replacement.json'),sha256:hashFile(join(save,'replacement.json'))};}
 report.cases.push({name:'ordinary-'+p.mode+'-prepared-installed-and-retired',status:'PASS'});report.status='PASS_ORDINARY_REPLACEMENT_NOT_PERFORMANCE';
}catch(error){report.status='FAIL';report.error=String(error.stack??error);process.exitCode=1;}
finally{
 if(client&&!client.closed){try{await client.request('close');}catch(e){report.closeError=String(e);}}
 if(child){const retired=await Promise.race([exit,delay(10000).then(()=>null)]);if(retired===null){report.forced=true;child.kill();report.exit=await exit;report.status='FAIL';process.exitCode=1;}else report.exit=retired;}
 client?.detach();report.stderr=stderr;for(const[path,h]of Object.entries(p.hashes))assert.equal(hashFile(path),h,path);
 writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({out,status:report.status,error:report.error,preparation:report.preparation}));
}
