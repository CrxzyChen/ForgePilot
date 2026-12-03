import {createHash} from 'node:crypto';
import type {NativeAnimationPoseRequest} from '../../contracts/native-animation-pose.ts';
import type {NativeControllerResourceCatalog} from '../../contracts/native-controller-resources.ts';
import type {NativeObservationIdentity} from '../../resource-validation/native-component-observation.ts';
import {ProjectError} from '../../contracts/project.ts';
import {copyNativeAnimationPoseRequests} from '../../resource-validation/native-animation-pose.ts';
import {decodeCommittedPoseTransport, admitCommittedPoseValues} from './native-animation-pose-transport.ts';

const layoutFields = ['version','sourceHash','boneIds','nodeIds','poseIds','socketId','constraintHash','morphHash','morphBaseHash','morphIds'] as const;
const maxLayoutBytes = 2 * 1024 * 1024;
function fail(): never {throw new ProjectError('NATIVE_ANIMATION_POSE_INVALID', 'Invalid committed pose layout transport.');}
function record(value: unknown, fields: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail();
  const row = value as Record<string, unknown>;
  if (Object.keys(row).length !== fields.length || fields.some(key => !Object.hasOwn(row,key))) fail();
  return row;
}
function hash(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value)) fail();
  return value;
}
function semantic(value: unknown, prefixes: readonly string[]): string {
  if (typeof value !== 'string' || value.length > 160 || !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(value)
    || !prefixes.some(prefix => value.startsWith(prefix))) fail();
  return value;
}
function labels(value: unknown, maximum: number, prefixes: readonly string[], exact?: number): string[] {
  if (!Array.isArray(value)) fail();
  const length = value.length;
  if (!Number.isSafeInteger(length) || length < 0 || length > maximum || (exact !== undefined && length !== exact)) fail();
  // Snapshot before hashing. A caller-owned iterator cannot register a layout or
  // change the canonical bytes after validation; full numeric admission follows.
  const result: string[] = [];
  for (let i=0;i<length;i++) result.push(semantic(value[i],prefixes));
  return result;
}
function layout(value: unknown) {
  const row = record(value, layoutFields);
  if (row.version !== 'native-animation-pose-snapshot/2') fail();
  const nodeIds = labels(row.nodeIds,128,['node:']);
  // Declaration order is the explicit canonical JSON order of the wire contract.
  return {version: 'native-animation-pose-snapshot/2', sourceHash: hash(row.sourceHash),
    boneIds: labels(row.boneIds,16,['bone:'],16), nodeIds,
    poseIds: labels(row.poseIds,144,['bone:','node:'],16+nodeIds.length), socketId: semantic(row.socketId,['socket:']),
    constraintHash: hash(row.constraintHash), morphHash: hash(row.morphHash), morphBaseHash: hash(row.morphBaseHash),
    morphIds: labels(row.morphIds,2,['morph:'],2)};
}

/** Explicit stateless version2 delivery. Reuse the original full numeric/pin
 * admission after validating and expanding bounded semantic layout references. */
export function decodeCommittedPoseLayoutTransport(value: unknown, catalog: NativeControllerResourceCatalog,
  requests: readonly NativeAnimationPoseRequest[], identity: NativeObservationIdentity) {
  return decodeLayout(value,catalog,requests,identity,false);
}
export function decodeCommittedPoseBinaryTransport(value: unknown, catalog: NativeControllerResourceCatalog,
  requests: readonly NativeAnimationPoseRequest[], identity: NativeObservationIdentity) {
  return decodeLayout(value,catalog,requests,identity,true);
}
function decodeLayout(value: unknown, catalog: NativeControllerResourceCatalog,
  requests: readonly NativeAnimationPoseRequest[], identity: NativeObservationIdentity, binary: boolean) {
  const wire = record(value,['version','observation','layouts','rawBytes',binary ? 'values' : 'valuesBase64']);
  const rawLayouts = wire.layouts;
  if (wire.version !== (binary ? 'native-animation-pose-binary-f64/1' : 'native-animation-pose-deflate-f64/2') || !Array.isArray(rawLayouts)) fail();
  const layoutCount = rawLayouts.length;
  if (!Number.isSafeInteger(layoutCount) || layoutCount < 1 || layoutCount > 32) fail();
  const observation = record(wire.observation,['version','session','revision','tick','actors']);
  const rawActors = observation.actors;
  if (observation.version !== 'native-animation-pose-layout-observation/1' || !Array.isArray(rawActors)) fail();
  const actorCount = rawActors.length;
  if (!Number.isSafeInteger(actorCount) || actorCount < 1 || actorCount > 32) fail();
  const byId = new Map<string, ReturnType<typeof layout>>();
  let bytes = 0;
  for (let i=0;i<layoutCount;i++) {
    const entry = record(rawLayouts[i],['id','layout']), id = entry.id;
    if (typeof id !== 'string' || !/^pose-layout:[a-f0-9]{64}$/u.test(id) || byId.has(id)) fail();
    const owned = layout(entry.layout), canonical = JSON.stringify(owned);
    bytes += Buffer.byteLength(canonical);
    if (bytes > maxLayoutBytes || id !== `pose-layout:${createHash('sha256').update(canonical).digest('hex')}`) fail();
    byId.set(id,owned);
  }
  const used = new Set<string>();
  const actors = [];
  for (let i=0;i<actorCount;i++) {
    const actor = record(rawActors[i],['instance','committedTick','layoutId']), id = actor.layoutId;
    if (typeof id !== 'string') fail();
    const owned = byId.get(id);
    if (!owned) fail();
    used.add(id);
    actors.push({...owned, instance: actor.instance, committedTick: actor.committedTick});
  }
  if (used.size !== byId.size) fail();
  const expanded = {version:'native-animation-pose-observation/1',session:observation.session,revision:observation.revision,tick:observation.tick,actors};
  if (binary) {
    if (!Number.isSafeInteger(wire.rawBytes) || (wire.rawBytes as number)<=0 || (wire.rawBytes as number)>963072
      || !(wire.values instanceof Uint8Array) || !(wire.values.buffer instanceof ArrayBuffer)
      || wire.values.byteLength !== wire.rawBytes) fail();
    // Detach transport/caller ownership. Full finite, dimension, resource pin,
    // identity and signed-zero-preserving admission follows without relaxation.
    const admittedRequests = copyNativeAnimationPoseRequests(requests);
    return admitCommittedPoseValues(expanded,new Uint8Array(wire.values).buffer,catalog,admittedRequests,identity);
  }
  return decodeCommittedPoseTransport({version:'native-animation-pose-deflate-f64/1',
    observation: expanded,
    rawBytes: wire.rawBytes, valuesBase64: wire.valuesBase64},catalog,requests,identity);
}
