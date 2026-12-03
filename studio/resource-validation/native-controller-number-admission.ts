import type {NativeControllerWire,NativeControllerActorWire} from '../contracts/native-controller-wire.ts';
import type {NativeControllerResourceCatalog} from '../contracts/native-controller-resources.ts';
import type {NativeAnimationPoseObservation,NativeAnimationPoseSnapshot} from '../contracts/native-animation-pose.ts';
import {ProjectError} from '../contracts/project.ts';

const maxBytes=32*(16*16+128*16+(16+128)*10+16+2)*8;
function fail(code='NATIVE_CONTROLLER_WIRE_INVALID'):never {
 throw new ProjectError(code,code==='NATIVE_ANIMATION_POSE_INVALID'?'Invalid committed animation pose.':code==='NATIVE_CONTROLLER_RENDER_INVALID'?'Invalid controller render packet.':'Invalid private controller number transport.');
}
function record(value:unknown,keys:readonly string[]):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value))fail();const r=value as Record<string,unknown>;
 if(Object.keys(r).length!==keys.length||keys.some(k=>!Object.hasOwn(r,k)))fail();return r;
}
const retainedLabels = new Map<string, readonly string[]>();
const retainedLabelOwners = new WeakSet<readonly string[]>();
// The copy itself must satisfy every label invariant before it can be reused.
// Ownership alone is insufficient: a caller iterator may differ from its indices.
const validatedLabelCopies = new WeakSet<readonly string[]>();
const labelMembership = new WeakMap<readonly string[], ReadonlySet<string>>();
const combinedMembership: {bones:readonly string[];nodes:readonly string[];members:ReadonlySet<string>}[] = [];
// Proofs retain no label arrays. Only the private detached interned arrays can
// carry a successful structural check; numeric lanes are always checked below.
const admittedLayouts = new WeakMap<readonly string[], WeakMap<readonly string[], WeakSet<readonly string[]>>>();
const admittedMorphLabels = new WeakSet<readonly string[]>();
function rememberLayout(a:NativeControllerActorWire):void {
 if(![a.boneIds,a.nodeIds,a.poseIds].every(ids=>retainedLabelOwners.has(ids)))return;
 let nodes=admittedLayouts.get(a.boneIds);
 if(!nodes){nodes=new WeakMap();admittedLayouts.set(a.boneIds,nodes);}
 let poses=nodes.get(a.nodeIds);
 if(!poses){poses=new WeakSet();nodes.set(a.nodeIds,poses);}
 poses.add(a.poseIds);
}
function ids(value:unknown,max:number,exact?:number):readonly string[]{
 if(Array.isArray(value)&&validatedLabelCopies.has(value)){
  if(value.length>max||(exact!==undefined&&value.length!==exact))fail();
  return value;
 }
 if(!Array.isArray(value)||value.length>max||(exact!==undefined&&value.length!==exact)
  ||value.some(v=>typeof v!=='string'||v.length>160)||new Set(value).size!==value.length)fail();
 // Preserve the original iterable copy before reuse: caller iterators/getters
 // remain untrusted and cannot establish metadata ownership.
 const copied=[...value];
 if(copied.length>max||copied.some(v=>typeof v!=='string'||v.length>160))return copied;
 const key=max+'/'+exact+'/'+copied.length+'/'+(copied[0]??'');
 const retained=retainedLabels.get(key);
 if(retained&&retained.length===copied.length&&copied.every((v,i)=>v===retained[i]))return retained;
 const owned=Object.freeze(copied);retainedLabels.delete(key);
 if(retainedLabels.size>=64)retainedLabels.delete(retainedLabels.keys().next().value!);
 retainedLabels.set(key,owned);retainedLabelOwners.add(owned);
 if((exact===undefined||owned.length===exact)&&new Set(owned).size===owned.length)validatedLabelCopies.add(owned);
 return owned;
}
function membersOf(ids:readonly string[]):ReadonlySet<string>{
 if(!retainedLabelOwners.has(ids))return new Set(ids);
 let members=labelMembership.get(ids);if(!members){members=new Set(ids);labelMembership.set(ids,members);}return members;
}
function combinedMembers(bones:readonly string[],nodes:readonly string[]):ReadonlySet<string>{
 if(!retainedLabelOwners.has(bones)||!retainedLabelOwners.has(nodes))return new Set([...bones,...nodes]);
 const retained=combinedMembership.find(entry=>entry.bones===bones&&entry.nodes===nodes);if(retained)return retained.members;
 const members=new Set([...bones,...nodes]);if(combinedMembership.length>=64)combinedMembership.shift();combinedMembership.push({bones,nodes,members});return members;
}
const semanticMatchers: Readonly<Record<string, RegExp>> = Object.freeze({
 'session': /^session:[a-z0-9][a-z0-9_./-]*$/u,
 'animation-instance': /^animation-instance:[a-z0-9][a-z0-9_./-]*$/u,
 'bone': /^bone:[a-z0-9][a-z0-9_./-]*$/u,
 'node': /^node:[a-z0-9][a-z0-9_./-]*$/u,
 'socket': /^socket:[a-z0-9][a-z0-9_./-]*$/u,
 'morph': /^morph:[a-z0-9][a-z0-9_./-]*$/u,
});
const semantic=(v:unknown,prefix:string):v is string=>typeof v==='string'&&v.length<=160&&semanticMatchers[prefix]!.test(v);
const hash=(v:string)=>/^[a-f0-9]{64}$/u.test(v);
const lanes=(a:NativeControllerActorWire)=>a.boneIds.length*16+a.nodeIds.length*16+a.poseIds.length*10+16+a.morphIds.length;

