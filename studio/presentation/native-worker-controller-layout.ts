import type { NativeControllerActorWire, NativeControllerWire } from '../contracts/native-controller-wire.ts';
import type { NativeRenderPatchDelivery, Payload } from '../contracts/session-data.ts';
import type { NativeWorkerRenderDelivery, NativeWorkerControllerDelivery } from '../contracts/native-worker-render-delivery.ts';
import { isPackedNativeControllerMetadata } from './native-controller-wire.ts';
import { ownedNativeControllerWireMetadata } from '../resource-validation/native-controller-render.ts';

type Metadata = Readonly<Pick<NativeControllerWire, 'catalog' | 'observation'>>;
type Layout = { serial: number; owner: string; metadata: Metadata; catalogKey: string; bytes: number };
const capacity = 256 * 1024;
const owner = (m: Metadata, scene: string) => JSON.stringify([m.observation.session, m.observation.revision, scene]);
function fail(): never { throw Error('NATIVE_WORKER_CONTROLLER_LAYOUT_INVALID'); }
function layout(metadata: Metadata, serial: number, scene: string): Layout | undefined {
  const { catalog, observation: { actors } } = metadata;
  const bytes = JSON.stringify({ catalog, actors }).length * 2 + actors.length * 256 + 4096;
  return bytes <= capacity ? { serial, owner: owner(metadata, scene), metadata, catalogKey: JSON.stringify(catalog), bytes } : undefined;
}
const sameIds = (a: readonly string[], b: readonly string[]) => a === b || (a.length === b.length && a.every((v, i) => v === b[i]));
function sameActor(a: NativeControllerActorWire, b: NativeControllerActorWire) {
  return a.version === b.version && a.instance === b.instance && a.sourceHash === b.sourceHash && a.socketId === b.socketId &&
    a.constraintHash === b.constraintHash && a.morphHash === b.morphHash && a.morphBaseHash === b.morphBaseHash &&
    sameIds(a.boneIds, b.boneIds) && sameIds(a.nodeIds, b.nodeIds) && sameIds(a.poseIds, b.poseIds) && sameIds(a.morphIds, b.morphIds);
}
function fields(value: object, keys: string[]) {
  if (Reflect.ownKeys(value).length !== keys.length || keys.some(k => !Object.hasOwn(value, k))) fail();
}
export function nativeWorkerRenderBuffer(value: NativeWorkerRenderDelivery | null | undefined): ArrayBuffer | undefined {
  if (!value || !('version' in value)) return undefined;
  if (value.version === 'native-worker-render-fields/1') return nativeWorkerRenderBuffer(value.delivery);
  if (value.version === 'native-worker-controller-layout-reuse/1') return value.values;
  return value.version === 'native-worker-controller-layout/1' ? value.delivery.controller.values : value.controller.values;
}

/** One bounded layout, no numeric history. Call immediately before postMessage. */
export class NativeWorkerControllerLayoutEncoder {
  #layout: Layout | undefined;
  #serial = 0;
  clear() { this.#layout = undefined; this.#serial = 0; }
  get work() { return { layouts: this.#layout ? 1 : 0, logicalBytes: this.#layout?.bytes ?? 0, capacityBytes: capacity }; }
  encode(value: NativeRenderPatchDelivery | null | undefined): NativeWorkerControllerDelivery | null | undefined {
    if (value === undefined) return value;
    if (!value || !('version' in value)) { this.clear(); return value; }
    const wire = value.controller, observation = wire.observation;
    if (!isPackedNativeControllerMetadata(wire)) { this.clear(); return value; }
    const serial = ++this.#serial;
    if (!Number.isSafeInteger(serial)) fail();
    const previous = this.#layout;
    if (previous && previous.owner === owner(wire, value.patch.activeSceneId) && previous.catalogKey === JSON.stringify(wire.catalog) &&
      previous.metadata.observation.actors.length === observation.actors.length &&
      observation.actors.every((a, i) => sameActor(previous.metadata.observation.actors[i]!, a))) {
      return { version: 'native-worker-controller-layout-reuse/1', serial, layoutSerial: previous.serial, patch: value.patch,
        session: observation.session, revision: observation.revision, tick: observation.tick, values: wire.values };
    }
    // Retain metadata only: the numeric buffer is transferred to the receiver.
    this.#layout = layout({ catalog: wire.catalog, observation }, serial, value.patch.activeSceneId);
    return { version: 'native-worker-controller-layout/1', serial, delivery: value };
  }
}

/** Expand first, admit every numeric lane, then commit only successful render state. */
export class NativeWorkerControllerLayoutDecoder {
  #layout: Layout | undefined;
  #serial = 0;
  clear() { this.#layout = undefined; this.#serial = 0; }
  get work() { return { layouts: this.#layout ? 1 : 0, logicalBytes: this.#layout?.bytes ?? 0, capacityBytes: capacity }; }
  expand(value: NativeWorkerControllerDelivery): NativeRenderPatchDelivery {
    if (!('version' in value) || value.version === 'native-controller-render-patch/1') return value;
    if (!Number.isSafeInteger(value.serial) || value.serial <= this.#serial) fail();
    if (value.version === 'native-worker-controller-layout/1') {
      fields(value, ['version', 'serial', 'delivery']);
      if (!value.delivery || value.delivery.version !== 'native-controller-render-patch/1') fail();
      return value.delivery;
    }
    if (value.version !== 'native-worker-controller-layout-reuse/1') fail();
    fields(value, ['version', 'serial', 'layoutSerial', 'patch', 'session', 'revision', 'tick', 'values']);
    const previous = this.#layout;
    if (!previous || value.layoutSerial !== previous.serial || !value.patch || Object.hasOwn(value.patch, 'controller') ||
      previous.owner !== JSON.stringify([value.session, value.revision, value.patch.activeSceneId]) ||
      !Number.isSafeInteger(value.tick) || value.tick < 0 || !(value.values instanceof ArrayBuffer)) fail();
    return { version: 'native-controller-render-patch/1', patch: value.patch, controller: {
      version: 'native-controller-f64/1', catalog: previous.metadata.catalog,
      observation: { version: 'native-animation-pose-observation/1', session: value.session, revision: value.revision, tick: value.tick,
        actors: previous.metadata.observation.actors.map(a => ({ ...a, committedTick: value.tick })) }, values: value.values,
    } };
  }
  commit(value: NativeWorkerControllerDelivery, payload: Payload) {
    if (!('version' in value) || value.version === 'native-controller-render-patch/1') { this.clear(); return; }
    if (value.version === 'native-worker-controller-layout/1') {
      const metadata = ownedNativeControllerWireMetadata(payload.controller);
      this.#layout = metadata ? layout(metadata, value.serial, payload.activeSceneId) : undefined;
    }
    this.#serial = value.serial;
  }
}
