import type { NativeRenderPatch, Payload, Patch, Entry, Identity } from '../contracts/session-data.ts';
import type { NativeWorkerRenderDelivery } from '../contracts/native-worker-render-delivery.ts';
import { NativeWorkerControllerLayoutDecoder } from './native-worker-controller-layout.ts';
import { NativeWorkerRenderFieldDecoder } from './native-worker-render-fields.ts';
import { ownNativeControllerRender, isOwnedNativeControllerRender } from '../resource-validation/native-controller-render.ts';
import {unpackNativeControllerRenderPatch,consumeTransferredNativeControllerRenderPatch,consumeTransferredPresentationRenderPatch} from './native-controller-render-transport.ts';

function diff<T extends Entry>(
  before: readonly T[],
  after: readonly T[],
  work: { comparedEntries: number },
): Patch<T> {
  if (before === after) return { changed: [] };
  const changed: T[] = [];
  if (before.length === after.length) {
    let ordered = true;
    for (let i = 0; i < after.length; i++) {
      work.comparedEntries++;
      const item = after[i]!;
      if (item.id !== before[i]!.id) {
        ordered = false;
        break;
      }
      if (item !== before[i]) changed.push(item);
    }
    if (ordered) return { changed };
  }
  // Membership/order changes need the semantic-ID index. Stable-order frames
  // compare once by position without rebuilding a full temporary Map.
  work.comparedEntries += before.length + after.length;
  const old = new Map(before.map((item) => [item.id, item]));
  return {
    changed: after.filter((item) => old.get(item.id) !== item),
    order: after.map((item) => item.id),
  };
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
// Only the installed Worker receiver consumes these structured-cloned records.
// Ordinary decoder/apply callers never register values, even if already frozen.
type TransferredScalarCharge = Readonly<{ bytes: number; height: number; values: number }>;
const transferredRenderData = new WeakMap<object, TransferredScalarCharge | null>();
const freezingTransferredData = new WeakSet<object>();
export function isTransferredNativeRenderData(value: object): boolean {
  return transferredRenderData.has(value);
}
/** Private accounting proof; callers can read but cannot register or alter it. */
export function transferredNativeRenderScalarCharge(value: object): TransferredScalarCharge | undefined {
  return transferredRenderData.get(value) ?? undefined;
}
function freezeTransferred<T>(value: T): T {
  if (!value || typeof value !== 'object' || transferredRenderData.has(value) || isOwnedNativeControllerRender(value)) return value;
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null)
    throw Error('NATIVE_RENDER_TRANSFER_DTO');
  if (freezingTransferredData.has(value)) throw Error('NATIVE_RENDER_TRANSFER_CYCLE');
  freezingTransferredData.add(value);
  try {
    // Structured clone removed accessors/symbols and detached sender identity.
    // Visit children even when the outer record was frozen by composition.
    let bytes = 32, values = 0, scalarOnly = true;
    for (const key of Object.keys(value)) {
      const child = (value as Record<string, unknown>)[key];
      values++;
      bytes += 16 + key.length * 2;
      if (child === null || child === undefined || typeof child === 'boolean' || typeof child === 'number') bytes += 8;
      else if (typeof child === 'string') bytes += 16 + child.length * 2;
      else {
        scalarOnly = false;
        freezeTransferred(child);
      }
    }
    Object.freeze(value);
    transferredRenderData.set(value, scalarOnly && Number.isSafeInteger(bytes)
      ? Object.freeze({ bytes, height: values ? 1 : 0, values }) : null);
    return value;
  } finally {
    freezingTransferredData.delete(value);
  }
}
function apply<T extends Entry>(
  before: readonly T[],
  patch: Patch<T>,
  own: typeof freeze,
): readonly T[] {
  if (!patch.order && !patch.changed.length) return before;
  if (!patch.order) {
    // Stable membership needs an index only for changed entries. Keep original
    // order and immutable leaves without allocating a full-world Map and ID list.
    const changed = new Map<string, T>();
    for (const item of patch.changed) changed.set(item.id, own(item));
    return Object.freeze(before.map(item => changed.get(item.id) ?? item));
  }
  const values = new Map(before.map((item) => [item.id, item]));
  for (const item of patch.changed) values.set(item.id, own(item));
  return Object.freeze(
    (patch.order ?? before.map((item) => item.id)).map((id) => {
      const item = values.get(id);
      if (!item) throw Error(`Missing native render entry: ${id}`);
      return item;
    }),
  );
}
/** Internal trusted worker channel. Identity reuse avoids cloning static entries. */
export class NativeRenderEncoder {
  #previous: Payload | undefined;
  readonly #work = { comparedEntries: 0 };
  get work() {
    return { ...this.#work };
  }
  encode(payload: Payload | undefined): NativeRenderPatch | null | undefined {
    if (payload === this.#previous) return undefined;
    const old = this.#previous;
    this.#previous = payload;
    if (!payload) return null;
    return {
      activeSceneId: payload.activeSceneId,
      cameras: diff(old?.cameras ?? [], payload.cameras, this.#work),
      drawables: diff(old?.drawables ?? [], payload.drawables, this.#work),
      lights: diff(old?.lights ?? [], payload.lights, this.#work),
      resources: diff(old?.resources ?? [], payload.resources, this.#work),
      ...(payload.controller ? {controller:payload.controller} : {}),
    };
  }
}
export class NativeRenderDecoder {
  #payload: Payload | undefined;
  readonly #decode: typeof unpackNativeControllerRenderPatch;
  readonly #own: typeof freeze;
  readonly #layout: NativeWorkerControllerLayoutDecoder | undefined;
  readonly #fields: NativeWorkerRenderFieldDecoder | undefined;
  constructor(ownership?: 'native-worker-transfer/1' | 'native-presentation-transfer/1') {
    if (ownership !== undefined && ownership !== 'native-worker-transfer/1' && ownership !== 'native-presentation-transfer/1')
      throw Error('NATIVE_CONTROLLER_RENDER_TRANSPORT_INVALID');
    this.#decode = ownership === 'native-presentation-transfer/1' ? consumeTransferredPresentationRenderPatch
      : ownership === 'native-worker-transfer/1' ? consumeTransferredNativeControllerRenderPatch : unpackNativeControllerRenderPatch;
    this.#own = ownership !== undefined ? freezeTransferred : freeze;
    this.#layout = ownership !== undefined ? new NativeWorkerControllerLayoutDecoder() : undefined;
    this.#fields = ownership !== undefined ? new NativeWorkerRenderFieldDecoder() : undefined;
  }
  get payload() {
    return this.#payload;
  }
  apply(patch: NativeWorkerRenderDelivery | null | undefined, identity?: Identity) {
    if (patch === undefined) return;
    if (patch === null) {
      this.#payload = undefined;
      this.#layout?.clear();
      this.#fields?.clear();
      return;
    }
    if ('version' in patch && patch.version === 'native-worker-render-fields/1' && !this.#fields)
      throw Error('NATIVE_CONTROLLER_RENDER_TRANSPORT_INVALID');
    const fields = this.#fields ? this.#fields.expand(patch, this.#payload, identity) : patch as Exclude<NativeWorkerRenderDelivery, {version: 'native-worker-render-fields/1'}>;
    const expanded = this.#layout ? this.#layout.expand(fields) : fields;
    if ('version' in expanded && expanded.version !== 'native-controller-render-patch/1')
      throw Error('NATIVE_CONTROLLER_RENDER_TRANSPORT_INVALID');
    const candidate = applyRenderPatch(this.#payload, this.#decode(expanded), identity, this.#own);
    this.#layout?.commit(fields, candidate);
    this.#fields?.commit(patch, fields);
    this.#payload = candidate;
  }
}

/** Build a candidate from the receiver's own baseline; commit belongs to the
 * owner. Validation failures leave that baseline and its entries untouched. */
export function applyNativeRenderPatch(old: Payload | undefined, patch: NativeRenderPatch, identity?: Identity): Payload {
  return applyRenderPatch(old, patch, identity, freeze);
}
/** Internal receiver injection: its owner must completely admit and freeze each
 * changed entry. This avoids a separate freeze before ownership registration. */
export function applyNativeRenderPatchWithOwner(old: Payload | undefined, patch: NativeRenderPatch, identity: Identity, own: typeof freeze): Payload {
  return applyRenderPatch(old, patch, identity, own);
}
function applyRenderPatch(old: Payload | undefined, patch: NativeRenderPatch, identity: Identity | undefined, own: typeof freeze): Payload {
    const controller=patch.controller?ownNativeControllerRender(patch.controller):undefined;
    if(controller&&identity&&(controller.observation.session!==identity.session||controller.observation.revision!==identity.revision||controller.observation.tick!==identity.tick))
      throw Error('NATIVE_CONTROLLER_RENDER_IDENTITY_INVALID');
    if(old?.controller&&!controller&&old.activeSceneId===patch.activeSceneId
      &&(!identity||identity.session===old.controller.observation.session))
      throw Error('NATIVE_CONTROLLER_RENDER_REMOVAL_INVALID');
    return Object.freeze({
      activeSceneId: patch.activeSceneId,
      cameras: apply(old?.cameras ?? [], patch.cameras, own),
      drawables: apply(old?.drawables ?? [], patch.drawables, own),
      lights: apply(old?.lights ?? [], patch.lights, own),
      resources: apply(old?.resources ?? [], patch.resources, own),
      ...(controller ? {controller:freeze(controller)} : {}),
    });
}
