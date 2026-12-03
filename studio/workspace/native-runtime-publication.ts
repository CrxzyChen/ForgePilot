import { NativeAudioPublicationDeliveryEncoder, applyNativeAudioPublicationDelivery, type NativeAudioPublicationDelivery } from './native-audio-publication-v2.ts';
import type { RuntimeSessionSummary } from './workspace-types.ts';
import { NativeRenderEncoder, applyNativeRenderPatch, applyNativeRenderPatchWithOwner, isTransferredNativeRenderData } from '../presentation/native-render-bridge.ts';
import type { NativeRenderPatch } from '../contracts/session-data.ts';
import { isOwnedNativeControllerRender } from '../resource-validation/native-controller-render.ts';
import {unpackRuntimeControllerPublication,type RuntimePublicationDelivery} from './native-runtime-controller-transport.ts';

type Snapshot = NonNullable<RuntimeSessionSummary['renderSnapshot']>;
export type RuntimePublicationOwnership = 'mutable-copy' | 'immutable-transport';
// Read-only same-realm proof for the installed private receiver's frozen graph.
// The generic copy path (including frozen proxies/accessors) never registers values.
const privateRenderData = new WeakSet<object>();
// Only deeply private arrays that passed the original membership checks enter
// this proof. Weak ownership retains neither a second ID set nor old worlds.
const validatedPrivateDeltaBases = new WeakSet<object>();
export function isPrivateRuntimeRenderData(value: unknown): value is object {
  return value !== null && typeof value === 'object' && privateRenderData.has(value);
}
// Bind the intrinsic once so caller properties cannot replace the descriptor check.
// eslint-disable-next-line typescript/unbound-method
const enumerableOwn = Function.prototype.call.bind(Object.prototype.propertyIsEnumerable) as
  (value:object,key:PropertyKey)=>boolean;
