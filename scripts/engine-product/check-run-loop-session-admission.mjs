import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,cpSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {NativeRunLoopSessionClient} from '../../studio/runtime-host/adapters/native-run-loop-session-client.ts';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';

const read=p=>JSON.parse(readFileSync(p,'utf8'));
const buildPath=resolve(process.argv[2]),built=read(buildPath);
assert.equal(built.status,'PASS');
for(const[p,h]of Object.entries({...built.hashes,...built.binaries}))assert.equal(hashFile(p),h,p);
const executable=Object.keys(built.binaries).find(p=>p.endsWith('game-runtime.exe'));assert(executable);
const preparedPath=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-BHL3nb/prepared.json'),prepared=read(preparedPath);
for(const[p,h]of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h,p);
const root=prepared.project,options={render:true,seed:1801,componentObservation:'presentation-audio2-components/1',collectCommitLedger:true,
  compilerBackend:{imageInspectorExecutable:join(prepared.app,'target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}};
const selection={version:'native-run-loop/1'};
const out=mkdtempSync(resolve('artifacts/engine-product/N08/run-loop-session-')),artifacts=[];
const save=(name,value)=>{const p=join(out,name+'.json');writeFileSync(p,JSON.stringify(value,null,2));artifacts.push(p);};
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
async function open(project=root){const client=new NativeRunLoopSessionClient({projectRoot:project,executable});
  const session=await NativeProjectSession.open(project,executable,{...options,runLoop:selection,client});return{session,client};}
function empty(s){assert(Object.values(s.session.transportResidency).every(v=>v===0));
  assert(Object.values(s.client.streamResidency).every(v=>v===0));assert.throws(()=>process.kill(s.client.pid,0),/ESRCH/);}
const physical=(session,client)=>{const id=session.commitFrontier();return client.request({op:'checkpoint_physics',session:id.session,revision:id.revision});};
const stats=values=>{const ordered=[...values].sort((a,b)=>a-b);return{count:values.length,mean:values.reduce((a,b)=>a+b,0)/values.length,p95:ordered[Math.ceil(ordered.length*.95)-1],max:ordered.at(-1)};};
const scope=process.argv.includes('--final')?'REAL_SESSION_SHARED_ADMISSION_AND_LIFECYCLE_NOT_ORDINARY_QUALIFICATION':'BASELINE';
await runEngineGate('N08','engine-product-development/1','run-loop-session-admission',scope,[
  {id:'same-mixed-world-and-controller-match-requested-session-at-every-tick',async run(){
    const s=await open(),referenceClient=new NativeRuntimeClient({projectRoot:root,executable}),reference=await NativeProjectSession.open(root,executable,{...options,client:referenceClient});
    try{
      for(let tick=0;tick<20;tick++){
        await reference.advanceForHost([[]]);const commit=await s.session.stepRunLoop();assert.equal(commit.summary.next_tick,tick+1);
        const a=s.session.renderSnapshot(1,1),b=reference.renderSnapshot(1,1);
        // Session identity is deliberately distinct; all actual render fields,
        // layout and numerical pose lanes must otherwise remain equal.
        const normalize=v=>{if(Array.isArray(v))return v.map(normalize);if(v&&typeof v==='object'&&!ArrayBuffer.isView(v))
          return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,k==='session'||k==='sessionId'?'session:comparison':normalize(x)]));return v;};
        assert.deepEqual(normalize(a),normalize(b));
      }
      assert.deepEqual(await physical(s.session,s.client),await physical(reference,referenceClient));
      assert.equal(s.session.commitLedger.commits.length,20);
      return{ticks:20,actors:32,fullRenderAndCheckpointEqual:true};
    }finally{await reference.close();await s.session.close();empty(s);assert.equal(s.session.commitLedger.status,'COMPLETE');}
  }},
  {id:'actual-input-tick-is-retained-through-pending-consumer-and-explicit-cancellation',async run(){
    const s=await open();try{
      await s.session.resumeRunLoop();
      const pending=s.session.takeRunLoopCommit();
      const value={action:'input:neutral',phase:'value',value:0.75};
      const accepted=await s.session.queueRunLoopInput(value);value.value=999;
      let commit=await pending;while(!commit?.inputs.some(i=>i.token===accepted.token))commit=await s.session.takeRunLoopCommit();
      assert.equal(commit.summary.start_tick,accepted.tick);assert.deepEqual(commit.inputs,[accepted]);assert.equal(accepted.input.value,0.75);
      await s.session.pauseRunLoop();
      const referenceClient=new NativeRuntimeClient({projectRoot:root,executable});
      const reference=await NativeProjectSession.open(root,executable,{...options,client:referenceClient});
      try{for(let tick=0;tick<s.session.tick;tick++)await reference.advanceForHost([tick===accepted.tick?[accepted.input]:[]]);
        assert.deepEqual(await physical(s.session,s.client),await physical(reference,referenceClient));
      }finally{await reference.close();}
      const cancelled=await s.session.queueRunLoopInput({action:'input:neutral',phase:'value',value:0});
      await assert.rejects(s.session.checkpoint(),e=>e.code==='RUN_INPUTS_PENDING');
      assert.deepEqual(await s.session.cancelRunLoopInputs(),[cancelled]);
      assert.equal(s.client.streamResidency.inputs,0);
      const before=s.session.tick;const stepped=await s.session.stepRunLoop();assert.equal(stepped.summary.next_tick,before+1);
      return{accepted,appliedTick:commit.summary.start_tick,cancelled,coldReadRejectedWithPendingInput:true};
    }finally{await s.session.close();empty(s);}
  }},
  {id:'pause-bypasses-waiting-read-and-close-drains-complete-native-frontier',async run(){
    const observations=[];
    for(let i=0;i<4;i++){
      const s=await open();try{
        await s.session.resumeRunLoop();
        const consumer=s.session.takeRunLoopCommit().catch(e=>e);
        if(i%2===0){const paused=await s.session.pauseRunLoop();const read=await consumer;
          assert(!(read instanceof Error));assert.equal(s.session.tick,paused.boundary.tick);
          const tick=s.session.tick;await delay(40);assert.equal(s.session.tick,tick);await s.session.resumeRunLoop();}
        await s.session.close();const read=await consumer;
        if(read instanceof Error)assert.equal(read.code,'NATIVE_LIFECYCLE_CLOSED');
        assert.equal(s.session.commitLedger.status,'COMPLETE');assert(s.session.runLoopRetirement);
        observations.push({ticks:s.session.tick,retirement:s.session.runLoopRetirement,pid:s.client.pid});empty(s);
      }finally{await s.session.close();}
    }
    save('lifecycle',observations);return{races:4,allFrontiersDrained:true,allPidsRetired:true};
  }},
  {id:'physical-restore-replaces-session-and-resets-sequence-with-explicit-cancellation',async run(){
    const s=await open();try{
      await s.session.stepRunLoop();const before=s.session.commitFrontier();
      const snapshot=await s.client.request({op:'checkpoint_physics',session:before.session,revision:before.revision});
      const input=await s.session.queueRunLoopInput({action:'input:neutral',phase:'value',value:1});
      assert.deepEqual(await s.session.cancelRunLoopInputs(),[input]);await s.session.restore(snapshot);
      const commit=await s.session.stepRunLoop();assert.equal(commit.summary.sequence,0);assert.equal(commit.summary.start_tick,1);
      assert.notEqual(commit.summary.session,before.session);assert.equal(s.session.commitLedger.status,'INVALID');
      assert.equal(s.session.commitLedger.failure,'WORLD_RESTORED');
      return{newIdentity:true,restoredTick:1,nextSequence:0,priorLedgerInvalidated:true};
    }finally{await s.session.close();empty(s);}
  }},
  {id:'corrupt-stream-pose-keeps-known-commit-and-retires-without-credit',async run(){
    const mutations=[r=>r.pose.layouts[0].id='pose-layout:'+'0'.repeat(64),
      r=>r.pose.observation.actors[31].committedTick--,
      r=>new DataView(r.pose.values.buffer,r.pose.values.byteOffset,r.pose.values.byteLength).setFloat64(r.pose.rawBytes-8,Infinity,true)];
    for(const mutate of mutations){const s=await open(),next=s.client.next.bind(s.client);let injected=false;
      s.client.next=async()=>{const lease=await next();if(lease){mutate(lease.event.result);injected=true;}return lease;};
      try{await assert.rejects(s.session.stepRunLoop());assert(injected);assert.equal(s.session.commitLedger.commits.length,1);
        assert.equal(s.session.commitLedger.status,'INVALID');assert.equal(s.client.admittedSerial,0);
        await assert.rejects(s.session.resumeRunLoop());
      }finally{await s.session.close().catch(()=>{});empty(s);}
    }return{negativeControls:3,knownCommitRetained:true,unadmittedCredit:0,failedResumeRejected:true};
  }},
  {id:'native-process-loss-wakes-reader-and-invalidates-unconfirmed-ledger',async run(){
    const s=await open();try{
      await s.session.resumeRunLoop();const pending=s.session.takeRunLoopCommit();
      const rejected=assert.rejects(pending);await s.client.dispose();await rejected;
      assert.equal(s.session.commitLedger.status,'INVALID');await assert.rejects(s.session.resumeRunLoop());
      return{pendingReadRejected:true,unknownFrontierInvalidated:true};
    }finally{await s.session.close().catch(()=>{});empty(s);}
  }},
  {id:'guest-failure-is-known-uncommitted-and-does-not-leave-a-reader-hanging',async run(){
    const project=join(out,'failed-guest');cpSync(root,project,{recursive:true});
    const source=join(project,'scripts/combined.ts');writeFileSync(source,"import {defineSystem} from '@aigame/sdk';\nexport const update=defineSystem({onFixedUpdate(){throw Error('EXPECTED_RUN_LOOP_GUEST_FAILURE');}});\n");artifacts.push(source);
    const s=await open(project);try{
      const snapshot=await physical(s.session,s.client),id=s.session.commitFrontier();
      const result=await s.session.stepRunLoop();assert.equal(result.summary.committedTicks,0);assert(result.summary.failure);
      assert.equal(s.session.tick,0);assert.equal(s.session.commitLedger.status,'INVALID');
      await assert.rejects(s.session.takeRunLoopCommit(),e=>e.code==='NATIVE_LIFECYCLE_FAILED');
      await assert.rejects(s.session.resumeRunLoop(),e=>e.code==='NATIVE_LIFECYCLE_FAILED');
      await s.session.pauseRunLoop();await s.session.restore(snapshot);
      const restored=await s.session.stepRunLoop();assert.notEqual(restored.summary.session,id.session);assert.equal(restored.summary.sequence,0);
      return{failedTickNotCommitted:true,failedReadRejected:true,replacementIdentity:true,solverRestore:true};
    }finally{await s.session.close();empty(s);}
  }},
  {id:'600-autonomous-ticks-through-real-session-world-and-pose-admission',async run(){
    const s=await open(),rows=[];try{
      const before=s.client.work;await s.session.resumeRunLoop();
      for(let i=0;i<600;i++){const commit=await s.session.takeRunLoopCommit();assert(commit,'Unexpected autonomous pause');
        assert.equal(commit.summary.next_tick,i+1);assert.equal(commit.summary.failure,null);assert.equal(commit.summary.committedTicks,1);
        const row=commit.summary.timing.records[0];rows.push({tick:i+1,completedAtNs:row.completed_at_ns,simulationMs:row.elapsed_ms});}
      const paused=await s.session.pauseRunLoop();assert.equal(s.session.tick,paused.boundary.tick);
      const work={requests:s.client.work.dispatchedRequests-before.dispatchedRequests};
      assert(work.requests<50,'Per-Tick continuation requests must not return');
      await s.session.close();empty(s);assert.equal(s.session.commitLedger.status,'COMPLETE');
      const measured=rows.slice(120),ns=measured.map(r=>Number(r.completedAtNs)),gaps=ns.slice(1).map((n,i)=>(n-ns[i])/1e6);
      const result={total:s.session.tick,warmup:120,measured:480,actors:32,objects:prepared.profile.objects,
        nativeGapMs:stats(gaps),simulationMs:stats(measured.map(r=>r.simulationMs)),meanHz:1000/stats(gaps).mean,work,ledger:s.session.commitLedger,rows,
        qualification:'NOT_RUN',ordinaryAdopted:false,scope:'existing NativeProjectSession admission; no window'};
      save('session-timing',result);return{...result,rows:undefined,ledger:undefined};
    }finally{await s.session.close();}
  }},
],[...Object.keys(deps.metafile.inputs),buildPath,executable,preparedPath,...Object.keys(prepared.projectHashes),
  options.compilerBackend.imageInspectorExecutable,options.compilerBackend.uiFontPath,'docs/development/contracts/N08-RUN-LOOP-SESSION-ADMISSION.json'],()=>artifacts);
