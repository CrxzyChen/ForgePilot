import { randomUUID } from 'node:crypto';
import { NativeUiHost } from './native-ui-host.ts';
import { ProjectError } from '../contracts/project.ts';
import type { NativeUiInputEvent, NativeUiStatePatch } from '../contracts/native-ui-protocol.ts';

/** One UI session owned by one game runtime. Presentation callers retain the
 * returned semantic token; they cannot redirect old calls to a replacement. */
export class NativeUiSessionOwner {
  readonly #root: string;
  readonly #executable: string;
  #epoch = 0;
  #abort: AbortController | undefined;
  #opening: ReturnType<typeof NativeUiHost.openSource> | undefined;
  #live:
    | {
        token: string;
        sequence: number;
        host: NativeUiHost;
        source: Awaited<ReturnType<typeof NativeUiHost.openSource>>['source'];
      }
    | undefined;
  #closing: Promise<void> = Promise.resolve();
  constructor(root: string, executable: string) {
    this.#root = root;
    this.#executable = executable;
  }
  get summary() {
    return this.#live
      ? { token: this.#live.token, source: { ...this.#live.source } }
      : undefined;
  }
  owns(token: string) {
    return this.#live?.token === token;
  }
  async open(
    source: string,
    viewport: [number, number],
    expectedSha256?: string,
  ) {
    const closing = this.close();
    const epoch = this.#epoch;
    const size: [number, number] = [...viewport];
    await closing;
    if (epoch !== this.#epoch) throw this.#stale();
    const abort = new AbortController();
    this.#abort = abort;
    const opening = NativeUiHost.openSource(
      {
        projectRoot: this.#root,
        executable: this.#executable,
        signal: abort.signal,
      },
      source,
      size,
      expectedSha256,
    );
    this.#opening = opening;
    try {
      const loaded = await opening;
      if (epoch !== this.#epoch) {
        await loaded.host.dispose();
        throw this.#stale();
      }
      this.#live = { token: `ui-view:${randomUUID()}`, sequence: 0, ...loaded };
      return this.summary!;
    } finally {
      if (this.#opening === opening) {
        this.#opening = undefined;
        this.#abort = undefined;
      }
    }
  }
  #stale() {
    return new ProjectError(
      'NATIVE_UI_SESSION_STALE',
      'UI session was closed or replaced.',
    );
  }
  async #use<T extends object>(
    token: string,
    action: (host: NativeUiHost) => Promise<T>,
  ) {
    const live = this.#live;
    if (!live || live.token !== token) throw this.#stale();
    if (live.sequence >= Number.MAX_SAFE_INTEGER)
      throw new ProjectError(
        'NATIVE_UI_SEQUENCE_EXHAUSTED',
        'UI sequence exhausted.',
      );
    const sequence = ++live.sequence;
    const result = await action(live.host);
    if (this.#live !== live) throw this.#stale();
    return { ...result, sequence };
  }
  patch(token: string, node: string, fields: NativeUiStatePatch) {
    return this.#use(token, (host) => host.patchProjection(node, fields));
  }
  patchDocument(
    token: string,
    patches: readonly { node: string; fields: NativeUiStatePatch }[],
  ) {
    return this.#use(token, (host) => host.patchDocumentProjection(patches));
  }
  snapshot(token: string) {
    return this.#use(token, (host) => host.snapshot());
  }
  input(token: string, event: NativeUiInputEvent) {
    return this.#use(token, (host) => host.input(event));
  }
  resize(token: string, size: [number, number]) {
    return this.#use(token, (host) => host.resizeSnapshot(size));
  }
  scroll(token: string, node: string, offset: number) {
    return this.#use(token, (host) => host.scrollSnapshot(node, offset));
  }
  async closeToken(token: string) {
    if (!this.#live || this.#live.token !== token) throw this.#stale();
    await this.close();
  }
  close(): Promise<void> {
    this.#epoch++;
    this.#abort?.abort();
    const live = this.#live,
      opening = this.#opening;
    this.#live = undefined;
    this.#opening = undefined;
    this.#abort = undefined;
    this.#closing = Promise.all([
      this.#closing,
      live?.host.dispose(),
      opening?.then(
        (loaded) => loaded.host.dispose(),
        () => {},
      ),
    ]).then(() => {});
    return this.#closing;
  }
}