function immutable<T>(value:T):T {
  if(value && typeof value==='object' && !Object.isFrozen(value)) {
    for(const child of Object.values(value)) immutable(child);
    Object.freeze(value);
  }
  return value;
}
/** Copy mutable DTOs, share only proven immutable leaves. Never freeze a caller. */
class ImmutableRenderTransport {
  #owned = new WeakSet<object>();
  #visiting = new WeakSet<object>();
  #scratch: unknown[][] = [];
  #scratchSlots = 0;
  #depth = 0;
  #values(depth:number,length:number):unknown[] {
    const prior=this.#scratch[depth];
    if(prior && prior.length>=length)return prior;
    // Storage only: never cache caller values, keys or validation decisions.
    // eslint-disable-next-line unicorn/no-new-array
    const values=new Array<unknown>(length);
    const slots=this.#scratchSlots-(prior?.length??0)+length;
    if(depth<64 && length<=4096 && slots<=16384){
      this.#scratch[depth]=values;this.#scratchSlots=slots;
    }
    return values;
  }
  copy<T>(value:T):T {
    if(!value || typeof value!=='object') return value;
    if(this.#owned.has(value) || isOwnedNativeControllerRender(value) || isTransferredNativeRenderData(value)) return value;
    if(this.#visiting.has(value)) throw Error('RUNTIME_RENDER_TRANSPORT_CYCLE');
    const prototype=Object.getPrototypeOf(value);
    if(!Array.isArray(value) && prototype!==Object.prototype && prototype!==null)
      throw Error('RUNTIME_RENDER_TRANSPORT_DTO');
    this.#visiting.add(value);
    const depth=this.#depth++;let captured:unknown[]|undefined,present=0;
    try {
      // Match Object.entries' eager ordered capture, without a pair array per key.
      // Getters may remove or change later properties before their descriptor check.
      const keys=Reflect.ownKeys(value),children=this.#values(depth,keys.length);
      // Frozen accessors can still expose changing state. Only a complete set
      // of frozen data properties may be shared; mutable inputs already copy.
      let reusable=Object.isFrozen(value);
      captured=children;
      for(let i=0;i<keys.length;i++){
        const key=keys[i]!;
        if(typeof key!=='string'||!enumerableOwn(value,key)){
          // Array length is reproduced by the array constructor. Other hidden
          // or symbol properties are outside the enumerable-string DTO copy.
          if(!(Array.isArray(value)&&key==='length'))reusable=false;
          continue;
        }
        if(reusable){
          const descriptor=Object.getOwnPropertyDescriptor(value,key);
          if(!descriptor||!Object.hasOwn(descriptor,'value'))reusable=false;
        }
        const child=(value as Record<string,unknown>)[key];
        keys[present]=key;children[present++]=child;
      }
      keys.length=present;let same=true;
      for(let i=0;i<present;i++){
        const child=this.copy(children[i]);if(child!==children[i])same=false;children[i]=child;
      }
      same=reusable&&same;
      if(same) {this.#owned.add(value);return value;}
      // Preserve sparse array holes; filling the array would change the DTO.
      // eslint-disable-next-line unicorn/no-new-array
      const copy=Array.isArray(value)?new Array(value.length):Object.create(prototype);
      for(let i=0;i<keys.length;i++)
        Object.defineProperty(copy,keys[i]!,{value:children[i],enumerable:true,writable:true,configurable:true});
      Object.freeze(copy);this.#owned.add(copy);return copy as T;
    } finally {
      // Keep capacity but release every caller/copy reference, including errors.
      if(captured)for(let i=0;i<present;i++)captured[i]=undefined;
      this.#depth--;this.#visiting.delete(value);
    }
  }
}
/** Bridge callbacks may provide mutable copies. Each subscriber owns a detached
 * immutable baseline; reused payloads take the copier's constant-time owned path. */
function createPrivateRuntimeRenderOwner() {
    // Only the private MessagePort receiver may consume this graph. Structured
    // clone has already detached caller identity and removed accessors/symbols;
    // ordinary bridge callbacks must keep the generic copier below.
    const visiting = new WeakSet<object>();
    const consume = <T>(value: T): T => {
      if (!value || typeof value !== 'object') return value;
      // The module-private proof already records every successful deep freeze.
      // It retains no graph and is valid across private subscriber lifetimes.
      if (privateRenderData.has(value) || isOwnedNativeControllerRender(value)) return value;
      if (visiting.has(value)) throw Error('RUNTIME_RENDER_TRANSPORT_CYCLE');
      const prototype = Object.getPrototypeOf(value);
      if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null)
        throw Error('RUNTIME_RENDER_TRANSPORT_DTO');
      visiting.add(value);
      try {
        // Keep eager property capture; primitive leaves have no ownership work.
        for (const child of Object.values(value))
          if (child && typeof child === 'object') consume(child);
        Object.freeze(value);
        privateRenderData.add(value);
        return value;
      } finally {
        visiting.delete(value);
      }
    };
    return consume;
}
// Private proofs are shared across receivers, while this synchronous traversal
// owns its cycle guard. Failed admission clears the guard in finally.
const ownPrivateRenderPatchValue = createPrivateRuntimeRenderOwner();
export function createRuntimeRenderPayloadOwner(ownership?: 'message-port-transfer/1') {
  if (ownership !== undefined && ownership !== 'message-port-transfer/1')
    throw Error('RUNTIME_RENDER_TRANSPORT_OWNERSHIP');
  if (ownership === 'message-port-transfer/1') return createPrivateRuntimeRenderOwner();
  const transport = new ImmutableRenderTransport();
  return (payload: Snapshot['payload']) => transport.copy(payload);
}

function validateDelta(patch: NativeRenderPatch, base: Snapshot['payload'], ownership?: 'message-port-transfer/1'): void {
  for (const key of ['cameras', 'drawables', 'lights', 'resources'] as const) {
    const part = patch[key];
    if (!part || !Array.isArray(part.changed) ||
        (part.order !== undefined && !Array.isArray(part.order)))
      throw Error('RUNTIME_RENDER_DELTA_ENTRIES');
    const privateBase = ownership === 'message-port-transfer/1' && privateRenderData.has(base[key]);
    if (privateBase && part.order === undefined && part.changed.length === 0 &&
        validatedPrivateDeltaBases.has(base[key])) continue;
    const ids = part.changed.map(item => item?.id);
    if (ids.some(id => typeof id !== 'string' || !id.length) || new Set(ids).size !== ids.length)
      throw Error('RUNTIME_RENDER_DELTA_ENTRIES');
    const order = part.order ?? base[key].map(item => item.id);
    const membership = new Set(order);
    if (order.some(id => typeof id !== 'string' || !id.length) || membership.size !== order.length ||
        ids.some(id => !membership.has(id)))
      throw Error('RUNTIME_RENDER_DELTA_ENTRIES');
    if (privateBase && part.order === undefined) validatedPrivateDeltaBases.add(base[key]);
  }
}
export type RuntimePublication = {
  version: 'runtime-publication/1' | 'runtime-publication/2' | 'runtime-publication/3' | 'runtime-publication/4';
  audio?: NativeAudioPublicationDelivery;
  runtime: Omit<
    RuntimeSessionSummary,
    'renderSnapshot' | 'nativeAudioSnapshot'
  >;
  render:
    | { kind: 'replace'; snapshot: Snapshot | undefined }
    | {
        kind: 'reuse';
        baseSequence: number;
        snapshot: Omit<Snapshot, 'payload'>;
      }
    | { kind: 'delta'; baseSequence: number; snapshot: Omit<Snapshot, 'payload'>; patch: NativeRenderPatch };
};

/** Per subscription, cold/full on identity change; unchanged payloads are omitted.
 * Output is independently owned. No mutable game state is shared with listeners. */
export class RuntimePublicationEncoder {
  #previous: Snapshot | undefined;
  #revision: string | undefined;
  #render = new NativeRenderEncoder();
  readonly #audio = new NativeAudioPublicationDeliveryEncoder();
  readonly #ownership:RuntimePublicationOwnership;
  readonly #transport = new ImmutableRenderTransport();
  constructor(ownership:RuntimePublicationOwnership='mutable-copy') {
    if(ownership!=='mutable-copy' && ownership!=='immutable-transport')
      throw Error('RUNTIME_PUBLICATION_OWNERSHIP');
    this.#ownership=ownership;
  }
  #copyRender<T>(value:T):T {
    return this.#ownership==='immutable-transport'?this.#transport.copy(value):structuredClone(value);
  }
  #finish(update:RuntimePublication):RuntimePublication {
    return this.#ownership==='immutable-transport'?immutable(update):update;
  }
  encode(runtime: RuntimeSessionSummary): RuntimePublication {
    const {
      renderSnapshot: snapshot,
      nativeAudioSnapshot: _audio,
      ...status
    } = runtime;
    const audio = this.#audio.encode(runtime);
    const version = audio && 'version' in audio ? ('runtime-publication/4' as const) : audio
      ? ('runtime-publication/2' as const)
      : ('runtime-publication/1' as const);
    const previous = this.#previous;
    const continuous = snapshot && previous &&
      snapshot.sessionId === previous.sessionId &&
      runtime.executionRevision === this.#revision &&
      snapshot.generation === previous.generation &&
      snapshot.sequence > previous.sequence;
    this.#previous = snapshot;
    this.#revision = runtime.executionRevision;
    if (
      continuous &&
      snapshot.payload === previous.payload
    ) {
      const { payload: _payload, ...identity } = snapshot;
      return this.#finish({
        version,
        ...(audio ? { audio } : {}),
        runtime: structuredClone(status),
        render: {
          kind: 'reuse',
          baseSequence: previous.sequence,
          snapshot: structuredClone(identity),
        },
      });
    }
    if (continuous) {
      const { payload, ...identity } = snapshot;
      const patch = this.#render.encode(payload);
      if (!patch) throw Error('RUNTIME_RENDER_DELTA_MISSING');
      return this.#finish({
        version: version === 'runtime-publication/4' ? version : 'runtime-publication/3',
        ...(audio ? { audio } : {}),
        runtime: structuredClone(status),
        render: { kind: 'delta', baseSequence: previous.sequence,
          snapshot: structuredClone(identity), patch: this.#copyRender(patch) },
      });
    }
    this.#render = new NativeRenderEncoder();
    this.#render.encode(snapshot?.payload);
    return this.#finish({
      version,
      ...(audio ? { audio } : {}),
      runtime: structuredClone(status),
      render: { kind: 'replace', snapshot: this.#copyRender(snapshot) },
    });
  }
}

