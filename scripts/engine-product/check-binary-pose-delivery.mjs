import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cpSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {inflateRawSync} from 'node:zlib';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {decodeCommittedPoseBinaryTransport,decodeCommittedPoseLayoutTransport} from '../../studio/runtime-host/adapters/native-pose-layout-transport.ts';
import {packNativeControllerRender} from '../../studio/presentation/native-controller-wire.ts';
import {ownNativeControllerRender} from '../../studio/resource-validation/native-controller-render.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';

const read=p=>JSON.parse(readFileSync(p,'utf8')),buildPath=resolve(process.argv[2]),built=read(buildPath);
assert.equal(built.status,'PASS');
for(const[p,h]of Object.entries({...built.hashes,...built.binaries}))assert.equal(hashFile(p),h,p);
const executable=Object.keys(built.binaries).find(p=>p.endsWith('game-runtime.exe'));assert(executable);
const preparedPath='artifacts/engine-product/N08/studio-engine-profile-prepared-IvcSmY/prepared.json',prepared=read(preparedPath);
for(const[p,h]of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h,p);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/binary-pose-delivery-')),root=join(out,'fixture');
cpSync(prepared.project,root,{recursive:true});
const options={render:true,seed:1801,componentObservation:'presentation-audio2-components/1',collectCommitLedger:true,
 compilerBackend:{imageInspectorExecutable:join(prepared.app,'target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}};
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const idFor=layout=>`pose-layout:${createHash('sha256').update(JSON.stringify(layout)).digest('hex')}`;
function factor(wire) {
 const layouts=[],ids=new Set(),actors=structuredClone(wire.observation).actors.map(({instance,committedTick,...layout})=>{
  const id=idFor(layout);if(!ids.has(id)){ids.add(id);layouts.push({id,layout});}return{instance,committedTick,layoutId:id};});
 return{version:'native-animation-pose-binary-f64/1',observation:{...wire.observation,version:'native-animation-pose-layout-observation/1',actors},
  layouts,rawBytes:wire.values.byteLength,values:new Uint8Array(wire.values.slice(0))};
}
const files=[];let sample,catalog,requests,identity;
await runEngineGate('N08','engine-product-development/1','binary-pose-delivery','REAL_COMBINED_FRAME_FULL_ADMISSION_AND_FAILURE_RETIREMENT',[
 {id:'actual-combined-frame-equals-deflate-retry-and-retains-one-authoritative-commit',async run(){
  const client=new NativeRuntimeClient({executable,projectRoot:root}),request=client.request.bind(client);let command,latest;
  client.request=async(c,...args)=>{const result=await request(c,...args);if(c.op==='advance_controller'){command=structuredClone(c);latest=structuredClone(result);}return result;};
  const session=await NativeProjectSession.open(root,executable,{...options,client});
  try{
   const before=client.work;await session.advanceForHost([[]]);assert.equal(client.work.dispatchedRequests-before.dispatchedRequests,1);
   const actualBinaryReplyBytes=client.work.receivedBytes-before.receivedBytes;
   sample=latest.pose;catalog=session.renderSnapshot(1,1).payload.controller.catalog;requests=latest.actors;
   identity={session:latest.advance.session,revision:latest.advance.revision,tick:1};
   const repeated=await request(command,false,{binaryPose:true});
   assert.deepEqual(structuredClone(repeated),latest);assert.equal(session.commitLedger.commits.length,1);
   const deflate=await request({...command,delivery:'native-animation-pose-deflate-f64/2'});
   assert.deepEqual(deflate.advance,latest.advance);assert.deepEqual(deflate.actors,latest.actors);
   const decoded=inflateRawSync(Buffer.from(deflate.pose.valuesBase64,'base64'));
   assert.deepEqual(Buffer.from(sample.values),decoded);
   assert.deepEqual(sample.layouts,deflate.pose.layouts);assert.deepEqual(sample.observation,deflate.pose.observation);
   const binaryPacket=decodeCommittedPoseBinaryTransport(sample,catalog,requests,identity);
   const oldPacket=decodeCommittedPoseLayoutTransport(deflate.pose,catalog,requests,identity);
   assert.deepEqual(packNativeControllerRender(binaryPacket),packNativeControllerRender(oldPacket));
   const p=join(out,'sample.json');writeFileSync(p,JSON.stringify({tick:1,rawBytes:sample.rawBytes,layouts:sample.layouts.length,
    actualBinaryReplyBytes,completeF64BitsEqual:true},null,2));files.push(p);
   return{actors:32,exactRetry:true,formatOnlyRetrySameCommit:true,fullMetadataAndF64Equal:true};
  }finally{await session.close();assert(Object.values(session.transportResidency).every(v=>v===0));}
 }},
 {id:'maximum-layout-numeric-boundary-and-caller-mutation-remain-detached',run(){
  const expanded=structuredClone(decodeCommittedPoseBinaryTransport(sample,catalog,requests,identity));
  const matrix=[1,0,0,0,0,1,0,0,0,0,1,0,-0,0,0,1];
  expanded.observation.actors.forEach((actor,index)=>{
   for(let i=Object.keys(actor.nodeWorlds).length;i<128;i++){const id=`node:extra-${i}`;actor.nodeWorlds[id]=[...matrix];actor.poses[id]={translation:[-0,0,0],rotation:[0,0,0,1],scale:[1,1,1]};}
   actor.socketId=`socket:distinct-${index}`;actor.socketWorld[12]=-0;
  });
  const expected=packNativeControllerRender(ownNativeControllerRender(expanded)),raw=factor(expected);
  assert.equal(raw.rawBytes,963072);assert.equal(raw.layouts.length,32);
  const accepted=decodeCommittedPoseBinaryTransport(raw,catalog,requests,identity);
  assert.deepEqual(packNativeControllerRender(accepted),expected);
  raw.values.fill(0);raw.layouts[0].layout.boneIds[0]='bone:changed';
  assert.deepEqual(packNativeControllerRender(accepted),expected);assert(Object.is(accepted.observation.actors[31].socketWorld[12],-0));
  return{actors:32,nodes:128,layouts:32,bytes:963072,signedZero:true,callerMutationIsolated:true};
 }},
 {id:'bad-layout-identity-length-pin-and-late-nonfinite-rejected-without-mutating-accepted-pose',run(){
  const accepted=decodeCommittedPoseBinaryTransport(sample,catalog,requests,identity),saved=packNativeControllerRender(accepted);
  const mutations=[
   p=>p.version='wrong',p=>p.extra=true,p=>p.rawBytes++,p=>p.values=p.values.subarray(1),
   p=>p.values=new Uint8Array(new SharedArrayBuffer(p.rawBytes)),
   p=>p.layouts[0].id='pose-layout:'+'0'.repeat(64),p=>p.layouts.push(structuredClone(p.layouts[0])),p=>p.layouts=[],
   p=>p.observation.tick++,p=>p.observation.session='session:stale',p=>p.observation.actors[31].committedTick--,
   p=>p.observation.actors.reverse(),p=>p.layouts[0].layout.poseIds.pop(),
   p=>{const entry=p.layouts[0];entry.layout.morphBaseHash='f'.repeat(64);const old=entry.id;entry.id=idFor(entry.layout);for(const a of p.observation.actors)if(a.layoutId===old)a.layoutId=entry.id;},
   p=>new DataView(p.values.buffer,p.values.byteOffset,p.values.byteLength).setFloat64(p.rawBytes-8,NaN,true),
  ];
  for(const mutate of mutations){const raw=structuredClone(sample);mutate(raw);assert.throws(()=>decodeCommittedPoseBinaryTransport(raw,catalog,requests,identity));assert.deepEqual(packNativeControllerRender(accepted),saved);}
  return{negativeControls:mutations.length,lateLaneChecked:true,priorOwnedPoseUnchanged:true};
 }},
 {id:'actual-committed-corrupt-pose-retires-session-and-keeps-known-commit',async run(){
  const mutations=[
   r=>r.pose.layouts[0].id='pose-layout:'+'0'.repeat(64),
   r=>r.pose.observation.actors[31].committedTick--,
   r=>new DataView(r.pose.values.buffer,r.pose.values.byteOffset,r.pose.values.byteLength).setFloat64(r.pose.rawBytes-8,Infinity,true),
   r=>r.pose.rawBytes++,r=>r.pose.version='wrong',r=>r.pose.layouts=[],
  ];
  for(const mutate of mutations){
   const client=new NativeRuntimeClient({executable,projectRoot:root}),request=client.request.bind(client);let injected=false;
   client.request=async(c,...args)=>{const result=await request(c,...args);if(c.op==='advance_controller'){mutate(result);injected=true;}return result;};
   const session=await NativeProjectSession.open(root,executable,{...options,client});
   try{await assert.rejects(session.advanceForHost([[]]));assert(injected);assert.equal(session.commitLedger.commits.length,1);
    assert(Object.values(session.transportResidency).every(v=>v===0));await assert.rejects(session.advanceForHost([[]]));}
   finally{await session.close();}
  }
  return{negativeControls:mutations.length,knownCommitRetained:true,failedSessionCannotAdvance:true};
 }},
],[...Object.keys(deps.metafile.inputs),buildPath,...Object.keys(built.binaries),preparedPath,...Object.keys(prepared.projectHashes),'docs/development/contracts/N08-BINARY-POSE-FRAME.json'],()=>files);
