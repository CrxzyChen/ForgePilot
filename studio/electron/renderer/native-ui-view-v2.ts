import type { StudioDesktopApi } from '../contracts.ts';
import type { NativeUiViewSummaryV2 } from '../../contracts/native-ui-view-v2.ts';
import type { NativeUiHostReplyV2 } from '../../contracts/native-ui-session-v2.ts';
import type {
  NativeUiInputEvent,
  NativeUiInputReply,
} from '../../contracts/native-ui-protocol.ts';
import { NativeUiPublicationReceiverV2 } from '../../presentation/native-ui-publication-v2.ts';
import { NativeUiPresentationResourcesV2 } from './native-ui-resources-v2.ts';
import { NativeUiSurfaceV2 } from './native-ui-surface-v2.ts';
import { NativeUiInputBinding } from './native-ui-input.ts';
import { NativeUiViewport } from './native-ui-viewport.ts';
import './native-ui-surface-v2.css';

type Hooks = {
  /** Opaque, linear-light authoring canvas; ordinary game overlays keep their contract. */
  linearPreview?: boolean;
  deliver(event: NativeUiInputEvent, reply: NativeUiInputReply): void;
  resetGameInput(): void;
  failed(error: unknown): void;
  gameKey?: (code: string, pressed: boolean) => void;
};
/** Ordinary Studio UI2 presentation. Owns one token through cold resource load,
 * ordered publication, native input, DPI changes and terminal teardown. */
