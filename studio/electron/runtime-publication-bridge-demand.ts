/** One preload owns aggregate legacy-listener demand. Only one registration is
 * in flight; rapid subscribe/dispose changes collapse to the latest count. */
export class RuntimePublicationBridgeDemand {
  readonly #set: (active: boolean) => Promise<void>;
  #count = 0;
  #applied = false;
  #pending: Promise<void> | undefined;
  constructor(set: (active: boolean) => Promise<void>) { this.#set = set; }
  acquire(): () => void {
    this.#count++;
    void this.ready().catch(() => {});
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      this.#count--;
      void this.ready().catch(() => {});
    };
  }
  ready(): Promise<void> {
    if (this.#pending) return this.#pending;
    if (this.#applied === (this.#count > 0)) return Promise.resolve();
    const run = async () => {
      while (this.#applied !== (this.#count > 0)) {
        const active = this.#count > 0;
        await this.#set(active);
        this.#applied = active;
      }
    };
    this.#pending = run().then(() => {
      this.#pending = undefined;
      // A listener can change demand in the microtask between the last loop
      // check and settlement. Its ready() must include that registration too.
      return this.ready();
    }, error => {
      this.#pending = undefined;
      throw error;
    });
    return this.#pending;
  }
}