/** Identity survives baseline loss. Control-only empty states carry no world. */
export type RuntimePublicationCursor = Pick<RuntimeSessionSummary,
  'sessionId'|'executionRevision'|'generation'|'sequence'|'tick'|'status'>;
export function runtimePublicationCursor(value: RuntimePublicationCursor): RuntimePublicationCursor {
  const {sessionId,executionRevision,generation,sequence,tick,status}=value;
  return {sessionId,executionRevision,generation,sequence,tick,status};
}
export function validateRuntimePublicationOrder(previous: RuntimePublicationCursor | undefined,
  next: RuntimePublicationCursor): boolean {
  const integer=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
  // Existing empty stop notifications carry no world; never use them as a baseline.
  if(next.status==='stopped' && next.sessionId===undefined && next.executionRevision===undefined &&
      next.generation===undefined && next.sequence===undefined) return false;
  if(!integer(next.generation)||!integer(next.sequence)||!integer(next.tick) ||
      (next.sessionId===undefined)!==(next.executionRevision===undefined) ||
      (next.sessionId!==undefined && (typeof next.sessionId!=='string'||!next.sessionId.startsWith('session:')||
        typeof next.executionRevision!=='string'||!next.executionRevision.length)))
    throw Error('RUNTIME_PUBLICATION_IDENTITY');
  if(!previous || previous.generation===undefined) return false;
  if(next.generation!<previous.generation || (next.generation===previous.generation &&
      previous.sequence!==undefined && next.sequence!<previous.sequence))
    throw Error('RUNTIME_PUBLICATION_STALE: stale publication');
  if(next.generation!==previous.generation)return false;
  if(previous.sessionId && next.sessionId &&
      (previous.sessionId!==next.sessionId || previous.executionRevision!==next.executionRevision))
    throw Error('RUNTIME_PUBLICATION_IDENTITY');
  if(previous.sessionId===next.sessionId && next.sessionId!==undefined && next.tick<previous.tick)
    throw Error('RUNTIME_PUBLICATION_STALE: stale publication tick');
  return next.sequence===previous.sequence;
}
export function isStaleRuntimePublicationError(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith('RUNTIME_PUBLICATION_STALE:');
}

