import { rmSync } from 'node:fs';

/** Retire only the caller's mkdtemp-owned preview after disposing its registry. */
export function removePreviewScratch(directory: string): void {
  let wait: Int32Array | undefined;
  for (let attempt = 0; ; attempt++) {
    try {
      rmSync(directory, { recursive: true, force: true });
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (
        attempt === 3 ||
        !['EBUSY', 'EMFILE', 'ENFILE', 'ENOTEMPTY', 'EPERM'].includes(code ?? '')
      )
        throw error;
      // Some Node versions do not retry native Windows remove_all failures.
      // Retry only cleanup, with at most 300 ms total synchronous backoff.
      // Proposal workers and synchronous approval callers share this policy;
      // a transient filesystem failure must never replay a semantic operation.
      wait ??= new Int32Array(new SharedArrayBuffer(4));
      Atomics.wait(wait, 0, 0, 50 * (attempt + 1));
    }
  }
}
