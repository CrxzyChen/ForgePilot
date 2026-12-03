import { randomUUID } from 'node:crypto';
import { ProjectError } from '../contracts/project.ts';
import { createNativeUiClient } from './adapters/native-ui-client.ts';
import { readNativeUiSource } from '../compiler/native-ui-source.ts';
import type { NativeUiInputEvent, NativeUiInputReply, NativeUiStatePatch, NativeUiStateReply } from '../contracts/native-ui-protocol.ts';

type Options = Omit<
  Parameters<typeof createNativeUiClient>[0],
  'maxQueuedRequests'
> & { capacity?: number; signal?: AbortSignal };
type Reply = Record<string, unknown> & { revision: number };
function failure(code: string) {
  return new ProjectError(code, code);
}
function id(value: string) {
  if (typeof value !== 'string' || !value || Buffer.byteLength(value) > 256)
    throw failure('NATIVE_UI_HOST_ID');
  return value;
}
function size(value: [number, number]): [number, number] {
  if (
    !Array.isArray(value) ||
    value.length !== 2 ||
    !value.every((n) => Number.isFinite(n) && n >= 0 && n <= 1e9)
  )
    throw failure('NATIVE_UI_HOST_VIEWPORT');
  return [value[0], value[1]];
}
function observed(reply: Reply, ids?: readonly string[]) {
  if (
    !Array.isArray(reply.nodes) ||
    reply.nodes.length > 4096 ||
    (ids &&
      (reply.nodes.length !== ids.length ||
        reply.nodes.some((n, i) => !n || n.id !== ids[i])))
  )
    throw failure('NATIVE_UI_HOST_RESPONSE');
  return { revision: reply.revision, nodes: reply.nodes as unknown[] };
}

/** Own one UI process and resolve revisions at dispatch time, so callers never
 * maintain caches or synchronization tokens. No automatic retry after failure. */
