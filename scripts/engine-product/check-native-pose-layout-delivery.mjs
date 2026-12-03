import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {cpSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {PlayerSaveStore} from '../../studio/runtime-host/player-save-store.ts';
import {decodeCommittedPoseTransport} from '../../studio/runtime-host/adapters/native-animation-pose-transport.ts';
import {decodeCommittedPoseLayoutTransport} from '../../studio/runtime-host/adapters/native-pose-layout-transport.ts';
import {packNativeControllerRender} from '../../studio/presentation/native-controller-wire.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const contract='docs/development/contracts/N08-NATIVE-POSE-LAYOUT.json',beforePath=read(contract).before,before=read(beforePath);
const frozen=before.sources.find(s=>s.source==='target/debug/game-runtime.exe');assert.equal(hashFile(frozen.snapshot),frozen.sha256);
const preparedPath='artifacts/engine-product/N08/studio-engine-profile-prepared-CVAAws/prepared.json',prepared=read(preparedPath);
for(const [p,h] of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-pose-layout-delivery-')),root=join(out,'fixture'),executable=resolve('target/debug/game-runtime.exe');
cpSync(resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-CVAAws/fixture/mixed'),root,{recursive:true});
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const options={render:true,seed:1801,componentObservation:'presentation-audio2-components/1',collectCommitLedger:true};
const idFor=layout=>`pose-layout:${createHash('sha256').update(JSON.stringify(layout)).digest('hex')}`;
function factor(pose){
  const layouts=[],ids=new Set();
  const actors=pose.observation.actors.map(({instance,committedTick,...layout})=>{
    const id=idFor(layout);if(!ids.has(id)){ids.add(id);layouts.push({id,layout});}return{instance,committedTick,layoutId:id};
  });
  return{...pose,version:'native-animation-pose-deflate-f64/2',observation:{...pose.observation,version:'native-animation-pose-layout-observation/1',actors},layouts};
}
function normalize(value){
  const owned=structuredClone(value);
  function visit(row){if(!row||typeof row!=='object'||row instanceof ArrayBuffer||ArrayBuffer.isView(row))return;
    for(const key of Object.keys(row)){if(['session','sessionId'].includes(key))row[key]='session:comparison';else visit(row[key]);}}
  visit(owned);return owned;
}
const files=[];let sampleCommand;
await runEngineGate('N08','engine-product-development/1','native-pose-layout-delivery','REAL_CURRENT_NATIVE_LAYOUT_DELIVERY_NOT_PERFORMANCE_QUALIFICATION',[
  {id:'ordinary64tick32actor-combined-layout-v2-equals-explicit-v1-and-frozen-reference-physics',async run(){
    const client=new NativeRuntimeClient({projectRoot:root,executable}),request=client.request.bind(client);let latest;
    client.request=async command=>{const result=await request(command);if(command.op==='advance_controller'){
      assert.equal(command.delivery,'native-animation-pose-deflate-f64/2');latest=structuredClone(result);sampleCommand=structuredClone(command);
    }return result;};
    const sessions=[],rows=[],store=new PlayerSaveStore(join(out,'saves'),'fixture:pose-layout');
    try{
      const current=await NativeProjectSession.open(root,executable,{...options,client});sessions.push(current);
      const old=await NativeProjectSession.open(root,resolve(frozen.snapshot),options);sessions.push(old);
      for(let tick=1;tick<=64;tick++){
        latest=undefined;const work=current.transportWork;
        const a=await current.advanceForHost([[]]);
        const nativeV2CompoundBytes=current.transportWork.receivedBytes-work.receivedBytes;
        const b=await old.advanceForHost([[]],true);
        assert(latest);assert.equal(latest.pose.version,'native-animation-pose-deflate-f64/2');assert.equal(latest.pose.layouts.length,1);
        const {timing:ta,...av}=a.summary,{timing:tb,...bv}=b.summary;
        assert.equal(ta.records.length,1);assert.equal(tb.records.length,1);assert.deepEqual(normalize(av),normalize(bv));
        assert.equal(current.transportWork.dispatchedRequests-work.dispatchedRequests,1);
        assert.deepEqual(normalize(current.renderSnapshot(1,tick)),normalize(old.renderSnapshot(1,tick)));
        assert.deepEqual(normalize(current.audioSnapshot()),normalize(old.audioSnapshot()));
        for(const doc of current.uiCatalog?.documents??[])assert.deepEqual(normalize(current.uiStateSnapshot(doc.id)),normalize(old.uiStateSnapshot(doc.id)));
        const {session,revision}=latest.advance,identity={session,revision,tick};
        const retryBytes=current.transportWork.receivedBytes;
        const repeated=await request({...sampleCommand,delivery:'native-animation-pose-deflate-f64/1'});
        const nativeV1CompoundBytes=current.transportWork.receivedBytes-retryBytes;
        assert.deepEqual(repeated.advance,latest.advance);assert.deepEqual(latest.pose,factor(repeated.pose));
        assert(nativeV2CompoundBytes<nativeV1CompoundBytes*.5);
        const v1=await request({op:'observe_animation_poses',delivery:'native-animation-pose-deflate-f64/1',request:{
          version:'native-animation-pose-observation/1',session,revision,expected_tick:tick,actors:latest.actors}});
        assert.deepEqual(latest.pose,factor(v1));
        const packet=current.renderSnapshot(1,tick).payload.controller;assert.equal(packet.observation.actors.length,32);
        assert.deepEqual(packNativeControllerRender(decodeCommittedPoseTransport(v1,packet.catalog,latest.actors,identity)),packNativeControllerRender(packet));
        const v2=await request({op:'observe_animation_poses',delivery:'native-animation-pose-deflate-f64/2',request:{
          version:'native-animation-pose-observation/1',session,revision,expected_tick:tick,actors:latest.actors}});
        assert.deepEqual(v2,latest.pose);
        assert.deepEqual(packNativeControllerRender(decodeCommittedPoseLayoutTransport(v2,packet.catalog,latest.actors,identity)),packNativeControllerRender(packet));
        const size=v=>Buffer.byteLength(JSON.stringify(v));
        const row={tick,v1PoseBytes:size(v1),v2PoseBytes:size(v2),v1CompoundBytes:size({...latest,pose:v1}),v2CompoundBytes:size(latest),
          nativeV1CompoundBytes,nativeV2CompoundBytes,formatOnlyRetryPreservesExactAdvance:true};
        assert(row.v2PoseBytes<row.v1PoseBytes*.3);rows.push(row);
      }
      await current.savePersistent(store,'current');await old.savePersistent(store,'frozen');
      assert.equal(store.read('current').dataVersion,3);assert.deepEqual(store.read('current'),store.read('frozen'));
      files.push(join(out,'saves/current.json'),join(out,'saves/frozen.json'));
    }finally{for(const session of sessions)await session.close();}
    assert(sessions.every(session=>Object.values(session.transportResidency).every(v=>v===0)));
    const path=join(out,'byte-rows.json');writeFileSync(path,JSON.stringify(rows,null,2));files.push(path);
    return{ticks:64,actors:32,explicitV1AndV2CompleteBytesEqual:true,frozenPrechangeCompletePresentationAndPhysicsEqual:true,rows};
  }},
  {id:'corrupt-layout-in-real-combined-reply-retires-session-and-preserves-known-commit',async run(){
    const mutations=[
      r=>r.pose.layouts[0].id='pose-layout:'+'0'.repeat(64),
      r=>r.pose.observation.actors[31].layoutId='pose-layout:'+'f'.repeat(64),
      r=>r.pose.layouts.push(structuredClone(r.pose.layouts[0])),
      r=>r.pose.layouts=[],
      r=>r.pose.layouts[0].layout.poseIds.pop(),
      r=>r.pose.observation.actors[31].committedTick--,
      r=>{const entry=r.pose.layouts[0];const oldId=entry.id;entry.layout.morphBaseHash='f'.repeat(64);entry.id=idFor(entry.layout);
        for(const actor of r.pose.observation.actors)if(actor.layoutId===oldId)actor.layoutId=entry.id;},
      r=>{const entry=structuredClone(r.pose.layouts[0]);entry.layout.socketId='socket:unused';entry.id=idFor(entry.layout);r.pose.layouts.push(entry);},
    ];
    for(const mutate of mutations){
      const client=new NativeRuntimeClient({projectRoot:root,executable}),request=client.request.bind(client);let injected=false;
      client.request=async command=>{const result=await request(command);if(command.op==='advance_controller'){mutate(result);injected=true;}return result;};
      const session=await NativeProjectSession.open(root,executable,{...options,client});
      try{await assert.rejects(session.advanceForHost([[]]));assert(injected);assert.equal(session.commitLedger.commits.length,1);
        assert(Object.values(session.transportResidency).every(v=>v===0));}
      finally{await session.close();}
    }
    return{negativeControls:mutations.length,knownCommittedTickPreserved:true,closedOnPresentationFailure:true};
  }},
  {id:'unsupported-frozen-binary-rejects-explicit-new-delivery-without-fallback',run(){
    assert(sampleCommand);const child=spawnSync(resolve(frozen.snapshot),[],{input:JSON.stringify({protocol:'native-session/6',command:sampleCommand})+'\n',encoding:'utf8',windowsHide:true,timeout:15000});
    assert(!child.error);assert.equal(child.status,0);const response=JSON.parse(child.stdout);assert.equal(response.ok,false);assert.match(response.error.detail,/unknown field.*delivery/u);
    const path=join(out,'unsupported-binary.json');writeFileSync(path,JSON.stringify({exit:child.status,response,stderr:child.stderr},null,2));files.push(path);
    return{explicitUnsupportedRejected:true,noRetryOrFallback:true};
  }},
],[...Object.keys(deps.metafile.inputs),executable,frozen.snapshot,contract,beforePath,preparedPath,...Object.keys(prepared.projectHashes)],()=>files);
