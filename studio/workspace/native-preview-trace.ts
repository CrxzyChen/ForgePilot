import { createWriteStream, openSync, type WriteStream } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { NativePreviewObservation } from './native-preview-observation.ts';

export const NATIVE_TRACE_BYTES = 128 * 1024 * 1024;

/** Diagnostic output only. Never pause the process pipe or alter host delivery. */
export class NativePreviewTrace {
  readonly #stream: WriteStream;
  readonly #closed: Promise<void>;
  readonly #path: string;
  readonly #limit: number;
  #received = 0;
  #captured = 0;
  #error: string | null = null;
  #ending = false;
  #finished?: Promise<void>;

  constructor(path: string, limit = NATIVE_TRACE_BYTES) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > NATIVE_TRACE_BYTES)
      throw new Error('NATIVE_PREVIEW_TRACE_BUDGET');
    this.#path = path;
    this.#limit = limit;
    this.#stream = createWriteStream(path, { fd: openSync(path, 'wx'), autoClose: true });
    this.#stream.on('error', error => { this.#error = error.message; });
    this.#closed = new Promise(resolve => this.#stream.once('close', resolve));
  }
  write(chunk: Buffer) {
    if (this.#ending) return;
    this.#received += chunk.byteLength;
    const bytes = Math.min(chunk.byteLength, this.#limit - this.#captured);
    if (!this.#error && bytes > 0) {
      // Own only admitted bytes; a partial view must not retain an oversized chunk.
      this.#stream.write(Buffer.from(chunk.subarray(0, bytes)));
      this.#captured += bytes;
    }
  }
  finish(): Promise<void> {
    this.#finished ??= (async () => {
      this.#ending = true;
      this.#stream.end();
      await this.#closed;
      await writeFile(this.#path + '.meta', JSON.stringify({
        version: 'native-preview-trace/1',
        status: this.#error ? 'FAILED' : this.#received > this.#captured ? 'TRUNCATED' : 'COMPLETE',
        receivedBytes: this.#received, capturedBytes: this.#captured,
        droppedBytes: this.#received - this.#captured, budgetBytes: this.#limit,
        error: this.#error,
      }), { flag: 'wx' });
    })();
    return this.#finished;
  }
}

export function nativePreviewTrace(observation: NativePreviewObservation | undefined, owner: string) {
  if (!observation) return undefined;
  if (!/^preview:[a-zA-Z0-9-]+$/u.test(owner)) throw new Error('NATIVE_PREVIEW_TRACE_OWNER');
  return new NativePreviewTrace(join(observation.directory, owner.replace(':', '-') + '.stderr.log'));
}