export class NativeUiViewV2 {
  readonly #root: HTMLElement;
  readonly #project: string;
  readonly #summary: NativeUiViewSummaryV2;
  readonly #api: StudioDesktopApi['workspace'];
  readonly #hooks: Hooks;
  readonly #receiver: NativeUiPublicationReceiverV2;
  readonly #resources: NativeUiPresentationResourcesV2;
  #surface: NativeUiSurfaceV2 | undefined;
  #input: NativeUiInputBinding | undefined;
  #viewport: NativeUiViewport | undefined;
  #unsubscribe: (() => void) | undefined;
  #dpiWatch: MediaQueryList | undefined;
  #closed = false;
  #started = false;
  #starting: Promise<void> | undefined;
  #closing: Promise<void> | undefined;
  readonly #cleanupErrors: unknown[] = [];
  constructor(
    root: HTMLElement,
    project: string,
    summary: NativeUiViewSummaryV2,
    hooks: Hooks,
    api = window.aiGameStudio.workspace,
  ) {
    this.#root = root;
    this.#project = project;
    this.#summary = summary;
    this.#api = api;
    this.#hooks = hooks;
    this.#receiver = new NativeUiPublicationReceiverV2({
      token: summary.token,
      documentSha256: summary.source.sha256,
      nodes: summary.nodes,
      observeWork: summary.observeWork,
      presentation: summary.presentation,
    });
    this.#resources = new NativeUiPresentationResourcesV2(
      summary,
      async (id) => {
        const reply = await api.nativeUiResource(project, summary.token, id);
        if (!reply.ok)
          throw Object.assign(Error(reply.error.message), {
            code: reply.error.code,
          });
        return reply.value;
      },
      // contextBridge/IPC gives this view exclusive encoded-byte copies.
      'transferred',
      async (id) => {
        const reply = await api.nativeUiFontVerification(
          project,
          summary.token,
          id,
        );
        if (!reply.ok)
          throw Object.assign(Error(reply.error.message), {
            code: reply.error.code,
          });
        return reply.value;
      },
    );
  }
  get work() {
    return {
      closed: this.#closed,
      sequence: this.#receiver.sequence,
      surface: this.#surface?.work,
      resources: this.#resources.work,
      input: this.#input?.work,
      viewport: this.#viewport?.work,
    };
  }
  get capacity() {
    return { resources: this.#resources.capacity, glyphs: this.#surface?.capacity,
      paint: this.#surface?.paintCapacity, coldLoad: this.#resources.coldLoadCapacity };
  }
  /** Immutable, source-bound native palette; authoring does not recreate defaults. */
  get theme() {
    return this.#receiver.paint?.theme;
  }
  /** Explicit authoring observation, never polled by the game frame loop. */
  sourceBounds() {
    return new Map(this.#receiver.snapshot().map(node => [node.id, { ...node.bounds }]));
  }
  async #call(name: string, args: Record<string, unknown> = {}) {
    if (this.#closed) throw Error('NATIVE_UI_VIEW_CLOSED');
    const reply = await this.#api.nativeUi(
      this.#project,
      'runtime.ui.' + name,
      { ...args, token: this.#summary.token },
    );
    if (!reply.ok)
      throw Object.assign(Error(reply.error.message), {
        code: reply.error.code,
      });
    if (this.#closed) throw Error('NATIVE_UI_VIEW_CLOSED');
    return reply.value as NativeUiHostReplyV2;
  }
  #failed = (error: unknown) => {
    if (this.#closed) return;
    void this.dispose().catch((closeError) => this.#hooks.failed(closeError));
    this.#hooks.failed(error);
  };
  async start() {
    if (this.#closed || this.#started) throw Error('NATIVE_UI_VIEW_STATE');
    this.#started = true;
    this.#starting = this.#initialize();
    try {
      await this.#starting;
    } catch (error) {
      await this.dispose();
      throw error;
    }
  }
  async #initialize() {
    await this.#resources.load();
    if (this.#closed) throw Error('NATIVE_UI_VIEW_CLOSED');
    this.#surface = new NativeUiSurfaceV2(this.#root, this.#resources,
      this.#hooks.linearPreview ? this.#failed : undefined);
    const unsubscribe = await this.#api.subscribeNativeUi(
      this.#project,
      this.#summary.token,
      (value) => {
        if (this.#closed) throw Error('NATIVE_UI_VIEW_CLOSED');
        try {
          const publication = this.#receiver.apply(value);
          this.#surface!.apply(publication, this.#receiver);
        } catch (error) {
          this.#failed(error);
          throw error;
        } // Failed paint must never acknowledge delivery.
      },
    );
    if (this.#closed) {
      try {
        unsubscribe();
      } catch (error) {
        this.#cleanupErrors.push(error);
        throw error;
      }
      throw Error('NATIVE_UI_VIEW_CLOSED');
    }
    this.#unsubscribe = unsubscribe;
    await this.#call('snapshot');
    this.#input = new NativeUiInputBinding(this.#root, {
      route: async (event) => {
        const result = await this.#call('input', { event });
        const routed =
          event.type === 'wheel'
            ? { consumed: result.consumed!, activated: null }
            : result.routed;
        if (!routed || typeof routed.consumed !== 'boolean')
          throw Error('NATIVE_UI_INPUT_INVALID');
        return {
          routed,
          focus: this.#receiver.focus,
          sequence: this.#receiver.sequence ?? undefined,
        };
      },
      deliver: (event, reply) => this.#hooks.deliver(event, reply),
      resetGameInput: () => this.#hooks.resetGameInput(),
      gameKey: this.#hooks.gameKey,
      failed: this.#failed,
    });
    this.#watchDpi();
  }
  #watchDpi() {
    this.#dpiWatch?.removeEventListener('change', this.#dpiChanged);
    this.#dpiWatch = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    this.#dpiWatch.addEventListener('change', this.#dpiChanged);
  }
  #dpiChanged = () => {
    if (this.#closed) return;
    this.#watchDpi();
    // Snapshot is explicit and ordered; unchanged logical size does not trigger
    // native resize/layout. The surface rebuilds only its DPI-dependent paint.
    void this.#call('snapshot').catch(this.#failed);
  };
  observeViewport() {
    if (this.#closed || !this.#input || this.#viewport)
      throw Error('NATIVE_UI_VIEW_STATE');
    this.#viewport = new NativeUiViewport(
      this.#root,
      (size) => this.resize(size),
      this.#failed,
    );
  }
  async resize(viewport: [number, number]) {
    await this.#call('resize', { viewport });
  }
  async scroll(node: string, offset: number) {
    await this.#call('scroll', { node, offset });
  }
  dispose(): Promise<void> {
    if (this.#closing) return this.#closing;
    this.#closed = true;
    const errors = this.#cleanupErrors;
    const cleanup = (release: () => void) => {
      try {
        release();
      } catch (error) {
        errors.push(error);
      }
    };
    // Publish the one closing promise before any callback can reenter dispose.
    // Each owner retires independently; a local failure cannot skip native close.
    this.#closing = Promise.resolve().then(async () => {
      try {
        const result = await this.#api.nativeUi(
          this.#project,
          'runtime.ui.close',
          { token: this.#summary.token },
        );
        if (
          !result.ok &&
          !['NATIVE_UI_SESSION_STALE', 'WORKSPACE_CHANGED'].includes(
            result.error.code,
          )
        )
          throw Object.assign(Error(result.error.message), {
            code: result.error.code,
          });
      } catch (error) {
        errors.push(error);
      }
      // Closing the native session does not cancel renderer resource reads,
      // bitmap decoding or a subscription being established. The initialization
      // task performs its late-owner cleanup before disposal can acknowledge it.
      // Await only initialization, not start()'s catch/dispose path, to avoid a
      // cleanup cycle when initialization itself fails.
      await this.#starting?.catch(() => {});
      if (errors.length === 1) throw errors[0];
      if (errors.length > 1)
        throw new AggregateError(errors, 'NATIVE_UI_VIEW_CLEANUP_FAILED');
    });
    const unsubscribe = this.#unsubscribe;
    this.#unsubscribe = undefined;
    cleanup(() => unsubscribe?.());
    cleanup(() => this.#viewport?.dispose());
    const dpiWatch = this.#dpiWatch;
    this.#dpiWatch = undefined;
    cleanup(() => dpiWatch?.removeEventListener('change', this.#dpiChanged));
    cleanup(() => this.#input?.dispose());
    cleanup(() => this.#surface?.dispose());
    cleanup(() => this.#resources.dispose());
    cleanup(() => this.#receiver.close());
    return this.#closing;
  }
}
