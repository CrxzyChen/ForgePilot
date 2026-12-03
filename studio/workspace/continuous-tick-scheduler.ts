type ClockPort = {
  now(): number;
  schedule(delayMs: number, callback: () => void): () => void;
};
const periodMs = 1000 / 60;
const clock: ClockPort = {
  now: () => performance.now(),
  schedule(delayMs, callback) {
    const timer = setTimeout(callback, delayMs);
    timer.unref();
    return () => clearTimeout(timer);
  },
};
/** Host pacing only. A completion can never admit a parallel or skipped Tick. */
export class ContinuousTickScheduler {
  #epoch = 0;
  #active = false;
  #running = false;
  #cancel: (() => void) | undefined;
  #due = 0;
  #lastNow = -Infinity;
  #advance: () => Promise<void>;
  #clock: ClockPort;
  constructor(advance: () => Promise<void>, port: ClockPort = clock) {
    this.#advance = advance;
    this.#clock = port;
  }
  #now() {
    const now = this.#clock.now();
    if (!Number.isFinite(now) || now < this.#lastNow) {
      this.stop();
      throw Error('NATIVE_CONTINUOUS_CLOCK_INVALID');
    }
    this.#lastNow = now;
    return now;
  }
  start() {
    if (this.#active) return;
    this.#active = true;
    this.#due = this.#now() + periodMs;
    this.#schedule(this.#epoch);
  }
  stop() {
    this.#active = false;
    this.#epoch++;
    this.#cancel?.();
    this.#cancel = undefined;
  }
  #schedule(epoch: number) {
    if (!this.#active || this.#running || epoch !== this.#epoch) return;
    this.#cancel = this.#clock.schedule(Math.max(1, this.#due - this.#now()), () => {
      if (!this.#active || epoch !== this.#epoch) return;
      this.#cancel = undefined;
      const now = this.#now();
      // Timers may fire early after platform millisecond quantization.
      if (now < this.#due) { this.#schedule(epoch); return; }
      this.#due = now + periodMs;
      void this.#run(epoch);
    });
  }
  async #run(epoch: number) {
    this.#running = true;
    try { await this.#advance(); }
    catch { if (epoch === this.#epoch) this.stop(); }
    finally { this.#running = false; }
    this.#schedule(this.#epoch);
  }
}
