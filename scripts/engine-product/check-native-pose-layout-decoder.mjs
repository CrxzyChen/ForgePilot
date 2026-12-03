import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cpSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {deflateRawSync,inflateRawSync} from 'node:zlib';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {decodeCommittedPoseTransport} from '../../studio/runtime-host/adapters/native-animation-pose-transport.ts';
import {decodeCommittedPoseLayoutTransport} from '../../studio/runtime-host/adapters/native-pose-layout-transport.ts';
import {packNativeControllerRender} from '../../studio/presentation/native-controller-wire.ts';
import {ownNativeControllerRender} from '../../studio/resource-validation/native-controller-render.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';

const read = p => JSON.parse(readFileSync(p,'utf8'));
const contract = 'docs/development/contracts/N08-NATIVE-POSE-LAYOUT.json', beforePath = read(contract).before, before = read(beforePath);
const executable = before.sources.find(s=>s.source==='target/debug/game-runtime.exe').snapshot;
assert.equal(hashFile(executable),before.sources.find(s=>s.snapshot===executable).sha256);
const probePath = before.probe, probe = read(probePath);
const packetsPath = Object.keys(probe.hashes).find(p=>p.endsWith('original-packets.json'));
assert.equal(hashFile(packetsPath),probe.hashes[packetsPath]);
const packets = read(packetsPath);
const out = mkdtempSync(resolve('artifacts/engine-product/N08/native-pose-layout-decoder-')), root = join(out,'fixture');
const preparedPath = 'artifacts/engine-product/N08/studio-engine-profile-prepared-CVAAws/prepared.json', prepared=read(preparedPath);
for (const [p,h] of Object.entries(prepared.projectHashes)) assert.equal(hashFile(p),h);
cpSync(resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-CVAAws/fixture/mixed'),root,{recursive:true});
const deps = await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
let catalog;
const host = await NativeProjectSession.open(root,resolve(executable),{render:true,seed:1801,componentObservation:'presentation-audio2-components/1'});
try {catalog=structuredClone(host.renderSnapshot(1,0).payload.controller.catalog);}
finally {await host.close();}
assert(Object.values(host.transportResidency).every(v=>v===0));
const layoutId = layout => `pose-layout:${createHash('sha256').update(JSON.stringify(layout)).digest('hex')}`;
function factor(raw) {
  const layouts=[], byId=new Map();
  const actors=raw.observation.actors.map(({instance,committedTick,...layout})=>{
    const id=layoutId(layout);
    if(!byId.has(id)){byId.set(id,layout);layouts.push({id,layout});}
    return {instance,committedTick,layoutId:id};
  });
  return {...raw,version:'native-animation-pose-deflate-f64/2',observation:{...raw.observation,version:'native-animation-pose-layout-observation/1',actors},layouts};
}
const identity = raw => ({session:raw.observation.session,revision:raw.observation.revision,tick:raw.observation.tick});
const decode = (raw,requests) => decodeCommittedPoseLayoutTransport(raw,catalog,requests,identity(packets[0].pose));
const sample=factor(structuredClone(packets[0].pose)), requests=packets[0].actors;
function rekey(raw) {
  for (const entry of raw.layouts) {
    const previous=entry.id; entry.id=layoutId(entry.layout);
    for(const actor of raw.observation.actors) if(actor.layoutId===previous) actor.layoutId=entry.id;
  }
}
const files=[];
await runEngineGate('N08','engine-product-development/1','native-pose-layout-decoder','COMPLETE_LAYOUT_AND_NUMERIC_ADMISSION_NOT_PERFORMANCE_QUALIFICATION',[
  {id:'four-actual32actor-captures-share-one-layout-with-all-fields-and-f64-bytes-equal',run(){
    const rows=[], ids=new Set();
    for(const {pose,actors} of packets){
      const compact=factor(structuredClone(pose)),expected=decodeCommittedPoseTransport(pose,catalog,actors,identity(pose));
      const actual=decodeCommittedPoseLayoutTransport(compact,catalog,actors,identity(pose));
      assert.equal(compact.layouts.length,1);assert.equal(actual.observation.actors.length,32);ids.add(compact.layouts[0].id);
      assert.deepEqual(actual,expected);assert.deepEqual(packNativeControllerRender(actual),packNativeControllerRender(expected));
      assert(Buffer.byteLength(JSON.stringify(compact))<Buffer.byteLength(JSON.stringify(pose))*.3);
      rows.push({tick:pose.observation.tick,originalBytes:Buffer.byteLength(JSON.stringify(pose)),compactBytes:Buffer.byteLength(JSON.stringify(compact)),layouts:1});
    }
    assert.equal(ids.size,1);
    const path=join(out,'size-rows.json');writeFileSync(path,JSON.stringify(rows,null,2));files.push(path);
    return {rows,completeNumericalAndHeaderEquality:true,stableLayoutIdAcrossTicks:true};
  }},
  {id:'maximum32actors128nodes32distinct-layouts-signed-zero-and-stable-semantic-ids',run(){
    const expanded=structuredClone(decodeCommittedPoseTransport(packets[0].pose,catalog,requests,identity(packets[0].pose)));
    const matrix=[1,0,0,0,0,1,0,0,0,0,1,0,-0,0,0,1];
    expanded.observation.actors.forEach((actor,index)=>{
      const start=Object.keys(actor.nodeWorlds).length;
      for(let i=start;i<128;i++) {
        const id=`node:extra-${i}`;actor.nodeWorlds[id]=[...matrix];
        actor.poses[id]={translation:[-0,0,0],rotation:[0,0,0,1],scale:[1,1,1]};
      }
      actor.socketId=`socket:distinct-${index}`;actor.socketWorld[12]=-0;
    });
    const expected=ownNativeControllerRender(expanded),wire=packNativeControllerRender(expected);
    assert.equal(wire.values.byteLength,963072);
    const raw={version:'native-animation-pose-deflate-f64/1',observation:structuredClone(wire.observation),rawBytes:wire.values.byteLength,valuesBase64:deflateRawSync(new Uint8Array(wire.values),{level:1}).toString('base64')};
    const compact=factor(raw);assert.equal(compact.layouts.length,32);
    const actual=decode(compact,requests);assert.deepEqual(actual,expected);
    assert.deepEqual(packNativeControllerRender(actual),wire);
    compact.layouts.reverse();assert.deepEqual(decode(compact,requests),expected);
    assert(Object.is(actual.observation.actors[31].socketWorld[12],-0));
    return {actors:32,nodesPerActor:128,layouts:32,rawBytes:wire.values.byteLength,allMatrixPoseAndMorphBitsEqual:true,tableOrderIndependent:true,signedZero:true};
  }},
  {id:'layout-stream-identity-and-late-numeric-rejection-is-atomic-and-detached',run(){
    const accepted=decode(sample,requests),saved=packNativeControllerRender(accepted);
    const mutations=[
      r=>r.version='native-animation-pose-deflate-f64/1',r=>r.extra=true,r=>r.layouts=[],r=>r.layouts=Array(33).fill(r.layouts[0]),
      r=>r.layouts.push(structuredClone(r.layouts[0])),r=>r.layouts[0].extra=true,r=>r.layouts[0].id='pose-layout:'+ '0'.repeat(64),
      r=>r.layouts[0].layout.extra=true,r=>r.layouts[0].layout.version='wrong',r=>r.layouts[0].layout.socketId='socket:changed',
      r=>{r.layouts[0].layout.sourceHash='f'.repeat(64);rekey(r);},r=>{r.layouts[0].layout.morphBaseHash='f'.repeat(64);rekey(r);},
      r=>{r.layouts[0].layout.boneIds[15]=r.layouts[0].layout.boneIds[0];rekey(r);},
      r=>{r.layouts[0].layout.poseIds[0]='node:missing';rekey(r);},
      r=>{r.layouts[0].layout.morphIds[1]=r.layouts[0].layout.morphIds[0];rekey(r);},
      r=>r.layouts[0].layout.nodeIds=Array(129).fill('node:large'),r=>r.layouts[0].layout.socketId='socket:'+ 'x'.repeat(160),
      r=>r.layouts[0].layout.socketId='socket:é',r=>r.layouts[0].layout.poseIds.pop(),
      r=>{const entry=structuredClone(r.layouts[0]);entry.layout.socketId='socket:unused';entry.id=layoutId(entry.layout);r.layouts.push(entry);},
      r=>r.observation.version='wrong',r=>r.observation.extra=true,r=>r.observation.actors=[],r=>r.observation.actors=Array(33).fill(r.observation.actors[0]),
      r=>r.observation.actors[31].layoutId='pose-layout:'+ 'f'.repeat(64),r=>r.observation.actors[31].layoutId=0,
      r=>r.observation.actors[31].sourceHash='f'.repeat(64),r=>r.observation.actors[31].committedTick--,
      r=>r.observation.actors.reverse(),r=>r.observation.tick++,r=>r.observation.session='session:wrong',r=>r.observation.revision='wrong',
      r=>r.rawBytes=963073,r=>r.rawBytes--,r=>r.valuesBase64='!',
      r=>r.valuesBase64=Buffer.from(r.valuesBase64,'base64').subarray(0,-1).toString('base64'),
      r=>r.valuesBase64=Buffer.concat([Buffer.from(r.valuesBase64,'base64'),Buffer.from([0])]).toString('base64'),
    ];
    for(const n of [NaN,Infinity,-Infinity,2]) mutations.push(r=>{
      const bytes=inflateRawSync(Buffer.from(r.valuesBase64,'base64'));bytes.writeDoubleLE(n,bytes.length-8);r.valuesBase64=deflateRawSync(bytes,{level:1}).toString('base64');
    });
    for(const [i,mutate] of mutations.entries()) {
      const raw=structuredClone(sample);mutate(raw);assert.throws(()=>decode(raw,requests),`negative${i}`);
      assert.deepEqual(packNativeControllerRender(accepted),saved);
    }
    const reversed=structuredClone(requests).reverse(),singular=structuredClone(requests);singular[31].actorWorld.fill(0);
    assert.throws(()=>decode(sample,reversed));assert.throws(()=>decode(sample,singular));
    const caller=structuredClone(sample),owned=decode(caller,requests);
    caller.layouts[0].layout.boneIds[0]='bone:changed';caller.observation.actors[0].instance='animation-instance:changed';
    assert.deepEqual(packNativeControllerRender(owned),saved);
    const hostile=structuredClone(sample);
    hostile.layouts[0].layout.boneIds[Symbol.iterator]=()=>{throw Error('caller iterator must not run');};
    assert.deepEqual(packNativeControllerRender(decode(hostile,requests)),saved);
    const accessor=structuredClone(sample),id=accessor.observation.actors[31].layoutId;let reads=0;
    Object.defineProperty(accessor.observation.actors[31],'layoutId',{enumerable:true,get(){reads++;return id;}});
    assert.deepEqual(packNativeControllerRender(decode(accessor,requests)),saved);assert.equal(reads,1);
    return {negativeControls:mutations.length+2,previousPacketPreserved:true,callerIsolation:true,boundedIndexedLayoutSnapshot:true,referenceReadOnce:true};
  }},
],[...Object.keys(deps.metafile.inputs),contract,beforePath,probePath,packetsPath,executable,preparedPath,...Object.keys(prepared.projectHashes)],()=>files);
