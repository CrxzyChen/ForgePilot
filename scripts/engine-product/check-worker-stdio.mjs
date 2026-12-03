import assert from 'node:assert/strict';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {createServer} from 'node:net';
import {randomUUID} from 'node:crypto';
import {openSync,closeSync,writeSync,read,mkdtempSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {WorkerNativePipeProcess,nativeWorkerPipeNames} from '../../studio/runtime-host/worker-native-pipe-process.ts';
import {spawnNativeWorkerPipes} from '../../studio/runtime-host/spawn-native-worker-pipes.ts';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {runEngineGate} from '../engine/evidence.ts';
const binary=resolve(process.argv[2]??'target/debug/game-runtime.exe');
if(!isMainThread){
  const state=new Int32Array(workerData.state),transport=new WorkerNativePipeProcess(message=>parentPort.postMessage(message));
  let received='',frames=0;
  transport.on('error',error=>{throw error;});transport.stdin.on('error',error=>{throw error;});
  transport.stdout.on('data',bytes=>{
    received+=bytes.toString('utf8');assert(received.length<=65536);
    while(received.includes('\n')){const i=received.indexOf('\n'),frame=JSON.parse(received.slice(0,i));received=received.slice(i+1);assert.equal(frame.ok,false);frames++;
      if(frames===1)parentPort.postMessage({kind:'ready-to-block'});
      else{Atomics.store(state,0,frames);Atomics.notify(state,0);}}
  });
  transport.on('close',()=>{parentPort.postMessage({kind:'retired',frames,work:transport.work,residency:transport.residency});parentPort.close();});
  parentPort.on('message',message=>{
    if(message.kind==='pid')transport.pid=message.pid;
    else if(message.kind==='close')transport.hostClosed(message.code,message.signal);
    else if(message.kind==='go')setTimeout(()=>transport.stdin.write('{}\n'),20);
    else if(message.kind==='stop')transport.kill();
  });
  transport.stdin.write('{}\n');
}else{
  assert.equal(process.platform,'win32');
  const out=mkdtempSync(resolve('artifacts/engine-product/N08/worker-stdio-check-')),files=[];
  const noResources=t=>assert.deepEqual(t.residency,{servers:0,sockets:0,queuedFrames:0,preparing:0});
  await runEngineGate('N08','engine-product-development/1','worker-stdio','DIRECT_WORKER_STREAMS_WITH_PARENT_PROCESS_OWNERSHIP_NOT_PERFORMANCE',[
    {id:'compiler-failure-and-immediate-cancel-create-no-child-or-retained-pipe',async run(){
      const sent=[],transport=new WorkerNativePipeProcess(m=>sent.push(m));
      const client=new NativeRuntimeClient({projectRoot:process.cwd(),executable:binary,transport});
      assert.equal(client.residency.childProcesses,0);await client.dispose();assert.deepEqual(sent,[]);noResources(transport);
      for(let i=0;i<8;i++){
        const t=new WorkerNativePipeProcess(m=>sent.push(m)),closed=new Promise(yes=>t.once('close',yes));t.on('error',e=>assert.fail(String(e)));
        t.stdin.write('{}\n');t.kill();await closed;noResources(t);assert.equal(t.stdin.write('late'),false);
      }
      assert.deepEqual(sent,[]);return{coldChildStarts:0,cancelledStarts:8,retainedHandles:0};
    }},
    {id:'descriptor-rejection-and-partial-parent-fd-open-release',async run(){
      for(const pipes of [null,{}, {version:'bad',token:randomUUID()}, {version:'native-worker-pipes/1',token:'../../file'}, {version:'native-worker-pipes/1',token:'x'.repeat(4096)}])assert.throws(()=>nativeWorkerPipeNames(pipes),/DESCRIPTOR_INVALID/);
      const descriptor={version:'native-worker-pipes/1',token:randomUUID()},[io]=nativeWorkerPipeNames(descriptor);
      const server=createServer(),retired=new Promise(yes=>server.once('close',yes));
      let connected=false;server.once('connection',socket=>{connected=true;server.close();socket.resume();});
      await new Promise(yes=>server.listen(io,yes));
      assert.throws(()=>spawnNativeWorkerPipes(binary,process.cwd(),descriptor));await retired;assert(connected);
      return{invalidDescriptors:5,partiallyOpenedParentFdClosed:true};
    }},
    {id:'host-exit-notification-waits-for-actual-stream-drain',async run(){
      const fds=[],expected='{"ok":false,"error":{"code":"fixture"}}\n';let output='',didClose=false;
      const t=new WorkerNativePipeProcess(message=>{
        if(message.kind!=='native-start')return;
        const names=nativeWorkerPipeNames(message.pipes);fds.push(openSync(names[0],'r+'),openSync(names[1],'w'));
        t.pid=123;
        read(fds[0],Buffer.alloc(64),0,64,null,(error,count,bytes)=>{
          assert.ifError(error);assert.equal(bytes.subarray(0,count).toString(),'{}\n');
          writeSync(fds[0],expected);t.hostClosed(0,null);assert.equal(didClose,false);
          for(const fd of fds)closeSync(fd);
        });
      });
      t.on('error',e=>assert.fail(String(e)));t.stdin.on('error',e=>assert.fail(String(e)));t.stdout.on('data',b=>{output+=b.toString();});
      const closed=new Promise(yes=>t.once('close',()=>{didClose=true;yes();}));t.stdin.write('{}\n');await closed;assert.equal(output,expected);noResources(t);
      assert.equal(t.work.pipeBytes,Buffer.byteLength(expected));return{allReplyBytesBeforeClose:true,retainedHandles:0};
    }},
    {id:'native-spawn-failure-closes-both-listeners-and-client-without-replay',async run(){
      let child,starts=0;const t=new WorkerNativePipeProcess(message=>{
        if(message.kind==='native-kill'){child?.kill();return;}
        starts++;child=spawnNativeWorkerPipes(join(out,'missing.exe'),process.cwd(),message.pipes);t.pid=child.pid;
        child.once('error',error=>t.emit('error',error));child.once('close',(code,signal)=>t.hostClosed(code,signal));
      });
      const client=new NativeRuntimeClient({projectRoot:process.cwd(),executable:binary,transport:t});
      await assert.rejects(client.request({op:'open'}),{code:'NATIVE_CLIENT_START'});await client.dispose();noResources(t);assert.equal(starts,1);
      assert.equal(client.residency.childProcesses,0);return{nativeStartAttempts:1,retainedHandles:0};
    }},
    {id:'actual-native-reply-arrives-in-worker-while-main-event-loop-is-blocked',async run(){
      const state=new SharedArrayBuffer(4),shared=new Int32Array(state),worker=new Worker(new URL(import.meta.url),{workerData:{state},execArgv:[],argv:[binary]});
      let child,childClosed=Promise.resolve(),ready,retired,blockedResult;const messages=[];
      const readyPromise=new Promise(yes=>{ready=yes;}),retiredPromise=new Promise(yes=>{retired=yes;});
      const failure=new Promise((_,no)=>worker.on('error',no));
      worker.on('message',message=>{
        messages.push(message);
        if(message.kind==='native-start'){
          child=spawnNativeWorkerPipes(binary,process.cwd(),message.pipes);
          childClosed=new Promise(yes=>child.once('close',(code,signal)=>{worker.postMessage({kind:'close',code,signal});yes();}));
          worker.postMessage({kind:'pid',pid:child.pid});
        }else if(message.kind==='native-kill')child.kill();
        else if(message.kind==='ready-to-block')ready();
        else if(message.kind==='retired')retired(message);
      });
      try{
        await Promise.race([readyPromise,failure,delay(10000).then(()=>{throw Error('Native worker readiness timeout');})]);
        assert.equal(Atomics.load(shared,0),0);worker.postMessage({kind:'go'});
        const started=performance.now();blockedResult=Atomics.wait(shared,0,0,2000);const blockedMs=performance.now()-started;
        assert.equal(blockedResult,'ok','Response must wake the blocked wait, not arrive before it starts');assert.equal(Atomics.load(shared,0),2);
        worker.postMessage({kind:'stop'});const report=await Promise.race([retiredPromise,failure]);await childClosed;assert.throws(()=>process.kill(child.pid,0));
        assert.deepEqual(report.residency,{servers:0,sockets:0,queuedFrames:0,preparing:0});assert.equal(report.frames,2);
        assert(!messages.some(m=>['native-write','native-data','native-data-ack'].includes(m.kind)));assert.equal(messages.filter(m=>m.kind==='native-start').length,1);
        return{pid:child.pid,responses:2,mainBlockedMs:blockedMs,waitResult:blockedResult,replyObservedWhileMainBlocked:true,rawStreamMessagesToMain:0,childRetired:true,work:report.work};
      }finally{
        child?.kill();await worker.terminate();const p=join(out,'blocked-main-messages.json');writeFileSync(p,JSON.stringify({messages,blockedResult},null,2));files.push(p);
      }
    }},
    {id:'separate-stream-cancel-and-partial-three-handle-open-release-all-resources',async run(){
      const sent=[];
      for(let i=0;i<8;i++){
        const t=new WorkerNativePipeProcess(m=>sent.push(m),'native-worker-pipes/2'),closed=new Promise(yes=>t.once('close',yes));
        t.on('error',e=>assert.fail(String(e)));t.stdin.write('{}\n');t.kill();await closed;noResources(t);
      }
      assert.deepEqual(sent,[]);
      const pipes={version:'native-worker-pipes/2',token:randomUUID()},names=nativeWorkerPipeNames(pipes),servers=[],retired=[];
      assert.equal(names.length,3);
      for(const name of names.slice(0,2)){const server=createServer(socket=>{server.close();socket.resume();});servers.push(server);
        retired.push(new Promise(yes=>server.once('close',yes)));await new Promise(yes=>server.listen(name,yes));}
      assert.throws(()=>spawnNativeWorkerPipes(binary,process.cwd(),pipes,['--run-loop']));await Promise.all(retired);
      return{cancelledStarts:8,partialOpenHandles:2,retainedHandles:0};
    }},
    {id:'separate-output-writes-complete-while-the-next-input-read-is-blocked',async run(){
      const expected='independent output\n';let output='',inputs=0,didClose=false;
      const t=new WorkerNativePipeProcess(message=>{
        if(message.kind!=='native-start')return;
        const names=nativeWorkerPipeNames(message.pipes),fds=[openSync(names[0],'r'),openSync(names[1],'w'),openSync(names[2],'w')];t.pid=123;
        read(fds[0],Buffer.alloc(64),0,64,null,(error,count,bytes)=>{
          assert.ifError(error);assert.equal(bytes.subarray(0,count).toString(),'first\n');inputs++;
          // This read remains pending while the separate stdout handle writes.
          read(fds[0],Buffer.alloc(64),0,64,null,(error,count,bytes)=>{
            assert.ifError(error);assert.equal(bytes.subarray(0,count).toString(),'second\n');inputs++;
            t.hostClosed(0,null);assert.equal(didClose,false);for(const fd of fds)closeSync(fd);
          });
          writeSync(fds[1],expected);t.stdin.write('second\n');
        });
      },'native-worker-pipes/2');
      t.on('error',e=>assert.fail(String(e)));t.stdin.on('error',e=>assert.fail(String(e)));t.stdout.on('data',b=>{output+=b.toString();});
      const closed=new Promise(yes=>t.once('close',()=>{didClose=true;yes();}));t.stdin.write('first\n');await closed;
      assert.equal(output,expected);assert.equal(inputs,2);noResources(t);return{blockedInputDidNotBlockOutput:true,inputs,retainedHandles:0};
    }},
  ],[import.meta.filename,'studio/runtime-host/worker-native-pipe-process.ts','studio/runtime-host/spawn-native-worker-pipes.ts','studio/runtime-host/native-session-host.ts','studio/workspace/runtime-session-worker.ts','studio/runtime-host/native-pipe-chunk.ts','studio/runtime-host/adapters/native-runtime-client.ts','docs/development/contracts/N08-WORKER-STDIO.json','docs/development/contracts/N08-RUN-LOOP-WORKER-PIPES.json',binary],()=>files);
}
