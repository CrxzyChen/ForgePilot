import type {Entry, Identity, NativeRenderPatch, Payload} from '../contracts/session-data.ts';
import type {NativeWorkerControllerDelivery, NativeWorkerRenderDelivery, NativeWorkerRenderFields, NativeWorkerRenderFieldUpdate} from '../contracts/native-worker-render-delivery.ts';

const kinds = ['cameras', 'drawables', 'lights', 'resources'] as const;
type Kind = typeof kinds[number];
type Row = Entry & Record<string, unknown>;
const empty = () => ({cameras: new Map<string, Row>(), drawables: new Map<string, Row>(), lights: new Map<string, Row>(), resources: new Map<string, Row>()});
const owner = (identity: Identity, scene: string) => JSON.stringify([identity.session, identity.revision, scene]);
function fail(): never {throw Error('NATIVE_WORKER_RENDER_FIELDS_INVALID');}
function replaceKind<K extends Kind>(patch: NativeRenderPatch, kind: K, changed: Entry[]) {
  patch[kind] = {...patch[kind], changed} as NativeRenderPatch[K];
}
function fields(value: unknown, keys: readonly string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Reflect.ownKeys(value).length !== keys.length || keys.some(k => !Object.hasOwn(value, k))) fail();
}
function patchOf(value: NativeWorkerControllerDelivery): NativeRenderPatch {
  return !('version' in value) ? value : value.version === 'native-worker-controller-layout/1' ? value.delivery.patch : value.patch;
}
function replacePatch(value: NativeWorkerControllerDelivery, patch: NativeRenderPatch): NativeWorkerControllerDelivery {
  if (!('version' in value)) return patch;
  return value.version === 'native-worker-controller-layout/1' ? {...value, delivery: {...value.delivery, patch}} : {...value, patch};
}

