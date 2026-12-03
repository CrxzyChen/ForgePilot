import {app} from 'electron';
import {Worker} from 'node:worker_threads';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
const base=resolve('artifacts/engine-functional/r16-image-inspector-context');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),copy=resolve(process.argv[2]),image=resolve(process.argv[3]);
const binaries=[resolve('target/debug/ai-game-player.exe'),copy];
const code=String.raw`
const {parentPort,workerData}=require('node:worker_threads');const{spawnSync}=require('node:child_process');
const at=performance.now();const r=spawnSync(workerData.exe,['--inspect-ui-image-v2-stdin','67108864'],{input:workerData.bytes,encoding:'utf8',windowsHide:true,timeout:20000,maxBuffer:16384,env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,NODE_ENV:'production'}});
parentPort.postMessage({status:r.status,error:r.error?.message,signal:r.signal,stdout:r.stdout,stderr:r.stderr,elapsedMs:performance.now()-at,systemRootPresent:!!process.env.SystemRoot,windirPresent:!!process.env.WINDIR,versions:process.versions});`;
const report={identity:'r16-image-inspector-context/1',qualification:'NOT_RUN',cases:[],versions:process.versions,hashes:Object.fromEntries([process.argv[1],...binaries,image].map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')]))};
void app.whenReady().then(async()=>{
try{
 for(const exe of binaries)for(const context of ['worker-limited']){
  const bytes=readFileSync(image);let r;
  if(context==='main'){
   const at=performance.now(),result=spawnSync(exe,['--inspect-ui-image-v2-stdin','67108864'],{input:bytes,encoding:'utf8',windowsHide:true,timeout:20000,maxBuffer:16384,env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,NODE_ENV:'production'}});
   r={status:result.status,error:result.error?.message,signal:result.signal,stdout:result.stdout,stderr:result.stderr,elapsedMs:performance.now()-at,systemRootPresent:!!process.env.SystemRoot,windirPresent:!!process.env.WINDIR};
  }else{
   const worker=new Worker(code,{eval:true,execArgv:[],resourceLimits:{maxYoungGenerationSizeMb:8,maxOldGenerationSizeMb:512,stackSizeMb:8},workerData:{exe,bytes}});
   r=await new Promise((yes,no)=>{worker.once('message',yes);worker.once('error',no);worker.once('exit',c=>{if(c!==0)no(Error('WORKER_EXIT:'+c));});});await worker.terminate();
  }
  const row={exe,context,...r};report.cases.push(row);writeFileSync(out+'/result.json',JSON.stringify(report,null,2));console.log(JSON.stringify(row));
 }
 report.status=report.cases.every(r=>r.status===0&&!r.error)?'PASS':'FAIL';
}catch(e){report.status='FAIL';report.failure=String(e.stack??e);}finally{writeFileSync(out+'/result.json',JSON.stringify(report,null,2));console.log(JSON.stringify({receipt:out+'/result.json',status:report.status}));app.exit(report.status==='PASS'?0:1);}
});
