/** One complete committed publication; never coalesce reliable events or retry delivery. */
export class CommittedPublicationOwner<T> {
  #pending: { value: T; cancel: () => void } | undefined;
  readonly #publish: (value: T) => void;
  readonly #failed: (error: unknown) => void;
  readonly #schedule: (flush: () => void) => () => void;
  #queued = 0;
  #delivered = 0;
  #fallbacks = 0;
  #publishing = false;
  constructor(publish: (value: T) => void, failed: (error: unknown) => void,
    schedule: (flush: () => void) => () => void = flush => {
      const timer = setTimeout(flush, 16); timer.unref(); return () => clearTimeout(timer);
    }) {
    this.#publish = publish; this.#failed = failed; this.#schedule = schedule;
  }
  get work() { return { pending: this.#pending ? 1 : 0, queued: this.#queued, delivered: this.#delivered, fallbacks: this.#fallbacks, capacity: 1 }; }
  publish(value: T, defer = false): void {
    if (this.#publishing) throw Error('COMMITTED_PUBLICATION_REENTRANT');
    this.flush();
    if (!defer) { this.#deliver(value); return; }
    const pending = { value, cancel: () => {} };
    this.#pending = pending; this.#queued++;
    try {
      pending.cancel = this.#schedule(() => {
        if (this.#pending !== pending) return;
        this.#fallbacks++;
        try { this.flush(); } catch (error) { this.#failed(error); }
      });
    } catch (error) { this.#pending = undefined; throw error; }
  }
  flush(): void {
    const pending = this.#pending;
    if (!pending) return;
    this.#pending = undefined; pending.cancel();
    this.#deliver(pending.value);
  }
  #deliver(value: T): void {
    this.#publishing = true;
    try { this.#publish(value); this.#delivered++; }
    finally { this.#publishing = false; }
  }
}
