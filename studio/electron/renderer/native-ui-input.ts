import type { NativeUiInputEvent, NativeUiInputReply } from '../../contracts/native-ui-protocol.ts';
export type {
  NativeUiInputEvent,
  NativeUiInputReply,
} from '../../contracts/native-ui-protocol.ts';
type Hooks = {
  route: (event: NativeUiInputEvent) => Promise<NativeUiInputReply>;
  deliver: (event: NativeUiInputEvent, reply: NativeUiInputReply) => void;
  resetGameInput: () => void;
  /** Must cancel the owning connection; uncertain input is never retried. */
  failed: (error: unknown) => void;
  /** Game overlays serialize all other keys behind pending native UI input. */
  gameKey?: (code: string, pressed: boolean) => void;
};
type QueuedInput =
  | NativeUiInputEvent
  | { type: 'game_key'; code: string; pressed: boolean };

/** Own recognized UI keys and the primary pointer; forward unconsumed results
 * through deliver, never through a second simultaneous DOM game listener. */
export class NativeUiInputBinding {
  readonly #root: HTMLElement;
  readonly #hooks: Hooks;
  readonly #abort = new AbortController();
  readonly #oldTabIndex: string | null;
  #queue: QueuedInput[] = [];
  #active: 'none' | 'pending' | 'delivering' = 'none';
  #closed = false;
  #work = { accepted: 0, completed: 0, consumed: 0, canceled: 0, rejected: 0 };
  constructor(root: HTMLElement, hooks: Hooks) {
    this.#root = root;
    this.#hooks = hooks;
    this.#oldTabIndex = root.getAttribute('tabindex');
    root.tabIndex = 0;
    const options = { signal: this.#abort.signal };
    for (const type of ['pointerdown', 'pointerup'] as const)
      root.addEventListener(
        type,
        (event) => {
          if (!event.isPrimary || event.button !== 0) return;
          event.preventDefault();
          event.stopPropagation();
          if (type === 'pointerdown') {
            root.focus({ preventScroll: true });
            root.setPointerCapture(event.pointerId);
          }
          const rect = root.getBoundingClientRect();
          // CSS pixels are logical pixels. The host must not apply arbitrary CSS
          // transforms to this surface; display scaling is handled by Chromium.
          this.#accept({
            type: type === 'pointerdown' ? 'pointer_down' : 'pointer_up',
            point: [event.clientX - rect.left, event.clientY - rect.top],
          });
        },
        options,
      );
    for (const type of ['keydown', 'keyup'] as const)
      root.addEventListener(
        type,
        (event) => {
          const key =
            event.key === 'Tab'
              ? 'tab'
              : event.key === 'Enter'
                ? 'enter'
                : event.key === ' '
                  ? 'space'
                  : null;
          if (!key) {
            if (!this.#hooks.gameKey) return;
            event.preventDefault();
            event.stopPropagation();
            this.#accept({
              type: 'game_key',
              code: event.code,
              pressed: type === 'keydown',
            });
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          this.#accept(
            type === 'keydown'
              ? { type: 'key_down', key, shift: event.shiftKey }
              : { type: 'key_up', key },
          );
        },
        options,
      );
    root.addEventListener(
      'wheel',
      (event) => {
        if (event.ctrlKey || event.deltaX !== 0 || event.deltaY === 0) return;
        event.preventDefault();
        event.stopPropagation();
        const rect = root.getBoundingClientRect();
        this.#accept({
          type: 'wheel',
          point: [event.clientX - rect.left, event.clientY - rect.top],
          delta: event.deltaY,
          unit: event.deltaMode as 0 | 1 | 2,
        });
      },
      { ...options, passive: false },
    );
    const blur = () => this.#accept({ type: 'blur' });
    root.addEventListener('blur', blur, options);
    root.addEventListener('pointercancel', blur, options);
    root.ownerDocument.defaultView?.addEventListener('blur', blur, options);
    root.ownerDocument.addEventListener(
      'visibilitychange',
      () => {
        if (root.ownerDocument.hidden) blur();
      },
      options,
    );
  }
  get work() {
    return {
      ...this.#work,
      pending: this.#queue.length + (this.#active === 'pending' ? 1 : 0),
    };
  }
  #accept(event: QueuedInput) {
    if (this.#closed) return;
    if (this.#queue.length + (this.#active === 'pending' ? 1 : 0) >= 64) {
      this.#work.rejected++;
      this.dispose();
      this.#hooks.failed(Error('NATIVE_UI_INPUT_OVERLOAD'));
      return;
    }
    this.#queue.push(event);
    this.#work.accepted++;
    void this.#drain();
  }
  async #drain() {
    if (this.#closed || this.#active !== 'none') return;
    const event = this.#queue.shift();
    if (!event) return;
    this.#active = 'pending';
    try {
      if (event.type === 'game_key') {
        this.#active = 'delivering';
        this.#work.completed++;
        this.#hooks.gameKey?.(event.code, event.pressed);
        return;
      }
      const reply = await this.#hooks.route(event);
      if (this.#closed) return;
      if (
        !reply ||
        typeof reply.routed?.consumed !== 'boolean' ||
        (reply.routed.activated !== null &&
          typeof reply.routed.activated !== 'string') ||
        (reply.focus !== null && typeof reply.focus !== 'string')
      )
        throw Error('NATIVE_UI_INPUT_REPLY');
      this.#active = 'delivering';
      this.#work.completed++;
      if (reply.routed.consumed) this.#work.consumed++;
      if (event.type === 'blur') this.#hooks.resetGameInput();
      this.#hooks.deliver(event, reply);
    } catch (error) {
      if (!this.#closed) {
        this.dispose();
        this.#hooks.failed(error);
      }
    } finally {
      this.#active = 'none';
      if (!this.#closed) void this.#drain();
    }
  }
  dispose() {
    if (this.#closed) return;
    this.#closed = true;
    this.#abort.abort();
    this.#work.canceled +=
      this.#queue.length + (this.#active === 'pending' ? 1 : 0);
    this.#queue = [];
    this.#active = 'none';
    if (this.#oldTabIndex === null) this.#root.removeAttribute('tabindex');
    else this.#root.setAttribute('tabindex', this.#oldTabIndex);
    this.#hooks.resetGameInput();
  }
}
