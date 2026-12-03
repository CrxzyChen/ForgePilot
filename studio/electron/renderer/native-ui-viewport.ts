/** Only presentation sizes are coalesced. This queue never carries input or
 * authoritative simulation work. At most one in-flight and one latest size. */
export class NativeUiViewport {
  readonly #observer: ResizeObserver;
  readonly #resize: (size: [number, number]) => Promise<void>;
  readonly #failed: (error: unknown) => void;
  #pending: [number, number] | undefined;
  #applied: [number, number] | undefined;
  #active = false;
  #closed = false;
  #observed = 0;
  #dispatched = 0;
  #coalesced = 0;
  constructor(
    root: HTMLElement,
    resize: (size: [number, number]) => Promise<void>,
    failed: (error: unknown) => void,
  ) {
    this.#resize = resize;
    this.#failed = failed;
    this.#observer = new ResizeObserver((entries) => {
      if (this.#closed) return;
      const entry = entries.find((item) => item.target === root);
      if (!entry) return;
      this.#observed++;
      if (this.#pending) this.#coalesced++;
      this.#pending = [entry.contentRect.width, entry.contentRect.height];
      void this.#drain();
    });
    this.#observer.observe(root);
  }
  get work() {
    return {
      observed: this.#observed,
      dispatched: this.#dispatched,
      coalesced: this.#coalesced,
      active: this.#active ? 1 : 0,
      pending: this.#pending ? 1 : 0,
      closed: this.#closed,
    };
  }
  async #drain() {
    if (this.#active || this.#closed) return;
    this.#active = true;
    try {
      while (this.#pending && !this.#closed) {
        const size = this.#pending;
        this.#pending = undefined;
        // A hidden/detached panel has no drawable viewport. Keep the last
        // committed layout until a nonzero observation arrives.
        if (size[0] <= 0 || size[1] <= 0) continue;
        if (this.#applied?.[0] === size[0] && this.#applied[1] === size[1])
          continue;
        this.#dispatched++;
        await this.#resize(size);
        if (!this.#closed) this.#applied = size;
      }
    } catch (error) {
      if (!this.#closed) {
        this.dispose();
        this.#failed(error);
      }
    } finally {
      this.#active = false;
    }
  }
  dispose() {
    this.#closed = true;
    this.#pending = undefined;
    this.#observer.disconnect();
  }
}
