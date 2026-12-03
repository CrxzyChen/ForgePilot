/** A single owned publication cut. Materialization never retries, and retaining
 * a snapshot cannot make it read a later frame or resurrect a retired owner. */
export class DeferredRenderCut<T> {
  #build: (() => T) | undefined;
  #value: T | undefined;
  #error: unknown;
  #failed = false;
  #reading = false;
  constructor(build: () => T) { this.#build = build; }
  read(): T {
    if (this.#failed) throw this.#error;
    if (this.#reading) throw Error('NATIVE_RENDER_CUT_REENTRANT');
    const build = this.#build;
    if (build) {
      this.#build = undefined;
      this.#reading = true;
      try { this.#value = build(); }
      catch (error) { this.#failed = true; this.#error = error; throw error; }
      finally { this.#reading = false; }
    }
    return this.#value as T;
  }
  cancel(error: unknown): void {
    if (!this.#build) return;
    this.#build = undefined;
    this.#failed = true;
    this.#error = error;
  }
}