/** Retains only current immutable entries; never retains transferred numeric buffers. */
export class NativeWorkerRenderFieldEncoder {
  #rows = empty();
  #serial = 0;
  #owner: string | undefined;
  clear() {this.#rows = empty(); this.#serial = 0; this.#owner = undefined;}
  get work() {return {entries: kinds.reduce((n, k) => n + this.#rows[k].size, 0), serial: this.#serial};}
  encode(value: NativeWorkerControllerDelivery | null | undefined, identity: Identity): NativeWorkerRenderDelivery | null | undefined {
    if (value === undefined) return value;
    if (value === null) {this.clear(); return value;}
    const original = patchOf(value), key = owner(identity, original.activeSceneId);
    if (key !== this.#owner) this.#rows = empty();
    const patch = {...original}, updates: NativeWorkerRenderFields['updates'] = {cameras: [], drawables: [], lights: [], resources: []};
    for (const kind of kinds) {
      const rows = this.#rows[kind], changed: Entry[] = [];
      for (const entry of original[kind].changed) {
        const row = entry as Row, previous = rows.get(row.id), keys = Object.keys(row);
        let update: NativeWorkerRenderFieldUpdate | undefined;
        if (previous && Object.isFrozen(previous) && Object.isFrozen(row) && keys.length <= 256) {
          const values: Record<string, unknown> = {}, shared = keys.filter(k => k !== 'id' && Object.hasOwn(previous, k) && Object.is(previous[k], row[k]) &&
            (row[k] === null || typeof row[k] !== 'object' || Object.isFrozen(row[k])));
          if (shared.length) {
            const reused = new Set(shared);
            for (const k of keys) if (!reused.has(k)) Object.defineProperty(values, k, {value: row[k], enumerable: true, configurable: true, writable: true});
            update = {id: row.id, keys, values};
          }
        }
        if (update) updates[kind].push(update); else changed.push(entry);
        rows.set(row.id, row);
      }
      if (original[kind].order) {
        const keep = new Set(original[kind].order);
        for (const id of rows.keys()) if (!keep.has(id)) rows.delete(id);
      }
      // Full rows retain the canonical type; partial fields live only in updates.
      replaceKind(patch, kind, changed);
    }
    const baseSerial = this.#serial, serial = baseSerial + 1;
    if (!Number.isSafeInteger(serial)) fail();
    this.#serial = serial; this.#owner = key;
    return {version: 'native-worker-render-fields/1', serial, baseSerial, owner: key, delivery: replacePatch(value, patch), updates};
  }
}

/** Expansion is speculative. Only the owner commits after all original admission. */
export class NativeWorkerRenderFieldDecoder {
  #rows = empty();
  #serial = 0;
  #owner: string | undefined;
  #indexWrites = 0;
  clear() {this.#rows = empty(); this.#serial = 0; this.#owner = undefined; this.#indexWrites = 0;}
  get work() {return {entries: kinds.reduce((n, k) => n + this.#rows[k].size, 0), indexWrites: this.#indexWrites, serial: this.#serial};}
  expand(value: NativeWorkerRenderDelivery, previous: Payload | undefined, identity?: Identity): NativeWorkerControllerDelivery {
    if (!('version' in value) || value.version !== 'native-worker-render-fields/1') return value;
    fields(value, ['version', 'serial', 'baseSerial', 'owner', 'delivery', 'updates']);
    if (!identity || !Number.isSafeInteger(value.serial) || value.serial !== this.#serial + 1 || value.baseSerial !== this.#serial ||
        !value.delivery || ('version' in value.delivery && value.delivery.version === ('native-worker-render-fields/1' as string))) fail();
    const original = patchOf(value.delivery), key = owner(identity, original.activeSceneId);
    if (value.owner !== key) fail();
    fields(value.updates, kinds);
    const patch = {...original};
    for (const kind of kinds) {
      const updates = value.updates[kind];
      if (!Array.isArray(updates) || updates.length > (previous?.[kind].length ?? 0)) fail();
      if (!updates.length) continue;
      if (this.#owner !== key || previous?.activeSceneId !== original.activeSceneId) fail();
      const old = this.#rows[kind], seen = new Set<string>(original[kind].changed.map(row => row.id));
      const changed: Entry[] = [...original[kind].changed];
      for (const update of updates) {
        fields(update, ['id', 'keys', 'values']);
        const before = old.get(update.id);
        if (!before || seen.has(update.id) || !Array.isArray(update.keys) || !update.keys.length || update.keys.length > 256 ||
            update.keys.some(k => typeof k !== 'string') || new Set(update.keys).size !== update.keys.length || !update.keys.includes('id') ||
            !update.values || typeof update.values !== 'object' || Array.isArray(update.values) || !Object.hasOwn(update.values, 'id') || update.values.id !== update.id) fail();
        const selected = new Set(update.keys);
        if (Reflect.ownKeys(update.values).some(k => typeof k !== 'string' || !selected.has(k))) fail();
        const row = Object.fromEntries(update.keys.map(k => {
          if (Object.hasOwn(update.values, k)) return [k, update.values[k]];
          if (!Object.hasOwn(before, k)) fail();
          return [k, before[k]];
        })) as Row;
        changed.push(row); seen.add(update.id);
      }
      replaceKind(patch, kind, changed);
    }
    return replacePatch(value.delivery, patch);
  }
  commit(value: NativeWorkerRenderDelivery, expanded: NativeWorkerControllerDelivery) {
    if (!('version' in value) || value.version !== 'native-worker-render-fields/1') {this.clear(); return;}
    if (value.owner !== this.#owner) this.#rows = empty();
    const patch = patchOf(expanded);
    for (const kind of kinds) {
      const rows = this.#rows[kind];
      for (const row of patch[kind].changed) {rows.set(row.id, row as Row); this.#indexWrites++;}
      if (patch[kind].order) {
        const keep = new Set(patch[kind].order);
        for (const id of rows.keys()) if (!keep.has(id)) rows.delete(id);
      }
    }
    this.#serial = value.serial; this.#owner = value.owner;
  }
}