/** Complete encoded admission. This returns data, never a render ownership mark.
 * The owner supplies its original catalog validator and retains the detached
 * result privately. No public/caller buffer becomes owned by this function. */
export function admitNativeControllerNumbers(value:unknown,copyCatalog:(v:unknown)=>NativeControllerResourceCatalog):NativeControllerWire {
 return admitNumbers(value,copyCatalog,false);
}
/** Trusted receiver only: consume an unexposed transferred Worker buffer.
 * Detach all input aliases; the returned buffer remains private to admission. */
export function admitTransferredNativeControllerNumbers(value:unknown,copyCatalog:(v:unknown)=>NativeControllerResourceCatalog):NativeControllerWire {
 return admitNumbers(value,copyCatalog,true);
}
function admitNumbers(value:unknown,copyCatalog:(v:unknown)=>NativeControllerResourceCatalog,transferred:boolean):NativeControllerWire {
 const wire=record(value,['version','catalog','observation','values']),input=wire.values;
 if(wire.version!=='native-controller-f64/1'||!(input instanceof ArrayBuffer)||input.byteLength>maxBytes)fail();
 const o=record(wire.observation,['version','session','revision','tick','actors']);
 if(o.version!=='native-animation-pose-observation/1'||!Array.isArray(o.actors)||o.actors.length>32)fail();
 const actors=o.actors.map(raw=>{
  const a=record(raw,['version','instance','sourceHash','committedTick','boneIds','nodeIds','poseIds','socketId','constraintHash','morphHash','morphBaseHash','morphIds']);
  if(a.version!=='native-animation-pose-snapshot/2')fail();
  for(const k of ['instance','sourceHash','socketId','constraintHash','morphHash','morphBaseHash'])if(typeof a[k]!=='string'||(a[k] as string).length>160)fail();
  if(!Number.isSafeInteger(a.committedTick)||(a.committedTick as number)<0)fail();
  return{version:'native-animation-pose-snapshot/2' as const,instance:a.instance as string,sourceHash:a.sourceHash as string,committedTick:a.committedTick as number,
   boneIds:ids(a.boneIds,16,16),nodeIds:ids(a.nodeIds,128),poseIds:ids(a.poseIds,144,16+(a.nodeIds as unknown[]).length),socketId:a.socketId as string,
   constraintHash:a.constraintHash as string,morphHash:a.morphHash as string,morphBaseHash:a.morphBaseHash as string,morphIds:ids(a.morphIds,2,2)};
 });
 const bytes=actors.reduce((n,a)=>n+lanes(a)*8,0);if(input.byteLength!==bytes)fail();
 let values:ArrayBuffer,view:DataView;
 try{
  if(transferred){if(input.resizable)fail();values=structuredClone(input,{transfer:[input]});}
  else{values=new ArrayBuffer(bytes);new Uint8Array(values).set(new Uint8Array(input));}
  view=new DataView(values);
 }catch{fail();}
 // Match the eager decoder's finite-lane gate before catalog/pose admission.
 for(let offset=0;offset<bytes;offset+=8)if(!Number.isFinite(view.getFloat64(offset,true)))fail();
 const catalog=copyCatalog(wire.catalog);
 if(!semantic(o.session,'session')||typeof o.revision!=='string'||o.revision.length<1||o.revision.length>256
  ||!Number.isSafeInteger(o.tick)||(o.tick as number)<0)fail('NATIVE_CONTROLLER_RENDER_INVALID');
 const seen=new Set<string>();
 for(const a of actors){
  if(!a)continue; // The original semantic request pass skips array holes.
  if(!semantic(a.instance,'animation-instance')||seen.has(a.instance)||a.sourceHash!==catalog.poseSourceHash)fail('NATIVE_CONTROLLER_RENDER_INVALID');
  seen.add(a.instance);
 }
 let cursor=0;
 const matrix=()=>{
  if(view.getFloat64(cursor+3*8,true)!==0||view.getFloat64(cursor+7*8,true)!==0||view.getFloat64(cursor+11*8,true)!==0||view.getFloat64(cursor+15*8,true)!==1)fail('NATIVE_ANIMATION_POSE_INVALID');
  cursor+=16*8;
 };
 for(const a of actors){
  if(!a)fail('NATIVE_ANIMATION_POSE_INVALID');
  if(a.committedTick!==o.tick||!semantic(a.socketId,'socket'))fail('NATIVE_ANIMATION_POSE_INVALID');
  const layout=admittedLayouts.get(a.boneIds)?.get(a.nodeIds)?.has(a.poseIds)===true;
  const poses=layout?undefined:membersOf(a.poseIds);
  for(const id of a.boneIds){if(!layout&&(!semantic(id,'bone')||!poses!.has(id)))fail('NATIVE_ANIMATION_POSE_INVALID');matrix();}
  for(const id of a.nodeIds){if(!layout&&(!semantic(id,'node')||!poses!.has(id)))fail('NATIVE_ANIMATION_POSE_INVALID');matrix();}
  const members=layout?undefined:combinedMembers(a.boneIds,a.nodeIds);
  for(const id of a.poseIds){
   if(!layout&&!members!.has(id))fail('NATIVE_ANIMATION_POSE_INVALID');
   const r=cursor+3*8;
   if(Math.abs(Math.hypot(view.getFloat64(r,true),view.getFloat64(r+8,true),view.getFloat64(r+16,true),view.getFloat64(r+24,true))-1)>1e-5)fail('NATIVE_ANIMATION_POSE_INVALID');
   cursor+=10*8;
  }
  if(!layout)rememberLayout(a);
  matrix();
  if(!hash(a.constraintHash)||!hash(a.morphHash)||!hash(a.morphBaseHash))fail('NATIVE_ANIMATION_POSE_INVALID');
  const morphLabels=admittedMorphLabels.has(a.morphIds);
  for(const id of a.morphIds){const weight=view.getFloat64(cursor,true);cursor+=8;if((!morphLabels&&!semantic(id,'morph'))||weight< -1||weight>1)fail('NATIVE_ANIMATION_POSE_INVALID');}
  if(!morphLabels&&retainedLabelOwners.has(a.morphIds))admittedMorphLabels.add(a.morphIds);
 }
 if(cursor!==bytes)fail();
 // The original controller validator checks all cross-resource pins last.
 if(actors.some(a=>a.constraintHash!==catalog.constraintHash||a.morphHash!==catalog.morphHash||a.morphBaseHash!==catalog.baseHash))fail('NATIVE_CONTROLLER_RENDER_INVALID');
 const descriptors=Object.freeze(actors.map(a=>Object.freeze({...a,boneIds:Object.freeze(a.boneIds),nodeIds:Object.freeze(a.nodeIds),poseIds:Object.freeze(a.poseIds),morphIds:Object.freeze(a.morphIds)})));
 return Object.freeze({version:'native-controller-f64/1',catalog,
  observation:Object.freeze({version:'native-animation-pose-observation/1',session:o.session,revision:o.revision,tick:o.tick as number,actors:descriptors}),values});
}

