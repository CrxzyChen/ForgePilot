import type { Worker } from 'node:worker_threads';

export const NATIVE_WORKER_IDLE_TIMEOUT_MS = 30_000;
type Idle = {
  key: string;
  worker: Worker;
  failed: () => void;
  timer?: ReturnType<typeof setTimeout>;
};

/** One idle compiler worker. Callers may release only a fully disposed session;
 * native child ownership remains with the caller, never with this cache. */
export class NativeWorkerPool {
  #idle: Idle | undefined;
  #closed = false;
  readonly #retiring = new Set<Promise<unknown>>();

  readonly idleTimeoutMs: number;
  constructor(idleTimeoutMs = NATIVE_WORKER_IDLE_TIMEOUT_MS) {
    if (!Number.isSafeInteger(idleTimeoutMs) || idleTimeoutMs < 1)
      throw new RangeError('Invalid native worker idle timeout');
    this.idleTimeoutMs = idleTimeoutMs;
  }

  get residency() {
    return { idle: this.#idle ? 1 : 0, retiring: this.#retiring.size };
  }

  #detach(): Idle | undefined {
    const entry = this.#idle;
    this.#idle = undefined;
    if (entry) {
      clearTimeout(entry.timer);
      entry.worker.off('error', entry.failed);
      entry.worker.off('exit', entry.failed);
    }
    return entry;
  }

  #retire(worker: Worker): Promise<void> {
    // Termination still needs an error listener until the exit event is drained.
    const ignored = () => {};
    worker.on('error', ignored);
    const retirement = worker
      .terminate()
      .then(() => undefined)
      .finally(() => {
        worker.off('error', ignored);
        this.#retiring.delete(retirement);
      });
    this.#retiring.add(retirement);
    return retirement;
  }

  async take(key: string): Promise<Worker | undefined> {
    const entry = this.#detach();
    if (!entry) return undefined;
    if (entry.key !== key || entry.worker.threadId === -1) {
      await this.#retire(entry.worker);
      return undefined;
    }
    entry.worker.ref();
    return entry.worker;
  }

  async release(key: string, worker: Worker): Promise<void> {
    if (this.#closed) {
      await this.#retire(worker);
      return;
    }
    const previous = this.#detach();
    const entry: Idle = {
      key,
      worker,
      failed: () => {
        if (this.#idle !== entry) return;
        this.#detach();
        void this.#retire(worker).catch(() => {});
      },
    };
    if (worker.threadId !== -1) {
      this.#idle = entry;
      entry.timer = setTimeout(() => {
        if (this.#idle !== entry) return;
        this.#detach();
        void this.#retire(worker).catch(() => {});
      }, this.idleTimeoutMs);
      entry.timer.unref();
      worker.once('error', entry.failed);
      worker.once('exit', entry.failed);
      // An idle cache must not keep a CLI invocation alive.
      worker.unref();
    }
    if (previous) await this.#retire(previous.worker);
  }

  async shutdown(): Promise<void> {
    this.#closed = true;
    const entry = this.#detach();
    if (entry) await this.#retire(entry.worker);
    await Promise.all(this.#retiring);
  }
}