/** Internal ordered stream consumer. A missing base must fail, never show an old world. */
export function applyRuntimePublication(
  previous: RuntimeSessionSummary | undefined,
  delivery: RuntimePublicationDelivery,
  ownership?: 'message-port-transfer/1',
): RuntimeSessionSummary {
  const update=unpackRuntimeControllerPublication(delivery,ownership);
  if (
    update.version !== 'runtime-publication/1' &&
    update.version !== 'runtime-publication/2' &&
    update.version !== 'runtime-publication/3' &&
    update.version !== 'runtime-publication/4'
  )
    throw Error('RUNTIME_PUBLICATION_VERSION');
  if (update.version === 'runtime-publication/2' && !update.audio)
    throw Error('RUNTIME_AUDIO_MISSING');
  if ((update.version === 'runtime-publication/4') !== !!(update.audio && 'version' in update.audio))
    throw Error('RUNTIME_AUDIO_DELIVERY_VERSION');
  if (update.version !== 'runtime-publication/4' && (update.version === 'runtime-publication/3') !== (update.render.kind === 'delta'))
    throw Error('RUNTIME_RENDER_DELTA_VERSION');
  const duplicate=validateRuntimePublicationOrder(previous,update.runtime);
  const candidate=update.render.snapshot;
  if(candidate && (candidate.sessionId!==update.runtime.sessionId || candidate.generation!==update.runtime.generation ||
      candidate.sequence!==update.runtime.sequence || candidate.tick!==update.runtime.tick || !update.runtime.executionRevision))
    throw Error('RUNTIME_PUBLICATION_IDENTITY');
  const nativeAudioSnapshot =
    update.audio
      ? applyNativeAudioPublicationDelivery(previous, update.runtime, update.audio!)
      : undefined;
  if (update.render.kind === 'replace' && duplicate && previous && !update.audio) return previous;
  if (update.render.kind === 'replace')
    return {
      ...update.runtime,
      ...(nativeAudioSnapshot ? { nativeAudioSnapshot } : {}),
      renderSnapshot: update.render.snapshot,
    };
  const base = previous?.renderSnapshot,
    snapshot = update.render.snapshot;
  if (
    !base ||
    base.sessionId !== snapshot.sessionId ||
    base.generation !== snapshot.generation ||
    base.sequence !== update.render.baseSequence ||
    base.sequence >= snapshot.sequence
  )
    throw Error('RUNTIME_PUBLICATION_BASE_MISMATCH');
  if (update.render.kind === 'delta') {
    if (previous?.sessionId !== update.runtime.sessionId ||
        previous.executionRevision !== update.runtime.executionRevision ||
        previous.generation !== update.runtime.generation ||
        snapshot.sessionId !== update.runtime.sessionId ||
        snapshot.generation !== update.runtime.generation ||
        snapshot.sequence !== update.runtime.sequence ||
        snapshot.tick !== update.runtime.tick ||
        previous.sequence !== update.render.baseSequence)
      throw Error('RUNTIME_PUBLICATION_IDENTITY');
    validateDelta(update.render.patch, base.payload, ownership);
    const identity = {session:snapshot.sessionId, revision:update.runtime.executionRevision!, tick:snapshot.tick};
    const payload = ownership === 'message-port-transfer/1'
      ? applyNativeRenderPatchWithOwner(base.payload, update.render.patch, identity, ownPrivateRenderPatchValue)
      : applyNativeRenderPatch(base.payload, update.render.patch, identity);
    return { ...update.runtime, ...(nativeAudioSnapshot ? { nativeAudioSnapshot } : {}),
      renderSnapshot: { ...snapshot, payload } };
  }
  return {
    ...update.runtime,
    ...(nativeAudioSnapshot ? { nativeAudioSnapshot } : {}),
    renderSnapshot: { ...snapshot, payload: base.payload },
  };
}
