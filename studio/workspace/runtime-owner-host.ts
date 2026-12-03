import { Worker } from 'node:worker_threads';
import { ProjectError } from '../contracts/project.ts';
import { applyRuntimePublication, createRuntimeRenderPayloadOwner, validateRuntimePublicationOrder } from './native-runtime-publication.ts';
import type { RuntimeSessionSummary } from './workspace-types.ts';
import type { NativeStudioRuntime } from './runtime-control-service.ts';
import { RUNTIME_OWNER_PROTOCOL as version, runtimeOwnerLimits as limits, runtimeOwnerError } from './runtime-owner-protocol.ts';

type Lane = 'command' | 'release' | 'retirement';
type Pending = { lane: Lane; resolve(value: unknown): void; reject(error: unknown): void; timer: ReturnType<typeof setTimeout> };
type Options = ConstructorParameters<typeof NativeStudioRuntime>;
type OwnerMessage =
  | { kind: 'ready' }
  | { kind: 'reply'; id: number; value?: unknown; error?: ReturnType<typeof runtimeOwnerError> }
  | { kind: 'publication'; serial: number; value: import('./native-runtime-controller-transport.ts').RuntimePublicationDelivery }
  | { kind: 'ui'; serial: number; value: Parameters<NonNullable<Options[3]>>[0] }
  | { kind: 'ui2'; id: number; value: Parameters<NonNullable<Options[5]>>[0] }
  | { kind: 'ui2-cancel'; id: number }
  | { kind: 'ledger'; report: Parameters<NonNullable<Options[6]>['retired']>[0] }
  | { kind: 'terminal'; error: ReturnType<typeof runtimeOwnerError>; delivery: unknown };
