import type { RuntimeRenderSnapshot } from '../contracts/runtime-session-protocol.ts';
import type { NativeControllerResourceCatalog } from '../contracts/native-controller-resources.ts';
import { ProjectError } from '../contracts/project.ts';
import { validateNativeAnimationPoseObservation, isOwnedNativeAnimationPoseObservation } from './native-animation-pose.ts';
import type {NativeAnimationPoseObservation} from '../contracts/native-animation-pose.ts';
import {nativeControllerPartition} from './native-controller-partition.ts';
import {admitNativeControllerNumbers,admitTransferredNativeControllerNumbers,materializeNativeControllerNumbers,materializePresentationControllerNumbers} from './native-controller-number-admission.ts';
import type {NativeControllerWire} from '../contracts/native-controller-wire.ts';

function fail(): never { throw new ProjectError('NATIVE_CONTROLLER_RENDER_INVALID', 'Invalid controller render packet.'); }
function record(value: unknown, fields: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail();
  const row=value as Record<string,unknown>;
  if (Object.keys(row).length!==fields.length || fields.some(f=>!Object.hasOwn(row,f))) fail();
  return row;
}
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
const semantic=(v:unknown,p:string):v is string=>typeof v==='string'&&v.length<=160&&new RegExp('^'+p+':[a-z0-9][a-z0-9_./-]*$','u').test(v);
const path=(v:unknown):v is string=>typeof v==='string'&&v.length<=240&&v.startsWith('animations/')&&v.endsWith('.json')
  && !v.includes('\\')&&v.split('/').every(p=>p.length>0&&p!=='.'&&p!=='..');
export function copyNativeControllerResourceCatalog(value:unknown): NativeControllerResourceCatalog {
  const c=record(value,['version','controllerPath','controllerHash','basePath','baseHash','poseSourceHash','constraintHash','morphHash','parts']);
  if(!path(c.controllerPath)||!path(c.basePath)
    ||['controllerHash','baseHash','poseSourceHash','constraintHash','morphHash'].some(f=>!hash(c[f]))
    ||!Array.isArray(c.parts))fail();
  let corners:384|1536;try{corners=nativeControllerPartition(c.version,c.parts.length).corners;}catch{fail();}
  const ids=new Set<string>(),skins=new Set<string>();
  const parts=c.parts.map((raw,i)=>{
    const p=record(raw,['resource','sourceHash','skinId','animationPath','animationHash','firstCorner','cornerCount']);
    if(typeof p.resource!=='string'||p.resource.length>160||!/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(p.resource)
      ||!semantic(p.skinId,'skin')||!hash(p.sourceHash)||!hash(p.animationHash)||!path(p.animationPath)
      ||p.firstCorner!==i*corners||p.cornerCount!==corners||ids.has(p.resource)||skins.has(p.skinId))fail();
    ids.add(p.resource);skins.add(p.skinId);return {...p};
  });
  return {...c,parts} as NativeControllerResourceCatalog;
}
/** Own and validate the complete bounded semantic packet, before any publication. */
export function copyNativeControllerRender(value:unknown): NonNullable<RuntimeRenderSnapshot['payload']['controller']> {
  const packet=record(value,['version','catalog','observation']);
  if(packet.version!=='native-controller-render/1')fail();
  const catalog=copyNativeControllerResourceCatalog(packet.catalog);
  const o=record(packet.observation,['version','session','revision','tick','actors']);
  if(!semantic(o.session,'session')||typeof o.revision!=='string'||o.revision.length<1||o.revision.length>256
    ||!Number.isSafeInteger(o.tick)||(o.tick as number)<0||!Array.isArray(o.actors)||o.actors.length>32)fail();
  const seen=new Set<string>();
  const requests=o.actors.map(raw=>{
    if(!raw||typeof raw!=='object'||Array.isArray(raw))fail();
    const p=raw as Record<string,unknown>;
    if(!semantic(p.instance,'animation-instance')||seen.has(p.instance)||p.sourceHash!==catalog.poseSourceHash)fail();
    seen.add(p.instance);return{instance:p.instance,sourceHash:catalog.poseSourceHash,
      actorWorld:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1] as import('../contracts/animation-bindings.ts').AnimationMatrix};
  });
  const observation=validateNativeAnimationPoseObservation(o,requests,{session:o.session,revision:o.revision,tick:o.tick as number});
  if(observation.actors.some(p=>p.version!=='native-animation-pose-snapshot/2'||p.deformation?.constraintHash!==catalog.constraintHash
    ||p.deformation.morphHash!==catalog.morphHash||p.deformation.morphBaseHash!==catalog.baseHash))fail();
  return{version:'native-controller-render/1',catalog,observation};
}

