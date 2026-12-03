/** Windows handle experiment: parent retains ChildProcess; Worker owns stream I/O. */
import assert from 'node:assert/strict';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {createServer} from 'node:net';
import {openSync,closeSync,mkdtempSync,writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {resolve,join} from 'node:path';
import {runEngineGate} from '../engine/evidence.ts';
if(!isMainThread){
  const servers=[],sockets=[];let stdout='',stderr='',closed=0;
  const paths=['io','err'].map(name=>`\\\\.\\pipe\\aigame-native-probe-${workerData.token}-${name}`);
  for(const[index,path]of paths.entries()){
    const server=createServer(socket=>{
      sockets.push(socket);server.close();
      socket.on('error',error=>parentPort.postMessage({kind:'error',error:String(error)}));
      socket.on('data',bytes=>{if(index===0){stdout+=bytes.toString('utf8');parentPort.postMessage({kind:'output',stdout});}else stderr+=bytes.toString('utf8');});
      socket.once('close',()=>{closed++;if(closed===2){parentPort.postMessage({kind:'closed',stdout,stderr});parentPort.close();}});
      if(index===0)socket.write('{}\n');
    });
    servers.push(server);await new Promise((yes,no)=>{server.once('error',no);server.listen(path,yes);});
  }
  parentPort.on('message',message=>{if(message.kind==='stop'){for(const socket of sockets)socket.destroy();for(const server of servers)server.close();parentPort.close();}});
  parentPort.postMessage({kind:'ready',paths});
}else{
  assert.equal(process.platform,'win32');
  const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-worker-stdio-prototype-')),files=[];
  await runEngineGate('N08','engine-product-development/1','native-worker-stdio-prototype','ACTUAL_WINDOWS_DUPLEX_STDIO_HANDLE_EXPERIMENT_NOT_INTEGRATED',[
    {id:'parent-owns-child-worker-reads-reply-without-main-stream-forwarding',async run(){
      const worker=new Worker(new URL(import.meta.url),{workerData:{token:randomUUID()},execArgv:[]});
      let child,timer;const messages=[];let closed;
      const done=new Promise((yes,no)=>{closed=yes;worker.on('error',no);timer=setTimeout(()=>no(Error('Worker stdio experiment timed out')),10000);});
      worker.on('message',message=>{
        messages.push(message);
        if(message.kind==='ready'){
          const fds=[];
          try{
            fds.push(openSync(message.paths[0],'r+'),openSync(message.paths[1],'w'));
            child=spawn(resolve('target/debug/game-runtime.exe'),[],{windowsHide:true,stdio:[fds[0],fds[0],fds[1]],env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,NODE_ENV:'production'}});
            child.on('error',error=>messages.push({kind:'child-error',error:String(error)}));
            child.once('close',(code,signal)=>{messages.push({kind:'child-close',code,signal});});
          }finally{for(const fd of fds)closeSync(fd);}
        }else if(message.kind==='output')child.kill();
        else if(message.kind==='closed')closed();
      });
      try{
        await done;assert(child?.pid);assert.equal(child.stdin,null);assert.equal(child.stdout,null);assert.equal(child.stderr,null);
        const reply=messages.find(m=>m.kind==='closed');assert(reply.stdout.endsWith('\n'));const frame=JSON.parse(reply.stdout);assert.equal(frame.ok,false);assert.equal(reply.stderr,'');
        if(child.exitCode===null&&child.signalCode===null)await new Promise(yes=>child.once('close',yes));
        assert.throws(()=>process.kill(child.pid,0));
        return{pid:child.pid,workerOwnsStdout:true,parentOwnsKill:true,mainStreamCallbacks:0,frame,childRetired:true};
      }finally{
        clearTimeout(timer);child?.kill();worker.postMessage({kind:'stop'});await worker.terminate();
        const p=join(out,'messages.json');writeFileSync(p,JSON.stringify(messages,null,2));files.push(p);
      }
    }},
  ],[import.meta.filename,'target/debug/game-runtime.exe'],()=>files);
}
