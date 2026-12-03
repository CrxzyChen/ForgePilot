import type {NativeControllerWire,NativeControllerActorWire}from'../contracts/native-controller-wire.ts';
import {ownNativeControllerRender,copyOwnedNativeControllerWire,ownPresentationNativeControllerRender}from'../resource-validation/native-controller-render.ts';
import {ProjectError}from'../contracts/project.ts';
const maxBytes=32*(16*16+128*16+(16+128)*10+16+2)*8;
function fail():never {throw new ProjectError('NATIVE_CONTROLLER_WIRE_INVALID','Invalid private controller number transport.');}
const lanes=(a:NativeControllerActorWire)=>a.boneIds.length*16+a.nodeIds.length*16+a.poseIds.length*10+16+a.morphIds.length;
const packedMetadata = new WeakSet<object>();
/** Read-only proof for immutable metadata emitted by the complete packer. */
export const isPackedNativeControllerMetadata = (value: unknown): boolean =>
 !!value && typeof value === 'object' && packedMetadata.has(value);
function packed(value: NativeControllerWire): NativeControllerWire {
 packedMetadata.add(value);return value;
}
/** Pack all original numeric fields, never resample, quantize or omit a pose. */
export function packNativeControllerRender(value:unknown):NativeControllerWire {
 const encoded=copyOwnedNativeControllerWire(value);if(encoded)return packed(encoded);
 const packet=ownNativeControllerRender(value),observation=packet.observation;
 const actors=observation.actors.map(p=>{
  const d=p.deformation!;
  return Object.freeze({version:'native-animation-pose-snapshot/2' as const,instance:p.instance,sourceHash:p.sourceHash,committedTick:p.committedTick,
   boneIds:Object.freeze(Object.keys(p.boneWorlds)),nodeIds:Object.freeze(Object.keys(p.nodeWorlds)),poseIds:Object.freeze(Object.keys(p.poses)),
   socketId:p.socketId,constraintHash:d.constraintHash,morphHash:d.morphHash,morphBaseHash:d.morphBaseHash,morphIds:Object.freeze(Object.keys(d.morphWeights))});
 });
 const bytes=actors.reduce((n,a)=>n+lanes(a)*8,0);if(bytes>maxBytes)fail();
 const values=new ArrayBuffer(bytes),view=new DataView(values);let cursor=0;
 const put=(numbers:readonly number[])=>{for(const n of numbers){view.setFloat64(cursor,n,true);cursor+=8;}};
 for(let i=0;i<actors.length;i++){const a=actors[i]!,p=observation.actors[i]!;
  for(const id of a.boneIds)put(p.boneWorlds[id]!);for(const id of a.nodeIds)put(p.nodeWorlds[id]!);
  for(const id of a.poseIds){const local=p.poses[id]!;put(local.translation);put(local.rotation);put(local.scale);}
  put(p.socketWorld);put(a.morphIds.map(id=>p.deformation!.morphWeights[id]!));
 }
 if(cursor!==bytes)fail();
 return packed(Object.freeze({version:'native-controller-f64/1',catalog:packet.catalog,
  observation:Object.freeze({version:'native-animation-pose-observation/1',session:observation.session,revision:observation.revision,tick:observation.tick,actors:Object.freeze(actors)}),values}));
}
/** Every received buffer is untrusted. Complete original validation precedes ownership. */
export function unpackNativeControllerRender(value:unknown):ReturnType<typeof ownNativeControllerRender> {
 return ownPresentationNativeControllerRender(value);
}
