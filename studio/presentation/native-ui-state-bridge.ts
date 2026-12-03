import type { NativeUiStatePatch, Journal } from '../contracts/session-data.ts';
import type { NativeUiStateDocument } from '../contracts/compiled-project.ts';
import type { NativeUiStateChange } from '../contracts/session-data.ts';
import { ProjectError } from '../contracts/project.ts';

type Identity = { session: string; revision: string; tick: number };
const id = (document: string, node: string) => `${document}\0${node}`;
function reject(): never {
  throw new ProjectError(
    'NATIVE_UI_STATE_BRIDGE_INVALID',
    'Invalid UI state identity, baseline or binding.',
  );
}

export class NativeUiStateEncoder {
  #identity: Identity | undefined;
  #serial = 0;
  #epoch = -1;
  #sent = 0;
  get work() {
    return { sentNodes: this.#sent };
  }
  encode(
    identity: Identity,
    documents: NativeUiStateDocument[] | undefined,
    journal: Journal | undefined,
  ): NativeUiStatePatch | null | undefined {
    if (!documents) {
      const had = !!this.#identity;
      this.#identity = undefined;
      this.#serial = 0;
      return had ? null : undefined;
    }
    const reset =
      !this.#identity ||
      this.#identity.session !== identity.session ||
      this.#identity.revision !== identity.revision;
    if (reset && !journal?.replace) reject();
    if (!reset && journal?.replace) reject();
    if (!journal) return undefined;
    const baseSerial = this.#serial;
    this.#serial = reset ? 0 : this.#serial + 1;
    if (reset) this.#epoch++;
    if (
      !Number.isSafeInteger(this.#serial) ||
      !Number.isSafeInteger(this.#epoch)
    )
      reject();
    this.#identity = { ...identity };
    this.#sent += journal.changes.length;
    return {
      version: 'native-worker-ui-state/1',
      session: identity.session,
      execution: identity.revision,
      serial: this.#serial,
      epoch: this.#epoch,
      reset,
      ...(reset ? { documents } : { baseSerial }),
      changes: journal.changes,
    };
  }
}

/** Ordered worker consumer. Validate the complete patch before any state mutation. */
export class NativeUiStateDecoder {
  #identity: Identity | undefined;
  #serial = 0;
  #epoch = -1;
  #limits = new Map<string, number>();
  #documents = new Map<string, string[]>();
  #rows = new Map<string, NativeUiStateChange>();
  #pending = new Map<string, NativeUiStateChange>();
  #replace = false;
  get active() {
    return !!this.#identity;
  }
  clear() {
    this.#epoch = -1;
    this.#identity = undefined;
    this.#serial = 0;
    this.#limits.clear();
    this.#documents.clear();
    this.#rows.clear();
    this.#pending.clear();
    this.#replace = false;
  }
  snapshot(document: string) {
    const nodes = this.#documents.get(document);
    if (!nodes) return undefined;
    return Object.freeze(
      nodes.map((node) =>
        Object.freeze({
          node,
          fields: this.#rows.get(id(document, node))!.fields,
        }),
      ),
    );
  }
  drain(): Journal | undefined {
    if (!this.#replace && !this.#pending.size) return undefined;
    const result = Object.freeze({
      replace: this.#replace,
      changes: Object.freeze([...this.#pending.values()]),
    });
    this.#replace = false;
    this.#pending.clear();
    return result;
  }
  accept(patch: NativeUiStatePatch | null | undefined, identity: Identity) {
    if (
      !identity ||
      typeof identity.session !== 'string' ||
      typeof identity.revision !== 'string' ||
      !Number.isSafeInteger(identity.tick) ||
      identity.tick < 0
    )
      reject();
    const same =
      this.#identity?.session === identity.session &&
      this.#identity.revision === identity.revision;
    if (patch === null) {
      if (same && identity.tick < this.#identity!.tick) reject();
      const epoch = this.#epoch;
      this.clear();
      this.#epoch = epoch;
      return;
    }
    if (patch === undefined) {
      if (this.#identity && (!same || identity.tick < this.#identity.tick))
        reject();
      if (this.#identity) this.#identity = { ...identity };
      return;
    }
    if (
      patch.version !== 'native-worker-ui-state/1' ||
      patch.session !== identity.session ||
      patch.execution !== identity.revision ||
      typeof patch.reset !== 'boolean' ||
      !Number.isSafeInteger(patch.serial) ||
      !Number.isSafeInteger(patch.epoch) ||
      patch.epoch < 0 ||
      patch.serial < 0 ||
      !Array.isArray(patch.changes)
    )
      reject();
    let limits = this.#limits,
      documents = this.#documents;
    if (patch.reset) {
      if (
        same ||
        patch.serial !== 0 ||
        patch.baseSerial !== undefined ||
        patch.epoch !== this.#epoch + 1
      )
        reject();
      ({ limits, documents } = bindings(patch.documents));
      if (patch.changes.length !== limits.size) reject();
    } else if (
      !same ||
      identity.tick < this.#identity!.tick ||
      patch.documents !== undefined ||
      patch.baseSerial !== this.#serial ||
      patch.serial !== this.#serial + 1 ||
      patch.epoch !== this.#epoch
    )
      reject();
    if (patch.changes.length > limits.size) reject();
    const staged = new Map<string, NativeUiStateChange>();
    for (const change of patch.changes) {
      if (
        !change ||
        typeof change.document !== 'string' ||
        typeof change.node !== 'string'
      )
        reject();
      const key = id(change.document, change.node),
        limit = limits.get(key),
        fields = change.fields;
      if (
        limit === undefined ||
        staged.has(key) ||
        !fields ||
        Object.keys(fields).length !== 3 ||
        typeof fields.text !== 'string' ||
        typeof fields.visible !== 'boolean' ||
        typeof fields.enabled !== 'boolean' ||
        Buffer.byteLength(fields.text) > limit
      )
        reject();
      staged.set(
        key,
        Object.freeze({
          document: change.document,
          node: change.node,
          fields: Object.freeze({ ...fields }),
        }),
      );
    }
    if (patch.reset) {
      this.#rows = new Map();
      this.#pending = new Map();
      this.#replace = true;
    }
    for (const [key, row] of staged) {
      this.#rows.set(key, row);
      this.#pending.set(key, row);
    }
    this.#limits = limits;
    this.#documents = documents;
    this.#identity = { ...identity };
    this.#serial = patch.serial;
    this.#epoch = patch.epoch;
  }
}

function bindings(source: NativeUiStateDocument[] | undefined) {
  if (!Array.isArray(source) || source.length > 64) reject();
  const documents = new Map<string, string[]>(),
    limits = new Map<string, number>();
  for (const document of source) {
    if (
      !document ||
      typeof document.id !== 'string' ||
      document.id.length > 256 ||
      !/^[a-zA-Z0-9_./-]+:[a-zA-Z0-9_:./-]+$/u.test(document.id) ||
      documents.has(document.id) ||
      !Array.isArray(document.bindings) ||
      document.bindings.length > 4096 ||
      !Number.isSafeInteger(document.staticTextBytes) ||
      document.staticTextBytes < 0 ||
      document.staticTextBytes > 65536
    )
      reject();
    let reserved = document.staticTextBytes;
    const nodes: string[] = [];
    for (const binding of document.bindings) {
      if (
        !binding ||
        typeof binding.node !== 'string' ||
        !binding.node ||
        Buffer.byteLength(binding.node) > 256 ||
        /\p{Cc}/u.test(binding.node) ||
        !Number.isSafeInteger(binding.maxTextBytes) ||
        binding.maxTextBytes < 0 ||
        binding.maxTextBytes > 65536
      )
        reject();
      const key = id(document.id, binding.node);
      if (limits.has(key)) reject();
      reserved += binding.maxTextBytes;
      if (reserved > 65536) reject();
      limits.set(key, binding.maxTextBytes);
      nodes.push(binding.node);
    }
    documents.set(document.id, nodes);
  }
  return { limits, documents };
}
