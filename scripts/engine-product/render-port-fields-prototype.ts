// Rejected performance prototype; not imported by the ordinary Studio.
import type {Identity, NativeRenderPatch, Payload} from '../../studio/contracts/session-data.ts';
import type {NativeWorkerRenderFields} from '../../studio/contracts/native-worker-render-delivery.ts';
import {NativeWorkerRenderFieldEncoder, NativeWorkerRenderFieldDecoder} from '../../studio/presentation/native-worker-render-fields.ts';
import type {RuntimeSessionSummary} from '../../studio/workspace/workspace-types.ts';
import {runtimePublicationCursor, validateRuntimePublicationOrder, type RuntimePublicationCursor} from '../../studio/workspace/native-runtime-publication.ts';
import type {RuntimeControllerPortDelivery} from '../../studio/electron/runtime-controller-port-layout.ts';

type Metadata = Omit<NativeWorkerRenderFields, 'version' | 'delivery'>;
type FieldsDelivery = {version: 'runtime-render-fields/1'; epoch: number; delivery: RuntimeControllerPortDelivery; fields: Metadata | null};
export type RuntimeRenderPortDelivery = RuntimeControllerPortDelivery | FieldsDelivery;
const kinds = ['cameras', 'drawables', 'lights', 'resources'] as const;
const capacity = 4096;
const publication = (value: RuntimeControllerPortDelivery) => value.version === 'runtime-controller-layout-reuse/1' ? value.publication : value;
const identity = (value: RuntimeControllerPortDelivery): Identity => {
  const r = publication(value).runtime;
  if (!r.sessionId || !r.executionRevision) throw Error('RUNTIME_PORT_RENDER_FIELDS_IDENTITY');
  return {session: r.sessionId, revision: r.executionRevision, tick: r.tick};
};
function patch(value: RuntimeControllerPortDelivery, next: NativeRenderPatch): RuntimeControllerPortDelivery {
  const p = publication(value);
  if (p.render.kind !== 'delta') throw Error('RUNTIME_PORT_RENDER_FIELDS_DELTA');
  const render = {...p.render, patch: next};
  return value.version === 'runtime-controller-layout-reuse/1'
    ? {...value, publication: {...value.publication, render}} : {...value, render};
}

