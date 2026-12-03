import type {NativeControllerActorWire,NativeControllerWire} from '../contracts/native-controller-wire.ts';
import type {RuntimeSessionSummary} from '../workspace/workspace-types.ts';
import type {RuntimeControllerPublication,RuntimePublicationDelivery} from '../workspace/native-runtime-controller-transport.ts';
import {isPackedNativeControllerMetadata} from '../presentation/native-controller-wire.ts';
import {ownedNativeControllerWireMetadata} from '../resource-validation/native-controller-render.ts';

type Metadata = Readonly<Pick<NativeControllerWire,'catalog'|'observation'>>;
type Reuse = {
 version:'runtime-controller-layout-reuse/1';
 layoutSerial:number;
 publication:Omit<RuntimeControllerPublication,'controller'>;
 tick:number;
 values:ArrayBuffer;
};
export type RuntimeControllerPortDelivery = RuntimePublicationDelivery|Reuse;
type Layout = {
 serial:number; identity:string; catalog:NativeControllerWire['catalog'];
 actors:readonly NativeControllerActorWire[]; catalogKey:string; bytes:number;
};
const limit=256*1024;
const identity=(runtime:Pick<RuntimeSessionSummary,'sessionId'|'executionRevision'|'generation'>)=>
 JSON.stringify([runtime.sessionId,runtime.executionRevision,runtime.generation]);
function layout(metadata:Metadata,serial:number,owner:string):Layout|undefined {
 const {catalog,observation:{actors}}=metadata;
 const bytes=JSON.stringify({catalog,actors}).length*2+actors.length*256+4096;
 if(bytes>limit)return undefined;
 return{serial,identity:owner,catalog,actors,catalogKey:JSON.stringify(catalog),bytes};
}
const arrayEqual=(a:readonly string[],b:readonly string[])=>
 a===b||(a.length===b.length&&a.every((v,i)=>v===b[i]));
function sameActor(a:NativeControllerActorWire,b:NativeControllerActorWire){
 return a.version===b.version&&a.instance===b.instance&&a.sourceHash===b.sourceHash&&
  a.socketId===b.socketId&&a.constraintHash===b.constraintHash&&a.morphHash===b.morphHash&&a.morphBaseHash===b.morphBaseHash&&
  arrayEqual(a.boneIds,b.boneIds)&&arrayEqual(a.nodeIds,b.nodeIds)&&arrayEqual(a.poseIds,b.poseIds)&&arrayEqual(a.morphIds,b.morphIds);
}

/** One metadata baseline per private port. No numeric buffer or frame history. */
export class ControllerPortLayoutEncoder {
 #layout:Layout|undefined;
 clear(){this.#layout=undefined;}
 get work(){return{layouts:this.#layout?1:0,logicalBytes:this.#layout?.bytes??0,capacityBytes:limit};}
 encode(value:RuntimePublicationDelivery,serial:number):RuntimeControllerPortDelivery {
  const owner=identity(value.runtime);
  if(this.#layout?.identity!==owner)this.clear();
  if(value.version!=='runtime-controller-publication/1')return value;
  const wire=value.controller;
  if(!isPackedNativeControllerMetadata(wire)){this.clear();return value;}
  const o=wire.observation;
  // Lookalikes and changed identity continue through original full admission.
  if(o.session!==value.runtime.sessionId||
   o.revision!==value.runtime.executionRevision||o.tick!==value.runtime.tick){this.clear();return value;}
  const previous=this.#layout;
  if(previous&&previous.catalogKey===JSON.stringify(wire.catalog)&&previous.actors.length===o.actors.length&&
   o.actors.every((actor,i)=>sameActor(previous.actors[i]!,actor))){
   const {controller:_controller,...publication}=value;
   return{version:'runtime-controller-layout-reuse/1',layoutSerial:previous.serial,publication,tick:o.tick,values:wire.values};
  }
  this.#layout=layout(wire,serial,owner);
  return value;
 }
}

/** Expand before the original full admission. Commit only its successful output. */
export class ControllerPortLayoutDecoder {
 #layout:Layout|undefined;
 clear(){this.#layout=undefined;}
 get work(){return{layouts:this.#layout?1:0,logicalBytes:this.#layout?.bytes??0,capacityBytes:limit};}
 expand(value:RuntimeControllerPortDelivery,serial:number):RuntimePublicationDelivery {
  if(!value||typeof value!=='object'||value.version!=='runtime-controller-layout-reuse/1')return value;
  const previous=this.#layout,p=value.publication;
  if(!previous||Reflect.ownKeys(value).length!==5||
   !['version','layoutSerial','publication','tick','values'].every(k=>Object.hasOwn(value,k))||
   !Number.isSafeInteger(serial)||serial<=previous.serial||value.layoutSerial!==previous.serial||
   !p||p.version!=='runtime-controller-publication/1'||Object.hasOwn(p,'controller')||!p.runtime||
   identity(p.runtime)!==previous.identity||!Number.isSafeInteger(value.tick)||value.tick<0||
   value.tick!==p.runtime.tick||!(value.values instanceof ArrayBuffer))throw Error('RUNTIME_PORT_CONTROLLER_LAYOUT');
  return{...p,controller:{version:'native-controller-f64/1',catalog:previous.catalog,
   observation:{version:'native-animation-pose-observation/1',session:p.runtime.sessionId!,revision:p.runtime.executionRevision!,
    tick:value.tick,actors:previous.actors.map(a=>({...a,committedTick:value.tick}))},values:value.values}};
 }
 commit(value:RuntimeControllerPortDelivery,serial:number,state:RuntimeSessionSummary){
  const owner=identity(state);
  if(this.#layout?.identity!==owner)this.clear();
  if(value.version==='runtime-controller-layout-reuse/1')return;
  if(value.version!=='runtime-controller-publication/1')return;
  const metadata=ownedNativeControllerWireMetadata(state.renderSnapshot?.payload.controller);
  this.#layout=metadata?layout(metadata,serial,owner):undefined;
 }
}