/** Rebox all fields on a real local read; the owner runs the unchanged original
 * complete copy validator on this candidate before exposing any actor. */
export function materializeNativeControllerNumbers(wire:NativeControllerWire):NativeAnimationPoseObservation {
 const view=new DataView(wire.values);let cursor=0;
 const take=(n:number)=>{const out=Array<number>(n);for(let i=0;i<n;i++){out[i]=view.getFloat64(cursor,true);cursor+=8;}return out;};
 const actors=wire.observation.actors.map(a=>{
  const boneWorlds=Object.fromEntries(a.boneIds.map(id=>[id,take(16)])),nodeWorlds=Object.fromEntries(a.nodeIds.map(id=>[id,take(16)]));
  const poses=Object.fromEntries(a.poseIds.map(id=>[id,{translation:take(3),rotation:take(4),scale:take(3)}]));
  const socketWorld=take(16),morphWeights=Object.fromEntries(a.morphIds.map(id=>[id,take(1)[0]]));
  return{version:a.version,instance:a.instance,sourceHash:a.sourceHash,committedTick:a.committedTick,poses,boneWorlds,nodeWorlds,socketId:a.socketId,socketWorld,
   deformation:{constraintHash:a.constraintHash,morphHash:a.morphHash,morphBaseHash:a.morphBaseHash,morphWeights}} as NativeAnimationPoseSnapshot;
 });
 return{version:'native-animation-pose-observation/1',session:wire.observation.session,revision:wire.observation.revision,tick:wire.observation.tick,actors};
}