type ControllerPacket = NonNullable<RuntimeRenderSnapshot['payload']['controller']>;
const ownedPackets = new WeakSet<ControllerPacket>();
const ownedCatalogs = new WeakSet<NativeControllerResourceCatalog>();
const encodedPackets = new WeakMap<ControllerPacket,NativeControllerWire>();
// Only the private admitted wire materializer receives this registration callback.
// The exported predicate cannot mint proof; caller arrays and copies never qualify.
const presentationMatrices=new WeakSet<readonly number[]>();
const rememberPresentationMatrix=(matrix:readonly number[]):void=>{presentationMatrices.add(matrix);};
export function isOwnedPresentationControllerMatrix(value:unknown):value is readonly number[]{
  return !!value&&typeof value==='object'&&presentationMatrices.has(value as readonly number[]);
}
/** Read-only same-realm proof. Callers cannot register a catalog or acquire its owner. */
export function isOwnedNativeControllerResourceCatalog(value: unknown): boolean {
  return !!value && typeof value === 'object' && ownedCatalogs.has(value as NativeControllerResourceCatalog);
}
export function isOwnedNativeControllerRender(value:unknown):value is ControllerPacket {
  return !!value && typeof value==='object' && ownedPackets.has(value as ControllerPacket);
}
function immutable<T>(value:T):T {
  if(value && typeof value==='object' && !Object.isFrozen(value)) {
    for(const child of Object.values(value)) immutable(child);
    Object.freeze(value);
  }
  return value;
}
/** Same-realm immutable admission. IPC and caller copies never carry ownership. */
export function ownNativeControllerRender(value:unknown):ControllerPacket {
  if(isOwnedNativeControllerRender(value)) return value;
  const packet=immutable(copyNativeControllerRender(value));
  ownedPackets.add(packet);
  return packet;
}

/** Catalog ownership also requires original full validation and detachment. */
export function ownNativeControllerResourceCatalog(value:unknown):NativeControllerResourceCatalog {
  if(value&&typeof value==='object'&&ownedCatalogs.has(value as NativeControllerResourceCatalog))return value as NativeControllerResourceCatalog;
  const catalog=immutable(copyNativeControllerResourceCatalog(value));ownedCatalogs.add(catalog);return catalog;
}

/** Private Worker receiver admission. All encoded constraints are checked now;
 * only canonical actor allocation is deferred, never validation or identity. */
export function ownEncodedNativeControllerRender(value:unknown):ControllerPacket {
  return ownEncoded(value,admitNativeControllerNumbers);
}
/** Installed Worker receiver only. Public encoded admission remains copying. */
export function ownTransferredEncodedNativeControllerRender(value:unknown):ControllerPacket {
  return ownEncoded(value,admitTransferredNativeControllerNumbers);
}
function ownEncoded(value:unknown,admit:typeof admitNativeControllerNumbers):ControllerPacket {
  const wire=admit(value,ownNativeControllerResourceCatalog),header=wire.observation;
  let actors:NativeAnimationPoseObservation['actors']|undefined;
  const observation=Object.freeze({version:'native-animation-pose-observation/1' as const,session:header.session,revision:header.revision,tick:header.tick,
    get actors(){
      if(!actors)actors=immutable(copyNativeControllerRender({version:'native-controller-render/1',catalog:wire.catalog,observation:materializeNativeControllerNumbers(wire)}).observation).actors;
      return actors;
    }});
  const packet=Object.freeze({version:'native-controller-render/1' as const,catalog:wire.catalog,observation});
  ownedPackets.add(packet);encodedPackets.set(packet,wire);return packet;
}

