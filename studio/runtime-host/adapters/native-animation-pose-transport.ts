import {inflateRawSync} from 'node:zlib';
import type {NativeAnimationPoseRequest} from '../../contracts/native-animation-pose.ts';
import type {NativeControllerResourceCatalog} from '../../contracts/native-controller-resources.ts';
import type {NativeObservationIdentity} from '../../resource-validation/native-component-observation.ts';
import {copyNativeAnimationPoseRequests} from '../../resource-validation/native-animation-pose.ts';
import {ownTransferredPresentationNativeControllerRender} from '../../resource-validation/native-controller-render.ts';
import {ProjectError} from '../../contracts/project.ts';

const maxRawBytes = 963072, maxBase64Chars = 1288192;
function fail(): never {throw new ProjectError('NATIVE_ANIMATION_POSE_INVALID','Invalid bounded committed pose transport.');}
/** Installed host decoder. Complete admission precedes exposure; no caller cache
 * registration, transport fallback or native live-state handle is available. */
export function decodeCommittedPoseTransport(value: unknown, catalog: NativeControllerResourceCatalog,
  requests: readonly NativeAnimationPoseRequest[], identity: NativeObservationIdentity) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail();
  const wire = value as Record<string,unknown>, fields = ['version','observation','rawBytes','valuesBase64'];
  if (Object.keys(wire).length !== fields.length || fields.some(key => !Object.hasOwn(wire,key))
    || wire.version !== 'native-animation-pose-deflate-f64/1' || !Number.isSafeInteger(wire.rawBytes)
    || (wire.rawBytes as number) <= 0 || (wire.rawBytes as number) > maxRawBytes
    || typeof wire.valuesBase64 !== 'string' || wire.valuesBase64.length > maxBase64Chars
    || wire.valuesBase64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/u.test(wire.valuesBase64)) fail();
  const admittedRequests = copyNativeAnimationPoseRequests(requests);
  const compressed = Buffer.from(wire.valuesBase64,'base64');
  if (compressed.toString('base64') !== wire.valuesBase64) fail();
  let values: ArrayBuffer;
  try {
    const inflated = inflateRawSync(compressed,{maxOutputLength:wire.rawBytes as number,info:true}) as unknown as
      {buffer: Buffer<ArrayBuffer>; engine: {bytesWritten: number}};
    if (inflated.engine.bytesWritten !== compressed.length || inflated.buffer.length !== wire.rawBytes) fail();
    values = inflated.buffer.buffer.slice(inflated.buffer.byteOffset,inflated.buffer.byteOffset+inflated.buffer.byteLength);
  } catch {fail();}
  // The exact-range slice above is fresh and private to this decoder. Consume
  // it with full admission instead of copying every numeric lane a second time.
  return admitCommittedPoseValues(wire.observation,values,catalog,admittedRequests,identity);
}

/** Trusted decoder boundary: values must be a fresh private exact-range buffer. */
export function admitCommittedPoseValues(observed: unknown, values: ArrayBuffer, catalog: NativeControllerResourceCatalog,
  requests: readonly NativeAnimationPoseRequest[], identity: NativeObservationIdentity) {
  const packet = ownTransferredPresentationNativeControllerRender({version:'native-controller-f64/1',catalog,observation:observed,values});
  const observation = packet.observation;
  if (observation.session !== identity.session || observation.revision !== identity.revision || observation.tick !== identity.tick
    || observation.actors.length !== requests.length || observation.actors.some((actor,index) =>
      actor.instance !== requests[index]!.instance || actor.sourceHash !== requests[index]!.sourceHash
      || actor.committedTick !== identity.tick)) fail();
  return packet;
}
