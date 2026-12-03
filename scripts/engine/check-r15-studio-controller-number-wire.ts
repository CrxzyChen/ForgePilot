import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {packNativeControllerRender,unpackNativeControllerRender} from '../../studio/presentation/native-controller-wire.ts';
import {copyNativeControllerRender,isOwnedNativeControllerRender,isOwnedPresentationControllerMatrix,ownNativeControllerRender,ownTransferredPresentationNativeControllerRender} from '../../studio/resource-validation/native-controller-render.ts';
import {materializePresentationControllerNumbers} from '../../studio/resource-validation/native-controller-number-admission.ts';
import {runEngineGate,hashFile} from './evidence.ts';
const baselinePath='artifacts/engine-functional/R15/studio-controller-number-wire-before/run-Wr43Yi/result.json';
const baseline=JSON.parse(readFileSync(baselinePath,'utf8'));assert.equal(baseline.status,'PASS');
const detail=baseline.cases[0].details,validators=Object.keys(detail.validators),frames:string[]=detail.frames;
const frozen=validators.map((p:string)=>join(dirname(baselinePath),baseline.sourceSnapshots[detail.validators[p]]));
for(let i=0;i<validators.length;i++)assert.equal(hashFile(frozen[i]!),baseline.hashes[detail.validators[validators[i]]]);
mkdirSync('artifacts/engine-functional/r15-controller-number-wire',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-number-wire/run-')),oracle=join(output,'original.mjs');
await build({stdin:{contents:readFileSync(frozen[0]!,'utf8'),loader:'ts',resolveDir:resolve(dirname(validators[0])),sourcefile:'native-controller-render.ts'},bundle:true,platform:'node',format:'esm',packages:'external',outfile:oracle,logLevel:'silent',plugins:[{name:'original-pose',setup(api){api.onLoad({filter:/native-animation-pose\.ts$/},a=>a.path===resolve(validators[1])?{contents:readFileSync(frozen[1]!,'utf8'),loader:'ts',resolveDir:resolve(dirname(validators[1]))}:undefined);}}]});
const old=await import(pathToFileURL(oracle).href);
const packets=frames.map(p=>{assert.equal(hashFile(p),baseline.hashes[p]);return JSON.parse(readFileSync(p,'utf8')).payload.controller;});
function equalBits(a:unknown,b:unknown):number {
 if(typeof a==='number'){assert.equal(typeof b,'number');assert(Object.is(a,b));const x=new DataView(new ArrayBuffer(8)),y=new DataView(new ArrayBuffer(8));x.setFloat64(0,a,true);y.setFloat64(0,b as number,true);assert.equal(x.getBigUint64(0,true),y.getBigUint64(0,true));return 1;}
 if(a&&typeof a==='object'){assert(b&&typeof b==='object');assert.deepEqual(Object.keys(a),Object.keys(b));let count=0;for(const k of Object.keys(a))count+=equalBits((a as any)[k],(b as any)[k]);return count;}
 assert.equal(a,b);return 0;
}
await runEngineGate('R15','r15-render-animation/1','studio-controller-number-wire','CONSTRUCTION',[
 {id:'original-complete-fields-bitwise-roundtrip-and-signed-zero-no-source-or-buffer-alias',run(){let fields=0,bytes=0;
  for(const packet of packets){const original=old.copyNativeControllerRender(packet),wire=packNativeControllerRender(packet),decoded=unpackNativeControllerRender(structuredClone(wire));
   assert(isOwnedNativeControllerRender(decoded));fields+=equalBits(original,decoded);bytes+=wire.values.byteLength;
   const before=structuredClone(decoded);new DataView(wire.values).setFloat64(0,NaN,true);assert.deepEqual(decoded,before);assert.deepEqual(packet,original);assert.throws(()=>unpackNativeControllerRender(wire));
  }
  const signed=structuredClone(packets[0]),actor=signed.observation.actors[31];actor.boneWorlds['bone:joint15'][3]=-0;actor.poses['bone:joint15'].translation[0]=-0;actor.deformation.morphWeights[Object.keys(actor.deformation.morphWeights)[0]]=-0;
  const signedWire=packNativeControllerRender(signed),signedDecoded=unpackNativeControllerRender(signedWire);fields+=equalBits(old.copyNativeControllerRender(signed),signedDecoded);
  signed.observation.actors[31].boneWorlds['bone:joint15'][0]=NaN;assert(Number.isFinite(signedDecoded.observation.actors[31]!.boneWorlds['bone:joint15']![0]));
  return{frames:packets.length,actors:32,bitwiseNumericFields:fields,numericBytes:bytes,signedZero:true,detachedBuffer:true,mutableCallerUnfrozen:true};
 }},
 {id:'original-matrix-quaternion-morph-pin-negative-cases-all-actors-and-bones',run(){let rejected=0;const packet=packets.at(-1);
  for(let actor=0;actor<32;actor++)for(let bone=0;bone<16;bone++)for(const field of ['matrix','rotation','weight','pin']){
   const bad=structuredClone(packet),a=bad.observation.actors[actor],key=Object.keys(a.boneWorlds)[bone];
   if(field==='matrix')a.boneWorlds[key][0]=NaN;if(field==='rotation')a.poses[key].rotation=[0,0,0,0];if(field==='weight')a.deformation.morphWeights[Object.keys(a.deformation.morphWeights)[0]]=2;if(field==='pin')a.deformation.morphBaseHash='a'.repeat(64);
   assert.throws(()=>old.copyNativeControllerRender(bad));assert.throws(()=>copyNativeControllerRender(bad));assert.throws(()=>packNativeControllerRender(bad));rejected++;
  }return{rejected,originalAdmissionPreserved:true};
 }},
 {id:'untrusted-wire-last-actor-last-byte-order-identity-pins-and-byte-limits-reject-atomically',run(){const original=packNativeControllerRender(packets.at(-1));let accepted=unpackNativeControllerRender(original),rejected=0;
  const stable=accepted;const mutations:Array<(w:any)=>void>=[
   w=>w.extra=true,w=>w.version='unknown',w=>w.observation.extra=true,w=>w.observation.version='unknown',w=>w.observation.tick++,w=>w.observation.session='wrong',w=>w.observation.revision='',
   w=>w.observation.actors.push(w.observation.actors[0]),w=>w.observation.actors[31].extra=true,w=>w.observation.actors[31].version='native-animation-pose-snapshot/1',
   w=>w.observation.actors[31].instance=w.observation.actors[0].instance,w=>w.observation.actors[31].sourceHash='a'.repeat(64),w=>w.observation.actors[31].committedTick++,
   w=>w.observation.actors[31].nodeIds.push('node:extra'),w=>w.observation.actors[31].boneIds[15]=w.observation.actors[31].boneIds[0],w=>w.observation.actors[31].poseIds[0]='node:missing',
   w=>w.observation.actors[31].morphBaseHash='a'.repeat(64),w=>w.observation.actors[31].socketId='wrong',w=>w.values=new SharedArrayBuffer(w.values.byteLength),
   w=>w.values=w.values.slice(0,-1),w=>w.values=new ArrayBuffer(w.values.byteLength+1),w=>w.values=new ArrayBuffer(963073),
   w=>new DataView(w.values).setFloat64(w.values.byteLength-8,NaN,true),w=>new DataView(w.values).setFloat64(w.values.byteLength-8,2,true),
   w=>structuredClone(w.values,{transfer:[w.values]}),
  ];
  for(const [index,mutate] of mutations.entries()){const wire=structuredClone(original);mutate(wire);assert.throws(()=>{accepted=unpackNativeControllerRender(wire)},'mutation '+index);assert.equal(accepted,stable);rejected++;}
  // Keyed pose dictionaries have no additional order constraint: retain the
  // original validator's legal arbitrary key order with its corresponding lanes.
  const reordered=structuredClone(packets[0]);reordered.observation.actors[31].poses=Object.fromEntries(Object.entries(reordered.observation.actors[31].poses).reverse());
  equalBits(old.copyNativeControllerRender(reordered),unpackNativeControllerRender(packNativeControllerRender(reordered)));
  const max=structuredClone(packets[0]);for(const a of max.observation.actors){while(Object.keys(a.nodeWorlds).length<128){const id='node:wire-'+Object.keys(a.nodeWorlds).length;a.nodeWorlds[id]=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];a.poses[id]={translation:[0,0,0],rotation:[0,0,0,1],scale:[1,1,1]};}}
  const maximum=packNativeControllerRender(max);assert.equal(maximum.values.byteLength,963072);equalBits(old.copyNativeControllerRender(max),unpackNativeControllerRender(maximum));
  const over=structuredClone(max);over.observation.actors[31].nodeWorlds['node:overflow']=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];over.observation.actors[31].poses['node:overflow']={translation:[0,0,0],rotation:[0,0,0,1],scale:[1,1,1]};assert.throws(()=>packNativeControllerRender(over));
  const empty=structuredClone(packets[0]);empty.observation.actors=[];const emptyWire=packNativeControllerRender(empty);assert.equal(emptyWire.values.byteLength,0);equalBits(empty,unpackNativeControllerRender(emptyWire));
  const detached=packNativeControllerRender(empty);structuredClone(detached.values,{transfer:[detached.values]});assert.throws(()=>unpackNativeControllerRender(detached),e=>e instanceof Error&&'code'in e&&(e as any).code==='NATIVE_CONTROLLER_WIRE_INVALID');
  return{rejected:rejected+2,previousAcceptedPacketRetained:true,maximumNumericBytes:963072,emptyPacket:true,detachedEmptyBufferStructuredFailure:true};
 }},
 {id:'presentation-matrix-proof-is-private-frozen-detached-and-not-inherited-by-copies',run(){
  let matrices=0,forgeries=0;
  for(const packet of packets){
   const wire=packNativeControllerRender(packet),decoded=unpackNativeControllerRender(wire);
   for(const actor of decoded.observation.actors)for(const matrix of Object.values(actor.boneWorlds)){
    assert(Object.isFrozen(matrix));assert(isOwnedPresentationControllerMatrix(matrix));matrices++;
    assert(!isOwnedPresentationControllerMatrix(structuredClone(matrix)));
    assert(!isOwnedPresentationControllerMatrix(Object.freeze([...matrix])));forgeries+=2;
   }
   const first=Object.values(decoded.observation.actors[0]!.boneWorlds)[0]!,before=[...first];
   new DataView(wire.values).setFloat64(0,NaN,true);assert.deepEqual(first,before);
   const callerWire=packNativeControllerRender(packet),unowned=materializePresentationControllerNumbers(callerWire);
   assert(!isOwnedPresentationControllerMatrix(Object.values(unowned.actors[0]!.boneWorlds)[0]));forgeries++;
   const canonical=ownNativeControllerRender(packet);
   assert(!isOwnedPresentationControllerMatrix(Object.values(canonical.observation.actors[0]!.boneWorlds)[0]));forgeries++;
   const transferred=packNativeControllerRender(packet),alias=transferred.values,owned=ownTransferredPresentationNativeControllerRender(transferred);
   assert.equal(alias.byteLength,0);assert(isOwnedPresentationControllerMatrix(Object.values(owned.observation.actors[0]!.boneWorlds)[0]));
  }
  return{frames:packets.length,matrices,forgeries,callerBufferDetached:true,transferredAliasDetached:true};
 }}
],['scripts/engine/check-r15-studio-controller-number-wire.ts','studio/contracts/native-controller-wire.ts','studio/presentation/native-controller-wire.ts','studio/resource-validation/native-controller-number-admission.ts',...validators,'docs/design/R15-STUDIO-CONTROLLER-NUMBER-WIRE-CONTRACT.json',baselinePath,...frozen,...frames],()=>[oracle]);