/** Renderer receipt validates all encoded fields before admission. Only field
 * allocation is demand-driven; canonical/public mutable copies remain complete. */
export function ownPresentationNativeControllerRender(value:unknown):ControllerPacket {
  return ownPresentation(value,admitNativeControllerNumbers);
}
/** Private MessagePort receiver or installed decoder only; consume unexposed
 * numeric storage with complete admission and lazy presentation actors. */
export function ownTransferredPresentationNativeControllerRender(value:unknown):ControllerPacket {
  return ownPresentation(value,admitTransferredNativeControllerNumbers);
}
function ownPresentation(value:unknown,admit:typeof admitNativeControllerNumbers):ControllerPacket {
  const wire=admit(value,ownNativeControllerResourceCatalog),header=wire.observation;
  let actors:NativeAnimationPoseObservation['actors']|undefined;
  const observation=Object.freeze({version:'native-animation-pose-observation/1' as const,session:header.session,revision:header.revision,tick:header.tick,
    get actors(){return actors??=materializePresentationControllerNumbers(wire,rememberPresentationMatrix).actors;}});
  const packet=Object.freeze({version:'native-controller-render/1' as const,catalog:wire.catalog,observation});
  ownedPackets.add(packet);encodedPackets.set(packet,wire);return packet;
}

/** No caller can register a serialization or receive its private backing buffer. */
export function copyOwnedNativeControllerWire(value:unknown):NativeControllerWire|undefined {
  const wire=value&&typeof value==='object'?encodedPackets.get(value as ControllerPacket):undefined;
  return wire?Object.freeze({...wire,values:wire.values.slice(0)}):undefined;
}

/** Admitted immutable metadata only; never expose the private numeric buffer. */
export function ownedNativeControllerWireMetadata(value: unknown):
 Readonly<Pick<NativeControllerWire,'catalog'|'observation'>>|undefined {
 const wire=value&&typeof value==='object'?encodedPackets.get(value as ControllerPacket):undefined;
 return wire?Object.freeze({catalog:wire.catalog,observation:wire.observation}):undefined;
}

/** Complete composition admission from privately validated immutable leaves.
 * Raw or IPC inputs always use the original complete numeric copy validator. */
export function composeNativeControllerRender(catalog:NativeControllerResourceCatalog,observation:NativeAnimationPoseObservation):ControllerPacket {
  if(!ownedCatalogs.has(catalog)||!isOwnedNativeAnimationPoseObservation(observation))
    return ownNativeControllerRender({version:'native-controller-render/1',catalog,observation});
  if(!semantic(observation.session,'session')||typeof observation.revision!=='string'||observation.revision.length<1||observation.revision.length>256
    ||!Number.isSafeInteger(observation.tick)||observation.tick<0||observation.actors.length>32)fail();
  const seen=new Set<string>();
  for(const actor of observation.actors){
    if(!semantic(actor.instance,'animation-instance')||seen.has(actor.instance)||actor.sourceHash!==catalog.poseSourceHash
      ||actor.version!=='native-animation-pose-snapshot/2'||actor.committedTick!==observation.tick
      ||actor.deformation?.constraintHash!==catalog.constraintHash||actor.deformation.morphHash!==catalog.morphHash
      ||actor.deformation.morphBaseHash!==catalog.baseHash)fail();
    seen.add(actor.instance);
  }
  const packet=Object.freeze({version:'native-controller-render/1' as const,catalog,observation});ownedPackets.add(packet);return packet;
}