export class NativeUiHost {
  static async openSource(
    options: Options,
    source: string,
    viewport: [number, number],
    expectedSha256?: string,
  ) {
    if (options.signal?.aborted) throw failure('NATIVE_UI_HOST_ABORTED');
    const loaded = await readNativeUiSource(
      options.projectRoot,
      source,
      options.signal,
    );
    if (
      expectedSha256 !== undefined &&
      loaded.receipt.sha256 !== expectedSha256
    )
      throw failure('NATIVE_UI_SOURCE_CHANGED');
    const host = await NativeUiHost.open(options, loaded.document, viewport);
    return { host, source: loaded.receipt };
  }
  readonly #client: ReturnType<typeof createNativeUiClient>;
  readonly #session = `ui-session:${randomUUID()}`;
  readonly #capacity: number;
  #revision = 0;
  #pending = 0;
  #closed = false;
  #detachAbort: (() => void) | undefined;
  #tail: Promise<void> = Promise.resolve();
  private constructor(options: Options) {
    this.#capacity = options.capacity ?? 16;
    if (
      !Number.isSafeInteger(this.#capacity) ||
      this.#capacity < 1 ||
      this.#capacity > 16
    )
      throw failure('NATIVE_UI_HOST_CAPACITY');
    this.#client = createNativeUiClient({ ...options, maxQueuedRequests: 1 });
    void this.#client.closed.then(() => {
      this.#closed = true;
      this.#detachAbort?.();
      this.#detachAbort = undefined;
    });
  }
  static async open(
    options: Options,
    document: unknown,
    viewport: [number, number],
  ) {
    if (options.signal?.aborted) throw failure('NATIVE_UI_HOST_ABORTED');
    const normalized = size(viewport);
    const host = new NativeUiHost(options);
    const signal = options.signal;
    if (signal) {
      const abort = () => {
        void host.dispose();
      };
      signal.addEventListener('abort', abort, { once: true });
      host.#detachAbort = () => signal.removeEventListener('abort', abort);
      if (signal.aborted) abort();
    }
    try {
      const reply = await host.#client.request<{
        session: string;
        revision: number;
      }>({
        op: 'open',
        session: host.#session,
        document,
        viewport: normalized,
      });
      if (signal?.aborted) throw failure('NATIVE_UI_HOST_ABORTED');
      if (host.#closed) throw failure('NATIVE_UI_HOST_CLOSED');
      if (reply?.session !== host.#session || reply.revision !== 0)
        throw failure('NATIVE_UI_HOST_RESPONSE');
      return host;
    } catch (error) {
      await host.dispose();
      if (signal?.aborted) throw failure('NATIVE_UI_HOST_ABORTED');
      throw error;
    }
  }
  get residency() {
    return { ...this.#client.residency, hostPending: this.#pending };
  }
  get work() {
    return { ...this.#client.work, revision: this.#revision };
  }
  get pid() {
    return this.#client.pid;
  }
  #enqueue<T>(
    op: string,
    fields: Record<string, unknown>,
    check: (reply: Reply) => T | Promise<T>,
    mutates = false,
  ): Promise<T> {
    if (this.#closed) return Promise.reject(failure('NATIVE_UI_HOST_CLOSED'));
    if (this.#pending >= this.#capacity)
      return Promise.reject(failure('NATIVE_UI_HOST_QUEUE_LIMIT'));
    this.#pending++;
    const operation = this.#tail
      .then(async () => {
        if (this.#closed) throw failure('NATIVE_UI_HOST_CLOSED');
        const revision = this.#revision;
        const value = await this.#client.request<Reply>({
          op,
          session: this.#session,
          revision,
          ...fields,
        });
        try {
          if (this.#closed) throw failure('NATIVE_UI_HOST_CLOSED');
          if (
            !value ||
            typeof value !== 'object' ||
            Array.isArray(value) ||
            !Number.isSafeInteger(value.revision) ||
            value.revision < revision ||
            value.revision > revision + (mutates ? 1 : 0)
          )
            throw failure('NATIVE_UI_HOST_RESPONSE');
          const result = await check(value);
          if (this.#closed) throw failure('NATIVE_UI_HOST_CLOSED');
          this.#revision = value.revision;
          return result;
        } catch (error) {
          this.#closed = true;
          this.#detachAbort?.();
          this.#detachAbort = undefined;
          await this.#client.dispose();
          throw error;
        }
      })
      .finally(() => {
        this.#pending--;
      });
    this.#tail = operation.then(
      () => {},
      () => {},
    );
    return operation;
  }
  snapshot() {
    return this.#enqueue('snapshot', {}, (reply) => ({
      ...observed(reply),
      focus: reply.focus,
      work: reply.work,
    }));
  }
  async observe(ids: readonly string[]) {
    if (
      !Array.isArray(ids) ||
      ids.length > 256 ||
      new Set(ids).size !== ids.length
    )
      throw failure('NATIVE_UI_HOST_SELECTION');
    const selected = ids.map(id);
    return this.#enqueue('observe', { ids: selected }, (reply) =>
      observed(reply, selected),
    );
  }
  async resize(viewport: [number, number]) {
    const selected = size(viewport);
    return this.#enqueue(
      'resize',
      { viewport: selected },
      (reply) => {
        if (typeof reply.changed !== 'boolean')
          throw failure('NATIVE_UI_HOST_RESPONSE');
        return { revision: reply.revision, changed: reply.changed };
      },
      true,
    );
  }
  /** Layout and its projection occupy one queue slot. Input cannot interleave
   * between the native resize and the snapshot of the committed geometry. */
  async resizeSnapshot(viewport: [number, number]) {
    const selected = size(viewport);
    return this.#layoutSnapshot('resize', { viewport: selected });
  }
  async scrollSnapshot(node: string, offset: number) {
    const selected = id(node);
    if (!Number.isFinite(offset) || offset < 0 || offset > 1e9)
      throw failure('NATIVE_UI_HOST_SCROLL');
    return this.#layoutSnapshot('scroll', { id: selected, offset });
  }
  #layoutSnapshot(op: 'resize' | 'scroll', fields: Record<string, unknown>) {
    return this.#enqueue(
      op,
      fields,
      async (reply) => {
        if (typeof reply.changed !== 'boolean')
          throw failure('NATIVE_UI_HOST_RESPONSE');
        if (!reply.changed)
          return { revision: reply.revision, changed: false as const };
        const snapshot = await this.#client.request<Reply>({
          op: 'snapshot',
          session: this.#session,
          revision: reply.revision,
        });
        if (
          snapshot?.revision !== reply.revision ||
          (snapshot.focus !== null && typeof snapshot.focus !== 'string')
        )
          throw failure('NATIVE_UI_HOST_RESPONSE');
        return {
          ...observed(snapshot),
          changed: true as const,
          focus: snapshot.focus as string | null,
        };
      },
      true,
    );
  }
  async patch(node: string, fields: NativeUiStatePatch) {
    const { revision, changed, visited } = await this.patchProjection(
      node,
      fields,
    );
    return { revision, changed, visited };
  }
  async patchProjection(
    node: string,
    fields: NativeUiStatePatch,
  ): Promise<NativeUiStateReply> {
    return this.#patchProjection('patch', this.#patchInput(node, fields));
  }
  async patchBatchProjection(
    patches: readonly { node: string; fields: NativeUiStatePatch }[],
  ): Promise<NativeUiStateReply> {
    return this.#patchMany('patch_batch', patches, 256);
  }
  patchDocumentProjection(
    patches: readonly { node: string; fields: NativeUiStatePatch }[],
  ) {
    return this.#patchMany('patch_document', patches, 4096);
  }
  async #patchMany(
    op: 'patch_batch' | 'patch_document',
    patches: readonly { node: string; fields: NativeUiStatePatch }[],
    limit: number,
  ): Promise<NativeUiStateReply> {
    if (!Array.isArray(patches) || patches.length > limit)
      throw failure('NATIVE_UI_HOST_PATCH');
    const selected = patches.map((p) => {
      if (
        !p ||
        typeof p !== 'object' ||
        Array.isArray(p) ||
        Object.keys(p).some((k) => !['node', 'fields'].includes(k))
      )
        throw failure('NATIVE_UI_HOST_PATCH');
      return this.#patchInput(p.node, p.fields);
    });
    if (new Set(selected.map((p) => p.id)).size !== selected.length)
      throw failure('NATIVE_UI_HOST_PATCH');
    return this.#patchProjection(op, { patches: selected });
  }
  #patchInput(node: string, fields: NativeUiStatePatch) {
    if (
      !fields ||
      typeof fields !== 'object' ||
      Array.isArray(fields) ||
      Object.keys(fields).some(
        (key) => !['text', 'visible', 'enabled'].includes(key),
      )
    )
      throw failure('NATIVE_UI_HOST_PATCH');
    const selected = {
      id: id(node),
      text: fields.text,
      visible: fields.visible,
      enabled: fields.enabled,
    };
    if (
      (selected.text !== undefined &&
        (typeof selected.text !== 'string' ||
          Buffer.byteLength(selected.text) > 65536)) ||
      [selected.visible, selected.enabled].some(
        (v) => v !== undefined && typeof v !== 'boolean',
      )
    )
      throw failure('NATIVE_UI_HOST_PATCH');
    return selected;
  }
  #patchProjection(
    op: 'patch' | 'patch_batch' | 'patch_document',
    selected: Record<string, unknown>,
  ): Promise<NativeUiStateReply> {
    return this.#enqueue(
      op,
      selected,
      (reply) => {
        if (
          !Number.isSafeInteger(reply.visited) ||
          (reply.visited as number) < 0 ||
          (reply.visited as number) > 4096 ||
          !Array.isArray(reply.changed) ||
          reply.changed.length > 4096 ||
          !reply.changed.every((v) => typeof v === 'string') ||
          new Set(reply.changed).size !== reply.changed.length ||
          (reply.focus !== null && typeof reply.focus !== 'string')
        )
          throw failure('NATIVE_UI_HOST_RESPONSE');
        return {
          revision: reply.revision,
          changed: reply.changed as string[],
          visited: reply.visited as number,
          nodes: observed(reply, reply.changed as string[]).nodes,
          focus: reply.focus as string | null,
        };
      },
      true,
    );
  }
  async input(event: NativeUiInputEvent): Promise<NativeUiInputReply> {
    if (event.type === 'wheel') {
      if (
        !Array.isArray(event.point) ||
        event.point.length !== 2 ||
        !event.point.every((n) => Number.isFinite(n) && Math.abs(n) <= 1e9) ||
        !Number.isFinite(event.delta) ||
        Math.abs(event.delta) > 1e9 ||
        ![0, 1, 2].includes(event.unit)
      )
        throw failure('NATIVE_UI_HOST_INPUT');
      return this.#enqueue(
        'wheel',
        { point: [...event.point], delta: event.delta, unit: event.unit },
        (reply) => {
          if (
            typeof reply.consumed !== 'boolean' ||
            typeof reply.changed !== 'boolean' ||
            (reply.focus !== null && typeof reply.focus !== 'string') ||
            (!reply.changed && reply.nodes !== null)
          )
            throw failure('NATIVE_UI_HOST_RESPONSE');
          return {
            routed: { consumed: reply.consumed, activated: null },
            focus: reply.focus as string | null,
            ...(reply.changed ? { layout: observed(reply).nodes } : {}),
          };
        },
        true,
      );
    }
    let selected: NativeUiInputEvent;
    switch (event.type) {
      case 'pointer_down':
      case 'pointer_up':
        if (
          !Array.isArray(event.point) ||
          event.point.length !== 2 ||
          !event.point.every((n) => Number.isFinite(n) && Math.abs(n) <= 1e9)
        )
          throw failure('NATIVE_UI_HOST_INPUT');
        selected = {
          type: event.type,
          point: [event.point[0], event.point[1]],
        };
        break;
      case 'key_down':
      case 'key_up':
        if (!['tab', 'enter', 'space'].includes(event.key))
          throw failure('NATIVE_UI_HOST_INPUT');
        if (event.type === 'key_down' && typeof event.shift !== 'boolean')
          throw failure('NATIVE_UI_HOST_INPUT');
        selected =
          event.type === 'key_down'
            ? { type: event.type, key: event.key, shift: event.shift }
            : { type: event.type, key: event.key };
        break;
      case 'blur':
        selected = { type: 'blur' };
        break;
      default:
        throw failure('NATIVE_UI_HOST_INPUT');
    }
    return this.#enqueue(
      'input',
      { event: selected },
      (reply) => {
        const value = reply as unknown as NativeUiInputReply;
        if (
          typeof value.routed?.consumed !== 'boolean' ||
          (value.routed.activated !== null &&
            typeof value.routed.activated !== 'string') ||
          (value.focus !== null && typeof value.focus !== 'string')
        )
          throw failure('NATIVE_UI_HOST_RESPONSE');
        return {
          routed: value.routed,
          focus: value.focus,
          ...(reply.nodes !== undefined
            ? { layout: observed(reply).nodes }
            : {}),
        };
      },
      selected.type === 'key_down' && selected.key === 'tab',
    );
  }
  async dispose() {
    this.#closed = true;
    this.#detachAbort?.();
    this.#detachAbort = undefined;
    await this.#client.dispose();
    await this.#tail;
  }
}
