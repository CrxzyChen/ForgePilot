import { renameSync } from 'node:fs';

const retryDelays = [5, 10, 20, 40] as const;
const waitCell = new Int32Array(new SharedArrayBuffer(4));
/** Retry brief Windows sharing violations without deleting/moving the canonical file.
 * At most five rename attempts and 75 ms of backoff; permanent errors still propagate.
 * The caller owns temporary-file cleanup and transaction recovery. */
export function replaceFileAtomically(
  temporary: string,
  target: string,
  runtime: {
    platform: string;
    rename: typeof renameSync;
    wait: (milliseconds: number) => void;
  } = {
    platform: process.platform,
    rename: renameSync,
    wait: (milliseconds) => {
      Atomics.wait(waitCell, 0, 0, milliseconds);
    },
  },
) {
  for (let attempt = 0; ; attempt++) {
    try {
      runtime.rename(temporary, target);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (
        runtime.platform !== 'win32' ||
        !['EPERM', 'EACCES', 'EBUSY'].includes(code ?? '') ||
        attempt >= retryDelays.length
      )
        throw error;
      runtime.wait(retryDelays[attempt]);
    }
  }
}