/** Main owns commands and an immutable projection, never the continuous Tick loop. */
export class NativeRuntimeOwnerHost {
  readonly #worker: Worker;
  readonly #pending = new Map<number, Pending>();
  readonly #ui = new Map<number, AbortController>();
  readonly #own = createRuntimeRenderPayloadOwner('message-port-transfer/1');
  readonly #ready: Promise<void>;
  readonly #exit: Promise<number>;
  readonly #publish: Options[2];
  readonly #publishUi: NonNullable<Options[3]>;
  readonly #publishUi2: NonNullable<Options[5]>;
  readonly #collection: Options[6];
  #summary: RuntimeSessionSummary = { status: 'stopped', backend: 'game-runtime', tick: 0, seed: 0, durationMs: null, stateHash: null, diagnostics: [] };
  #next = 0;
  #serial = 0;
  #failed: ProjectError | undefined;
  #closed = false;
  #exited = false;
  #disposing: Promise<void> | undefined;
  #collectionError: string | undefined;
  get commitCollectionError() { return this.#collectionError; }
  get failed() { return !!this.#failed; }
  constructor(...args: Options) {
    const [root, executable, publish, publishUi = () => {}, compilerBackend, publishUi2 = () => {}, collection, initialGeneration = 0,execution] = args;
    if (collection !== undefined && (!collection || collection.version !== 'studio-commit-collection/1' || typeof collection.retired !== 'function'))
      throw new ProjectError('NATIVE_COMMIT_COLLECTION_SELECTION', 'Unsupported trusted commit collection.');
    if (!Number.isSafeInteger(initialGeneration) || initialGeneration < 0 || initialGeneration >= Number.MAX_SAFE_INTEGER - 2)
      throw new ProjectError('RUNTIME_OWNER_GENERATION', 'Invalid trusted runtime generation.');
    this.#publish = publish; this.#publishUi = publishUi; this.#publishUi2 = publishUi2; this.#collection = collection;
    this.#worker = new Worker(import.meta.url.endsWith('.ts')
      ? new URL('./runtime-owner-worker.ts', import.meta.url)
      : new URL('../runtime-owner-worker/worker.js', import.meta.url), {
      workerData: { version, root, executable, compilerBackend, collectCommitLedger: !!collection, initialGeneration,execution },
    });
    this.#exit = new Promise(resolve => this.#worker.once('exit', code => {
      this.#exited = true;
      if (!this.#closed) this.#fail(new ProjectError('RUNTIME_OWNER_EXITED', `Runtime owner exited (${code}).`));
      resolve(code);
    }));
    this.#ready = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new ProjectError('RUNTIME_OWNER_OPEN_TIMEOUT', 'Runtime owner did not start.')), limits.commandMs);
      const ready = (message: { version?: string; kind?: string }) => {
        if (message.version === version && message.kind === 'ready') {
          clearTimeout(timer); this.#worker.off('message', ready); resolve();
        }
      };
      this.#worker.on('message', ready);
      this.#worker.once('error', error => { clearTimeout(timer); reject(error); });
      this.#worker.once('exit', () => { clearTimeout(timer); reject(Error('RUNTIME_OWNER_EXITED')); });
    });
    void this.#ready.catch(error => this.#fail(error));
    this.#worker.on('error', error => this.#fail(error));
    this.#worker.on('message', message => { void this.#message(message).catch(error => {
      this.#fail(error);
      this.#worker.postMessage({ version, kind: 'consumer-failed', error: runtimeOwnerError(error) });
    }); });
  }
  summary() { return this.#summary; }
  readSummary() { return this.execute('runtime.read_state', {}) as Promise<RuntimeSessionSummary>; }
  ownsInputSession(sessionId: unknown, generation: unknown) {
    return this.#summary.sessionId === sessionId && this.#summary.generation === generation;
  }
  sync(): never { throw new ProjectError('WORKSPACE_ASYNC_REQUIRED', 'Runtime owner admission requires executeAsync.'); }
  queueInput(): never { return this.sync(); }
  queueInputAsync(args: Record<string, unknown>, expected?: { sessionId: string; generation: number }) {
    // Reserve transport capacity only. The owner still validates declarations,
    // session/generation and release intent before assigning the actual Tick.
    const release = args.tick === undefined && args.value === 0 &&
      ['keyboard', 'pointer', 'gamepad'].includes(String(args.source));
    return this.#send('input', [args, expected], release ? 'release' : 'command') as Promise<ReturnType<NativeStudioRuntime['queueInput']>>;
  }
  execute(command: string, args: Record<string, unknown>) {
    if (command === 'runtime.input') return this.queueInputAsync(args);
    if (this.#failed && command === 'runtime.read_state' && Object.keys(args).length === 0)
      return Promise.resolve(this.#summary);
    return this.#send('execute', [command, args]);
  }
  ui2Resource(token: string, id: string) {
    return this.#send('ui2Resource', [token, id]) as ReturnType<NativeStudioRuntime['ui2Resource']>;
  }
  ui2VerifyFont(token: string, id: string) {
    return this.#send('ui2VerifyFont', [token, id]) as ReturnType<NativeStudioRuntime['ui2VerifyFont']>;
  }
  async stop() { await this.execute('runtime.stop', {}); }
  async #send(op: string, args: unknown[], lane: Lane = 'command'): Promise<unknown> {
    const disposal = lane === 'retirement';
    await this.#ready;
    if (this.#closed || (this.#disposing && !disposal)) throw new ProjectError('RUNTIME_OWNER_CLOSED', 'Runtime owner is closed.');
    if (this.#failed && !disposal) throw this.#failed;
    let count = 0;
    for (const row of this.#pending.values()) if (row.lane === lane) count++;
    if (count >= (lane === 'release' ? limits.releases : disposal ? 1 : limits.commands)) {
      const error = new ProjectError(lane === 'release' ? 'RUNTIME_OWNER_RELEASE_LIMIT' : 'RUNTIME_OWNER_COMMAND_LIMIT',
        lane === 'release' ? 'Release delivery is unconfirmed; runtime owner must retire.' : 'Runtime owner command queue is full.');
      if (lane === 'release') {
        this.#fail(error);
        this.#worker.postMessage({ version, kind: 'consumer-failed', error: runtimeOwnerError(error) });
      }
      throw error;
    }
    const id = ++this.#next;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        const error = new ProjectError('RUNTIME_OWNER_COMMAND_TIMEOUT', 'Runtime owner command outcome is unconfirmed.');
        reject(error); this.#fail(error);
        this.#worker.postMessage({ version, kind: 'consumer-failed', error: runtimeOwnerError(error) });
      }, limits.commandMs);
      this.#pending.set(id, { lane, resolve, reject, timer });
      try { this.#worker.postMessage({ version, kind: 'request', id, op, args }); }
      catch (error) { clearTimeout(timer); this.#pending.delete(id); reject(error); }
    });
  }
  #fail(error: unknown) {
    if (this.#failed || this.#closed) return;
    const e = runtimeOwnerError(error);
    this.#failed = new ProjectError(e.code, e.message, e.details);
    for (const row of this.#pending.values()) { clearTimeout(row.timer); row.reject(this.#failed); }
    this.#pending.clear();
    for (const controller of this.#ui.values()) controller.abort();
    this.#ui.clear();
    this.#summary = { ...this.#summary, status: 'failed', renderSnapshot: undefined, nativeAudioSnapshot: undefined,
      diagnostics: [{ code: e.code, message: e.message, severity: 'error', tick: this.#summary.tick,
        phase: 'game-runtime', systemId: null, objectId: null, moduleId: null, file: '', line: 0, column: 0 }] };
    try { this.#publish(this.#summary); } catch { /* Failed state remains queryable. */ }
  }
  async #message(input: unknown) {
    if (this.#closed) return;
    if (!input || typeof input !== 'object' || (input as { version?: unknown }).version !== version)
      throw Error('RUNTIME_OWNER_PROTOCOL');
    const message = input as OwnerMessage;
    switch (message.kind) {
      case 'ready': return;
      case 'reply': {
        const row = this.#pending.get(message.id);
        if (!row) { if (this.#failed) return; throw Error('RUNTIME_OWNER_REPLY_ORDER'); }
        this.#pending.delete(message.id); clearTimeout(row.timer);
        if (message.error) row.reject(new ProjectError(message.error.code, message.error.message, message.error.details));
        else row.resolve(message.value);
        return;
      }
      case 'publication':
      case 'ui': {
        if (message.serial !== this.#serial + 1) throw Error('RUNTIME_OWNER_PUBLICATION_ORDER');
        if (this.#failed) return;
        if (message.kind === 'publication') {
          validateRuntimePublicationOrder(this.#summary, message.value.runtime);
          let next = applyRuntimePublication(this.#summary, message.value, 'message-port-transfer/1');
          if (next.renderSnapshot) next = { ...next, renderSnapshot: { ...next.renderSnapshot, payload: this.#own(next.renderSnapshot.payload) } };
          this.#summary = next; this.#publish(next);
        } else this.#publishUi(message.value);
        this.#serial = message.serial;
        this.#worker.postMessage({ version, kind: 'ack', serial: message.serial }); return;
      }
      case 'ui2': {
        if (!Number.isSafeInteger(message.id) || message.id <= 0 || this.#ui.has(message.id) || this.#ui.size >= limits.commands)
          throw Error('RUNTIME_OWNER_UI_ORDER');
        const controller = new AbortController(); this.#ui.set(message.id, controller);
        try { await this.#publishUi2(message.value, controller.signal);
          this.#worker.postMessage({ version, kind: 'ui2-reply', id: message.id });
        } catch (error) { this.#worker.postMessage({ version, kind: 'ui2-reply', id: message.id, error: runtimeOwnerError(error) }); }
        finally { this.#ui.delete(message.id); }
        return;
      }
      case 'ui2-cancel': this.#ui.get(message.id)?.abort(); return;
      case 'ledger':
        try { this.#collection?.retired(message.report); } catch (error) { this.#collectionError = String(error); }
        return;
      case 'terminal': this.#fail(new ProjectError(message.error.code, message.error.message, message.delivery)); return;
      default: throw Error('RUNTIME_OWNER_PROTOCOL');
    }
  }
  dispose(): Promise<void> {
    if (this.#exited) { this.#closed = true; return Promise.resolve(); }
    return this.#disposing ??= (async () => {
      try { await this.#send('dispose', [], 'retirement'); }
      finally { this.#closed = true; for (const controller of this.#ui.values()) controller.abort(); }
      await this.#exit;
    })();
  }
}
