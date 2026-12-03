import type { AnimationMatrix, AnimationVector3 } from '../contracts/animation-bindings.ts';
import type { NativeAnimationPoseRequest, NativeAnimationPoseObservation, NativeAnimationLocalPose } from '../contracts/native-animation-pose.ts';
import type { NativeObservationIdentity } from './native-component-observation.ts';
import { ProjectError } from '../contracts/project.ts';
function fail(): never { throw new ProjectError('NATIVE_ANIMATION_POSE_INVALID', 'Invalid committed animation pose.'); }
const id = (value: unknown, prefix: string): value is string => typeof value === 'string'
  && value.length <= 160 && value.startsWith(prefix) && /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(value);
const hash = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);
function record(value: unknown, fields?: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail();
  const row = value as Record<string, unknown>;
  if (fields && (Object.keys(row).length !== fields.length || fields.some(f => !Object.hasOwn(row, f)))) fail();
  return row;
}
// Only freshly constructed output is frozen. Caller inputs are always detached.
function finish<T>(value: T, owned: boolean): T {
  return owned ? Object.freeze(value) : value;
}
function numbers(value: unknown, length: number, owned = false, transferred = false): number[] {
  if (!Array.isArray(value) || value.length !== length) fail();
  const result=transferred ? value : Array<number>(length);
  for(let i=0;i<length;i++){const v=value[i];if(typeof v!=='number'||!Number.isFinite(v))fail();if(!transferred)result[i]=v;}
  return finish(result, owned);
}
function matrix(value: unknown, nonsingular = false, owned = false, transferred = false): AnimationMatrix {
  const m = numbers(value, 16, owned, transferred) as AnimationMatrix;
  if (m[3] !== 0 || m[7] !== 0 || m[11] !== 0 || m[15] !== 1) fail();
  if (nonsingular) {
    const determinant = m[0] * (m[5]*m[10]-m[9]*m[6]) - m[4]*(m[1]*m[10]-m[9]*m[2]) + m[8]*(m[1]*m[6]-m[5]*m[2]);
    const scale = Math.hypot(m[0],m[1],m[2])*Math.hypot(m[4],m[5],m[6])*Math.hypot(m[8],m[9],m[10]);
    if (!Number.isFinite(determinant) || !Number.isFinite(scale) || scale===0 || Math.abs(determinant) <= scale*1e-12) fail();
  }
  return m;
}
export function copyNativeAnimationPoseRequests(value: unknown): NativeAnimationPoseRequest[] {
  if (!Array.isArray(value) || value.length > 32) fail();
  const ids = new Set<string>();
  return Array.from(value, raw => {
    const row = record(raw, ['instance','sourceHash','actorWorld']);
    if (!id(row.instance,'animation-instance:') || !hash(row.sourceHash) || ids.has(row.instance)) fail();
    ids.add(row.instance);
    return { instance: row.instance, sourceHash: row.sourceHash, actorWorld: matrix(row.actorWorld, true) };
  });
}
function local(value: unknown, owned: boolean, transferred: boolean): NativeAnimationLocalPose {
  const row = record(value, ['translation','rotation','scale']);
  const rotation = numbers(row.rotation,4,owned,transferred) as NativeAnimationLocalPose['rotation'];
  if (Math.abs(Math.hypot(...rotation)-1)>1e-5) fail();
  return finish({ translation:numbers(row.translation,3,owned,transferred) as AnimationVector3, rotation, scale:numbers(row.scale,3,owned,transferred) as AnimationVector3 },owned);
}
/** Validate and own a whole semantic response before exposing any actor. */
export function validateNativeAnimationPoseObservation(
  value: unknown, requests: readonly NativeAnimationPoseRequest[], identity: NativeObservationIdentity,
): NativeAnimationPoseObservation {
  return buildNativeAnimationPoseObservation(value, requests, identity, false);
}
function buildNativeAnimationPoseObservation(
  value: unknown, requests: readonly NativeAnimationPoseRequest[], identity: NativeObservationIdentity, ownedOutput: boolean, transferred = false,
): NativeAnimationPoseObservation {
  const envelope = record(value, ['version','session','revision','tick','actors']);
  if (envelope.version !== 'native-animation-pose-observation/1' || envelope.session !== identity.session
    || envelope.revision !== identity.revision || envelope.tick !== identity.tick
    || !Array.isArray(envelope.actors) || envelope.actors.length !== requests.length || requests.length > 32) fail();
  const actors = Array.from(envelope.actors, (raw,i) => {
    const header = record(raw);
    const constrained = header.version === 'native-animation-pose-snapshot/2';
    const row = record(raw,['version','instance','sourceHash','committedTick','poses','boneWorlds','nodeWorlds','socketId','socketWorld',...(constrained?['deformation']:[])]);
    if ((!constrained && row.version !== 'native-animation-pose-snapshot/1') || row.instance !== requests[i]!.instance
      || row.sourceHash !== requests[i]!.sourceHash || row.committedTick !== identity.tick || !id(row.socketId,'socket:')) fail();
    const bones=record(row.boneWorlds),nodes=record(row.nodeWorlds),poses=record(row.poses);
    if (Object.keys(bones).length !== 16 || Object.keys(nodes).length > 128
      || Object.keys(poses).length !== 16+Object.keys(nodes).length) fail();
    const boneWorlds=finish(Object.fromEntries(Object.entries(bones).map(([key,m])=>{if(!id(key,'bone:')||!Object.hasOwn(poses,key))fail();return[key,matrix(m,false,ownedOutput,transferred)];})),ownedOutput);
    const nodeWorlds=finish(Object.fromEntries(Object.entries(nodes).map(([key,m])=>{if(!id(key,'node:')||!Object.hasOwn(poses,key))fail();return[key,matrix(m,false,ownedOutput,transferred)];})),ownedOutput);
    const owned=finish(Object.fromEntries(Object.entries(poses).map(([key,p])=>{if(!Object.hasOwn(bones,key)&&!Object.hasOwn(nodes,key))fail();return[key,local(p,ownedOutput,transferred)];})),ownedOutput);
    let deformation;
    if (constrained) {
      const d=record(row.deformation,['constraintHash','morphHash','morphBaseHash','morphWeights']);
      if (!hash(d.constraintHash)||!hash(d.morphHash)||!hash(d.morphBaseHash)) fail();
      const weights=record(d.morphWeights);if(Object.keys(weights).length!==2)fail();
      const morphWeights=finish(Object.fromEntries(Object.entries(weights).map(([key,w])=>{
        if(!id(key,'morph:')||typeof w!=='number'||!Number.isFinite(w)||w < -1||w > 1)fail();return[key,w];
      })),ownedOutput);
      deformation=finish({constraintHash:d.constraintHash,morphHash:d.morphHash,morphBaseHash:d.morphBaseHash,morphWeights},ownedOutput);
    }
    return finish({ version:constrained?'native-animation-pose-snapshot/2' as const:'native-animation-pose-snapshot/1' as const,instance:requests[i]!.instance,sourceHash:requests[i]!.sourceHash,
      committedTick:identity.tick,poses:owned,boneWorlds,nodeWorlds,socketId:row.socketId,socketWorld:matrix(row.socketWorld,false,ownedOutput,transferred),...(deformation?{deformation}:{}) },ownedOutput);
  });
  return finish({version:'native-animation-pose-observation/1' as const,session:identity.session,revision:identity.revision,tick:identity.tick,actors:finish(actors,ownedOutput)},ownedOutput);
}

const ownedObservations=new WeakSet<NativeAnimationPoseObservation>();
export function isOwnedNativeAnimationPoseObservation(value:unknown):value is NativeAnimationPoseObservation {
  return !!value && typeof value==='object' && ownedObservations.has(value as NativeAnimationPoseObservation);
}
/** Internal render ownership. Always validate the requested identity and order. */
export function ownNativeAnimationPoseObservation(value:unknown,requests:readonly NativeAnimationPoseRequest[],identity:NativeObservationIdentity):NativeAnimationPoseObservation {
  const observation=buildNativeAnimationPoseObservation(value,requests,identity,true);
  ownedObservations.add(observation);
  return observation;
}

/** Trusted transport decoder only: consumes a fresh, unexposed JSON.parse graph.
 * Caller-owned values must use the independent-copy owning/public validators. */
export function ownTransferredNativeAnimationPoseObservation(value:unknown,requests:readonly NativeAnimationPoseRequest[],identity:NativeObservationIdentity):NativeAnimationPoseObservation {
  const observation=buildNativeAnimationPoseObservation(value,requests,identity,true,true);
  ownedObservations.add(observation);
  return observation;
}
