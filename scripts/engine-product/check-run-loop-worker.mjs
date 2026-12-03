import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'esbuild';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {NativeSessionHost as CoreHost} from '../../studio/runtime-host/native-session-host.ts';
import {createHostPresentationDecoders} from '../../studio/presentation/host-presentation-decoders.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';

const read=p=>JSON.parse(readFileSync(p,'utf8')),buildPath=resolve(process.argv[2]),built=read(buildPath);
assert.equal(built.status,'PASS');for(const[p,h]of Object.entries({...built.hashes,...built.binaries}))assert.equal(hashFile(p),h,p);
const executable=Object.keys(built.binaries).find(p=>p.endsWith('game-runtime.exe'));assert(executable);
const preparedPath=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-BHL3nb/prepared.json'),prepared=read(preparedPath);
for(const[p,h]of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h,p);
const root=prepared.project,out=mkdtempSync(resolve('artifacts/engine-product/N08/run-loop-worker-')),artifacts=[];
const save=(name,data)=>{const p=join(out,name+'.json');writeFileSync(p,JSON.stringify(data,null,2));artifacts.push(p);};
const options={render:true,seed:1801,componentObservation:'presentation-audio2-components/1',collectCommitLedger:true,
  compilerBackend:{imageInspectorExecutable:join(prepared.app,'target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}};
const workerPath=resolve('studio/workspace/runtime-session-worker.ts');
const deps=await build({entryPoints:[import.meta.filename,workerPath],bundle:true,platform:'node',format:'esm',packages:'external',outdir:'unused',write:false,metafile:true,logLevel:'silent'});
const faultWorker=join(out,'fault-worker.ts');
const faultSource=readFileSync(workerPath,'utf8').replace(/from (['"])(\.[^'"]+)\1/g,(_m,_q,p)=>'from '+JSON.stringify(new URL(p,pathToFileURL(workerPath)).href));
writeFileSync(faultWorker,faultSource+"\nport.on('message',m=>{if(m.kind==='request'&&m.op==='runLoopInput')process.exit(71);});\n");artifacts.push(faultWorker);
async function open({fault=false,commit=()=>{},paused=()=>{}}={}){
  const host=fault?await CoreHost.open(root,executable,{...options,runLoop:{version:'native-run-loop/1'}},{workerUrl:pathToFileURL(faultWorker),decoders:createHostPresentationDecoders})
    :await NativeSessionHost.open(root,executable,{...options,runLoop:{version:'native-run-loop/1'}});
  const failures=[];host.installRunLoopConsumer({commit,paused,failed:e=>failures.push(e)});return{host,failures,pid:host.pid};
}
async function close(s){await s.host.close('retire-compiler');assert.deepEqual(s.host.residency,{worker:0,native:0,requests:0});assert.throws(()=>process.kill(s.pid,0),/ESRCH/);}
async function until(predicate,timeout=10000){const end=performance.now()+timeout;while(!predicate()){if(performance.now()>end)throw Error('Run-loop Worker condition timed out');await delay(2);}}
const normalized=v=>{if(Array.isArray(v))return v.map(normalized);if(v&&typeof v==='object'&&!ArrayBuffer.isView(v)&&!(v instanceof ArrayBuffer))
  return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,k==='session'||k==='sessionId'?'session:comparison':normalized(x)]));return v;};
const stats=values=>{const sorted=[...values].sort((a,b)=>a-b);return{count:values.length,mean:values.reduce((a,b)=>a+b,0)/values.length,p95:sorted[Math.ceil(sorted.length*.95)-1],max:sorted.at(-1)};};
try{await runEngineGate('N08','engine-product-development/1','run-loop-worker','BASELINE',[
  {id:'streamed-worker-presentation-matches-existing-worker-at-every-step',async run(){
    const commits=[],s=await open({commit:c=>commits.push(c)}),reference=await NativeSessionHost.open(root,executable,options);
    try{for(let tick=0;tick<12;tick++){
      await reference.advanceSummary([[]]);const result=await s.host.stepRunLoop();assert.equal(commits.length,tick+1);assert.equal(result.serial,commits.at(-1).serial);
      assert.deepEqual(normalized(s.host.renderSnapshot(1,1)),normalized(reference.renderSnapshot(1,1)));
      assert.deepEqual(normalized(s.host.audioSnapshot()),normalized(reference.audioSnapshot()));
      assert.deepEqual(normalized(s.host.takeUiStateChanges()),normalized(reference.takeUiStateChanges()));
    }
    const state=await s.host.runLoopState();assert(Object.values(state.delivery).every(n=>n===0));
    return{ticks:12,renderAudioUiEqual:true,independentNativeHandles:process.platform==='win32'};
    }finally{await reference.close('retire-compiler');await close(s);assert.equal(s.host.commitLedger.status,'COMPLETE');}
  }},
  {id:'actual-input-acceptance-precedes-applied-stream-and-cancellation-remains-explicit',async run(){
    const accepted=new Map(),applied=[],early=[],s=await open({commit:c=>{for(const input of c.inputs){if(!accepted.has(input.token))early.push(input);applied.push(input);}}});
    try{await s.host.resumeRunLoop();for(let index=0;index<40;index++){
      const input={action:'input:neutral',phase:'value',value:index/40};const row=await s.host.queueRunLoopInput(input);accepted.set(row.token,row);input.value=999;await delay(8);
    }
    await until(()=>applied.length===40||s.failures.length);assert.equal(s.failures.length,0);assert.equal(early.length,0);
    assert.deepEqual(applied,[...accepted.values()]);const boundary=await s.host.pauseRunLoop();assert.equal(boundary.tick,s.host.tick);
    const cancelled=await s.host.queueRunLoopInput({action:'input:neutral',phase:'value',value:0},true);
    assert.deepEqual(await s.host.cancelRunLoopInputs(),[cancelled]);
    save('input-order',{accepted:[...accepted.values()],applied,early});return{accepted:40,applied:40,early:0,cancelled:1};
    }finally{await close(s);}
  }},
  {id:'pause-close-races-drain-stream-and-compiler-reuse-does-not-reuse-world',async run(){
    const observations=[];
    for(let index=0;index<4;index++){
      const commits=[],automatic=[],s=await open({commit:c=>commits.push(c),paused:p=>automatic.push(p)});
      try{
        const resume=s.host.resumeRunLoop();
        if(index%2){const pause=s.host.pauseRunLoop();await resume;const boundary=await pause;assert.equal(boundary.tick,commits.length);await s.host.resumeRunLoop();}
        else await resume;
        if(index===2)await delay(80);
        await close(s);assert.equal(s.failures.length,0);assert.equal(automatic.length,0);
        const ledger=s.host.commitLedger;assert.equal(ledger.status,'COMPLETE');assert.equal(ledger.commits.length,commits.length);
        observations.push({commits:commits.length,session:ledger.session,pid:s.pid});
      }finally{await s.host.close('retire-compiler');}
    }
    const first=await open();await first.host.stepRunLoop();await first.host.close();assert.throws(()=>process.kill(first.pid,0),/ESRCH/);
    const second=await open();await second.host.stepRunLoop();await close(second);
    assert.notEqual(first.host.commitLedger.session,second.host.commitLedger.session);assert.equal(second.host.commitLedger.commits.length,1);
    save('lifetimes',observations);return{races:4,allDrained:true,reusedCompilerNewWorld:true};
  }},
  {id:'parent-retires-native-process-when-session-worker-exits-during-input',async run(){
    const s=await open({fault:true});try{
      await s.host.resumeRunLoop();await assert.rejects(s.host.queueRunLoopInput({action:'input:neutral',phase:'value',value:1}));
      await until(()=>s.failures.length>0);assert.equal(s.failures[0].code,'NATIVE_HOST_WORKER_EXIT');
      assert.notEqual(s.host.commitLedger?.status,'COMPLETE');return{workerExit:71,unconfirmedReceiptRejected:true,pid:s.pid};
    }finally{await close(s);}
  }},
  {id:'throwing-and-async-commit-consumers-fail-without-confirmed-delivery',async run(){
    for(const commit of [()=>{throw Error('EXPECTED_CONSUMER_FAILURE');},async()=>{}]){
      const s=await open({commit});try{await assert.rejects(s.host.stepRunLoop());await until(()=>s.failures.length>0);
        assert.notEqual(s.host.commitLedger?.status,'COMPLETE');
      }finally{await close(s);}
    }return{negativeConsumers:2,allRetired:true};
  }},
  {id:'blocked-parent-exhausts-bounded-credit-and-retires-instead-of-dropping-commits',async run(){
    const commits=[],s=await open({commit:c=>commits.push(c)});try{
      await s.host.resumeRunLoop();Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,1800);
      await until(()=>s.failures.length>0);assert.equal(s.failures[0].code,'NATIVE_RUN_DELIVERY_LIMIT');assert(commits.length<=64);
      assert.notEqual(s.host.commitLedger?.status,'COMPLETE');return{deliveredBeforeFailure:commits.length,limit:64,failedInsteadOfDropping:true};
    }finally{await close(s);}
  }},
  {id:'600-autonomous-ticks-cross-existing-worker-and-parent-without-per-tick-pull',async run(){
    const rows=[],s=await open({commit:c=>{assert(rows.length<1024);assert.equal(c.summary.failure,null);assert.equal(c.summary.next_tick,rows.length+1);
      rows.push({tick:c.summary.next_tick,completedAtNs:c.summary.timing.records[0].completed_at_ns,simulationMs:c.summary.timing.records[0].elapsed_ms});}});
    try{const before=await s.host.runLoopState();await s.host.resumeRunLoop();await until(()=>rows.length>=600||s.failures.length,20000);
      assert.equal(s.failures.length,0);const boundary=await s.host.pauseRunLoop();assert.equal(boundary.tick,rows.length);
      const after=await s.host.runLoopState();assert(Object.values(after.delivery).every(n=>n===0));
      const nativeRequests=after.native.dispatchedRequests-before.native.dispatchedRequests;assert(nativeRequests<50);
      await close(s);assert.equal(s.host.commitLedger.status,'COMPLETE');assert.equal(s.host.commitLedger.commits.length,rows.length);
      const measured=rows.slice(120,600),ns=measured.map(r=>Number(r.completedAtNs)),gaps=ns.slice(1).map((n,i)=>(n-ns[i])/1e6);
      const result={total:rows.length,warmup:120,measured:480,actors:32,objects:prepared.profile.objects,nativeRequests,
        parentTickPullRequests:0,nativeGapMs:stats(gaps),simulationMs:stats(measured.map(r=>r.simulationMs)),meanHz:1000/stats(gaps).mean,
        ledger:s.host.commitLedger,transportWork:s.host.transportWork,rows,qualification:'NOT_RUN',ordinaryAdopted:false,scope:'real session Worker and parent; no Studio window'};
      save('worker-timing',result);return{...result,ledger:undefined,rows:undefined};
    }finally{await s.host.close('retire-compiler');}
  }},
],[...Object.keys(deps.metafile.inputs),buildPath,executable,preparedPath,...Object.keys(prepared.projectHashes),
  options.compilerBackend.imageInspectorExecutable,options.compilerBackend.uiFontPath,
  'docs/development/contracts/N08-RUN-LOOP-WORKER-DELIVERY.json','docs/development/contracts/N08-RUN-LOOP-WORKER-PIPES.json'],()=>artifacts);
}finally{await NativeSessionHost.shutdownIdleWorkers();}
