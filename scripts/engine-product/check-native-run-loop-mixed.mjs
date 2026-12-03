import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {build as bundle} from 'esbuild';
import {NativeRunLoopClient} from '../../studio/runtime-host/adapters/native-run-loop-client.ts';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {prepareNativeSessionDefinition} from '../../studio/compiler/native-project-loader.ts';
import {decodeCommittedPoseBinaryTransport} from '../../studio/runtime-host/adapters/native-pose-layout-transport.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';

const read=p=>JSON.parse(readFileSync(p,'utf8'));
const buildPath=resolve(process.argv[2]),built=read(buildPath);
assert.equal(built.status,'PASS');
for(const [p,h]of Object.entries({...built.hashes,...built.binaries}))assert.equal(hashFile(p),h,p);
const executable=Object.keys(built.binaries).find(p=>p.endsWith('game-runtime.exe'));assert(executable);
const preparedPath=resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-BHL3nb/prepared.json');
const prepared=read(preparedPath);for(const [p,h]of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h,p);
const root=prepared.project,backend={imageInspectorExecutable:join(prepared.app,'target/debug/ai-game-player.exe'),
  uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')};
const componentObservation='presentation-audio2-components/1';
const definition=prepareNativeSessionDefinition(root,'scripts/runtime.json',componentObservation,backend);
const source={...structuredClone(definition.command),seed:1801,component_observation:componentObservation,observe_timing:true};
const sourceHash=source.components.find(([,c])=>c.component_type==='animation:root-state')[1].value.sourceHash;
const actors=source.animation.roots.bindings.map(b=>({instance:b.instance,sourceHash}));
assert.equal(actors.length,32);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-run-loop-mixed-')),artifacts=[];
const save=(name,value)=>{const p=join(out,`${name}.json`);writeFileSync(p,JSON.stringify(value,null,2));artifacts.push(p);};
const deps=await bundle({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',
  packages:'external',write:false,metafile:true,logLevel:'silent'});
const advance=(id,tick,sequence=tick)=>({protocol:'native-session/6',session:id.session,revision:id.revision,
  sequence,expected_tick:tick,ticks:1,inputs:[[]]});
const control=(op,id)=>({op,session:id.session,revision:id.revision});
async function wait(predicate,client,timeout=20000) {
  const until=performance.now()+timeout;
  while(!predicate()) {if(client.failure)throw Error(`${client.failure.message}\n${client.stderr}`);
    if(performance.now()>until)throw Error('Native mixed scenario timed out');await delay(2);}
}
const summary=values=>{const sorted=[...values].sort((a,b)=>a-b);return{count:values.length,mean:values.reduce((a,b)=>a+b,0)/values.length,p95:sorted[Math.ceil(sorted.length*.95)-1],max:sorted.at(-1)};};
let catalog;
await runEngineGate('N08','engine-product-development/1','native-run-loop-mixed',
  'SAME_32_ACTOR_NATIVE_AND_POSE_LOAD_NOT_ORDINARY_WINDOW_QUALIFICATION',[
  {id:'real-controller-frame-all-f64-bits-and-checkpoint-match-existing-adapter',async run(){
    const session=await NativeProjectSession.open(root,executable,{render:true,seed:1801,componentObservation,compilerBackend:backend});
    try {await session.advanceForHost([[]]);catalog=session.renderSnapshot(1,1).payload.controller.catalog;}
    finally {await session.close();}
    const reference=new NativeRuntimeClient({projectRoot:root,executable}),events=[];
    const client=new NativeRunLoopClient({projectRoot:root,executable,event:e=>{events.push(e);if(e.event==='commit'&&e.serial%16===0)client.ack(e.serial);}});
    try {
      const a=await reference.request(source);
      const b=await client.request({op:'execute',request:{protocol:'native-session/6',command:source}});
      assert.equal(a.revision,b.revision);
      await client.request({op:'configure',advance:advance(b,0),actors});
      let bytes=0;
      for(let tick=0;tick<20;tick++) {
        const expected=await reference.request({op:'advance_controller',delivery:'native-animation-pose-binary-f64/1',
          request:{version:'native-advance-controller/1',advance:advance(a,tick),actors}},false,{binaryPose:true});
        await client.request(control('step',b));
        const e=events.filter(e=>e.event==='commit').at(-1);assert(e.ok,JSON.stringify(e.error));
        const actual=e.result;
        assert.equal(actual.advance.next_tick,tick+1);assert.equal(actual.advance.failure,null);
        assert.equal(actual.presentation_failure,null);
        assert.deepEqual(actual.advance.ticks,expected.advance.ticks);
        assert.deepEqual(actual.actors,expected.actors);
        assert.deepEqual(actual.pose.layouts,expected.pose.layouts);
        assert.deepEqual({...actual.pose.observation,session:a.session},expected.pose.observation);
        assert.deepEqual(actual.pose.values,expected.pose.values);bytes+=actual.pose.values.length;
        decodeCommittedPoseBinaryTransport(actual.pose,catalog,actual.actors,{...b,tick:tick+1});
      }
      const old=await reference.request({op:'checkpoint_physics',session:a.session,revision:a.revision});
      const next=await client.request({op:'execute',request:{protocol:'native-session/6',command:{op:'checkpoint_physics',session:b.session,revision:b.revision}}});
      assert.deepEqual(next,old);
      await client.request(control('close',b));assert.equal((await client.closed).code,0);
      save('exact-equivalence',{actors:32,ticks:20,allF64Bytes:bytes,worldDeltasEqual:true,physicalCheckpointEqual:true,pid:client.pid});
      return {actors:32,ticks:20,allF64Bytes:bytes,worldDeltasEqual:true,physicalCheckpointEqual:true};
    } finally {await reference.dispose();await client.dispose();assert.throws(()=>process.kill(client.pid,0),/ESRCH/);}
  }},
  {id:'600-native-autonomous-mixed-ticks-retain-complete-pose-admission',async run(){
    assert(catalog,'Exact-equivalence case must establish catalog');
    const rows=[],pauses=[];let identity,receivedBytes=0,highestAck=0;
    const client=new NativeRunLoopClient({projectRoot:root,executable,event:e=>{
      if(e.event==='paused'){pauses.push(e);return;}
      assert(e.ok,JSON.stringify(e.error));const r=e.result,a=r.advance;
      assert.equal(a.sequence,rows.length);assert.equal(a.start_tick,rows.length);
      assert.equal(a.next_tick,rows.length+1);assert.equal(a.failure,null);assert.equal(r.presentation_failure,null);
      assert.equal(r.actors.length,32);assert.equal(e.inputs.length,0);
      decodeCommittedPoseBinaryTransport(r.pose,catalog,r.actors,{...identity,tick:a.next_tick});
      receivedBytes+=r.pose.values.length;
      assert(rows.length<1024,'Bounded native timing collector');
      rows.push({tick:a.next_tick,completedAtNs:a.timing.records[0].completed_at_ns,simulationMs:a.timing.records[0].elapsed_ms,
        poseBytes:r.pose.values.length});
      if(e.serial%16===0){client.ack(e.serial);highestAck=e.serial;}
    }});
    try {
      identity=await client.request({op:'execute',request:{protocol:'native-session/6',command:source}});
      await client.request({op:'configure',advance:advance(identity,0),actors});
      await client.request(control('resume',identity));
      await wait(()=>rows.length>=600||pauses.length,client);
      assert.equal(pauses.length,0,JSON.stringify(pauses));
      await client.request(control('pause',identity));
      const committed=rows.length;await delay(40);assert.equal(rows.length,committed);
      if(client.receivedCommitSerial>highestAck)client.ack(client.receivedCommitSerial);
      await client.request(control('close',identity));const exit=await client.closed;assert.equal(exit.code,0,client.stderr);
      const measured=rows.slice(120,600),ns=measured.map(r=>Number(r.completedAtNs));
      const gaps=ns.slice(1).map((n,i)=>(n-ns[i])/1e6);
      const result={actors:32,objects:prepared.profile.objects,total:committed,warmup:120,measured:480,
        nativeGapMs:summary(gaps),simulationMs:summary(measured.map(r=>r.simulationMs)),meanHz:1000/summary(gaps).mean,
        receivedPoseBytes:receivedBytes,creditsEvery:16,exit,rows,qualification:'NOT_RUN',scope:'native+full pose decoder only; no window'};
      save('native-mixed-timing',result);
      return {...result,rows:undefined};
    } finally {await client.dispose();assert.throws(()=>process.kill(client.pid,0),/ESRCH/);}
  }},
],[...Object.keys(deps.metafile.inputs),buildPath,executable,preparedPath,...Object.keys(prepared.projectHashes),
  backend.imageInspectorExecutable,backend.uiFontPath,'docs/development/contracts/N08-NATIVE-RUN-LOOP.json',
  'docs/development/contracts/N08-NATIVE-RUN-LOOP-WAIT.json'],()=>artifacts);