/** Same field protocol as the Worker; retained rows belong to this port only. */
export class RenderPortFieldEncoder {
  readonly #fields = new NativeWorkerRenderFieldEncoder();
  #epoch = 0;
  #keys: string[] | undefined;
  #cursor: RuntimePublicationCursor | undefined;
  clear() {
    this.#fields.clear(); this.#cursor = undefined; this.#keys = undefined;
    if (!Number.isSafeInteger(++this.#epoch)) throw Error('RUNTIME_PORT_RENDER_FIELDS_EPOCH');
  }
  get work() {return {...this.#fields.work, capacity};}
  encode(value: RuntimeControllerPortDelivery): RuntimeRenderPortDelivery {
    const {render, runtime} = publication(value);
    // Original admission owns stale/duplicate/malformed publication behavior.
    // They must not become a basis for a later valid field delta.
    try {if (validateRuntimePublicationOrder(this.#cursor, runtime)) return value;}
    catch {return value;}
    if (render.kind === 'replace') this.clear();
    if (runtime.generation !== undefined) this.#cursor = runtimePublicationCursor(runtime);
    if (render.kind === 'replace') return value;
    if (render.kind !== 'delta') return value;
    const count = kinds.reduce((n, k) => n + render.patch[k].changed.length, 0);
    if (!count && !kinds.some(k => render.patch[k].order)) return value;
    if (this.#fields.work.entries + count > capacity) {
      this.clear(); this.#cursor = runtimePublicationCursor(runtime);
      return {version: 'runtime-render-fields/1', epoch: this.#epoch, delivery: value, fields: null};
    }
    const encoded = this.#fields.encode(render.patch, identity(value))! as NativeWorkerRenderFields;
    for (const kind of kinds) for (const update of encoded.updates[kind]) {
      // Key arrays are created by the private encoder, never borrowed callers.
      // Share the last exact shape so transport charging and structured clone
      // visit one immutable key list instead of one per changed material row.
      if (this.#keys?.length === update.keys.length && update.keys.every((key, i) => key === this.#keys![i]))
        update.keys = this.#keys;
      else {Object.freeze(update.keys); this.#keys = update.keys;}
    }
    const {version: _version, delivery, ...fields} = encoded;
    return {version: 'runtime-render-fields/1', epoch: this.#epoch, delivery: patch(value, delivery as NativeRenderPatch), fields};
  }
}

/** Admission owns commit; a failed candidate cannot change retained rows. */
export class RenderPortFieldDecoder {
  #fields = new NativeWorkerRenderFieldDecoder();
  #epoch = -1;
  #payload: Payload | undefined;
  #pending: {value: FieldsDelivery; decoder: NativeWorkerRenderFieldDecoder; encoded: NativeWorkerRenderFields; expanded: NativeRenderPatch} | undefined;
  clear() {this.#fields.clear(); this.#epoch = -1; this.#payload = undefined; this.#pending = undefined;}
  get work() {return {...this.#fields.work, capacity};}
  expand(value: RuntimeRenderPortDelivery): RuntimeControllerPortDelivery {
    this.#pending = undefined;
    if (value.version !== 'runtime-render-fields/1') return value;
    if (Reflect.ownKeys(value).length !== 4 || !['version', 'epoch', 'delivery', 'fields'].every(k => Object.hasOwn(value, k)) ||
        !Number.isSafeInteger(value.epoch) || value.epoch < 0 || value.epoch < this.#epoch)
      throw Error('RUNTIME_PORT_RENDER_FIELDS');
    const p = publication(value.delivery);
    if (p.render.kind !== 'delta') throw Error('RUNTIME_PORT_RENDER_FIELDS_DELTA');
    if (value.fields === null) return value.delivery;
    if (!value.fields || typeof value.fields !== 'object' || Array.isArray(value.fields) ||
        Reflect.ownKeys(value.fields).length !== 4 || !['serial', 'baseSerial', 'owner', 'updates'].every(k => Object.hasOwn(value.fields!, k)))
      throw Error('RUNTIME_PORT_RENDER_FIELDS');
    const encoded: NativeWorkerRenderFields = {...value.fields, version: 'native-worker-render-fields/1', delivery: p.render.patch};
    // A full refresh may be an ignored duplicate in the original subscriber.
    // Its next valid delta still starts a new private cache, without exposing or
    // committing anything until the original admission publishes that delta.
    const decoder = value.epoch > this.#epoch ? new NativeWorkerRenderFieldDecoder() : this.#fields;
    const expanded = decoder.expand(encoded, this.#payload, identity(value.delivery)) as NativeRenderPatch;
    if (decoder.work.entries + kinds.reduce((n, k) => n + expanded[k].changed.length, 0) > capacity)
      throw Error('RUNTIME_PORT_RENDER_FIELDS_CAPACITY');
    this.#pending = {value, decoder, encoded, expanded};
    return patch(value.delivery, expanded);
  }
  commit(value: RuntimeRenderPortDelivery, state: RuntimeSessionSummary) {
    if (value.version === 'runtime-render-fields/1') {
      if (value.fields === null) this.#fields.clear();
      else {
        if (this.#pending?.value !== value) throw Error('RUNTIME_PORT_RENDER_FIELDS_COMMIT');
        this.#pending.decoder.commit(this.#pending.encoded, this.#pending.expanded);
        this.#fields = this.#pending.decoder;
      }
      this.#epoch = value.epoch;
    } else if (publication(value).render.kind === 'replace') this.#fields.clear();
    this.#payload = state.renderSnapshot?.payload;
    this.#pending = undefined;
  }
}