/** Canonical read-only fields from an already detached, completely admitted
 * wire. This pure materializer does not grant packet ownership or admission. */
export function materializePresentationControllerNumbers(wire:NativeControllerWire,onMatrix?:(matrix:readonly number[])=>void):NativeAnimationPoseObservation {
 const view=new DataView(wire.values);let cursor=0;
 const take=(offset:number,count:number)=>{
  const result=Array<number>(count);
  for(let i=0;i<count;i++)result[i]=view.getFloat64(offset+i*8,true);
  const frozen=Object.freeze(result);if(count===16)onMatrix?.(frozen);return frozen;
 };
 const actors=wire.observation.actors.map(a=>{
  const boneOffset=cursor,nodeOffset=boneOffset+a.boneIds.length*16*8,
   poseOffset=nodeOffset+a.nodeIds.length*16*8,socketOffset=poseOffset+a.poseIds.length*10*8,
   morphOffset=socketOffset+16*8;
  cursor=morphOffset+a.morphIds.length*8;
  let poses:NativeAnimationPoseSnapshot['poses']|undefined,
   boneWorlds:NativeAnimationPoseSnapshot['boneWorlds']|undefined,
   nodeWorlds:NativeAnimationPoseSnapshot['nodeWorlds']|undefined,
   socketWorld:NativeAnimationPoseSnapshot['socketWorld']|undefined,
   deformation:NativeAnimationPoseSnapshot['deformation']|undefined;
  // Getter declaration order matches the original canonical pose validator.
  return Object.freeze({version:a.version,instance:a.instance,sourceHash:a.sourceHash,committedTick:a.committedTick,
   get poses(){return poses??=Object.freeze(Object.fromEntries(a.poseIds.map((id,i)=>{
    const offset=poseOffset+i*10*8;
    return[id,Object.freeze({translation:take(offset,3),rotation:take(offset+3*8,4),scale:take(offset+7*8,3)})];
   }))) as NativeAnimationPoseSnapshot['poses'];},
   get boneWorlds(){return boneWorlds??=Object.freeze(Object.fromEntries(a.boneIds.map((id,i)=>[id,take(boneOffset+i*16*8,16)]))) as NativeAnimationPoseSnapshot['boneWorlds'];},
   get nodeWorlds(){return nodeWorlds??=Object.freeze(Object.fromEntries(a.nodeIds.map((id,i)=>[id,take(nodeOffset+i*16*8,16)]))) as NativeAnimationPoseSnapshot['nodeWorlds'];},
   socketId:a.socketId,
   get socketWorld(){return socketWorld??=take(socketOffset,16) as NativeAnimationPoseSnapshot['socketWorld'];},
   get deformation(){return deformation??=Object.freeze({constraintHash:a.constraintHash,morphHash:a.morphHash,morphBaseHash:a.morphBaseHash,
    morphWeights:Object.freeze(Object.fromEntries(a.morphIds.map((id,i)=>[id,view.getFloat64(morphOffset+i*8,true)])))});}
  }) as NativeAnimationPoseSnapshot;
 });
 return Object.freeze({version:'native-animation-pose-observation/1',session:wire.observation.session,revision:wire.observation.revision,tick:wire.observation.tick,actors:Object.freeze(actors)}) as NativeAnimationPoseObservation;
}
