import { EventEmitter } from 'node:events';
import { Worker } from 'node:worker_threads';
import type { NativeProcessTransport } from './native-runtime-client.ts';

/** Only the blocking OS spawn and pipe operations leave the host event loop.
 * NativeRuntimeClient still owns validation, request budgets and timeouts. */
export class NativeUiProcessTransport extends EventEmitter implements NativeProcessTransport {
  pid: number | undefined;
  readonly stdout = new EventEmitter();
  readonly stderr = new EventEmitter();
  readonly stdin = Object.assign(new EventEmitter(), {
    write: (frame: string): boolean => {
      if (this.#stopping || this.#exited) return false;
      this.#worker.postMessage({ kind: 'write', frame });
      return true;
    },
  });
  readonly #worker: Worker;
  #stopping = false;
  #exited = false;
  #closed: { code: number | null; signal: string | null } | undefined;
  constructor(executable: string, projectRoot: string, args: string[] = []) {
    super();
    this.#worker = new Worker(import.meta.url.endsWith('.ts')
      ? new URL('./native-ui-process-worker.ts', import.meta.url)
      : new URL('../native-ui-process-worker/worker.js', import.meta.url), {
      workerData: { executable, projectRoot, args },
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 8, stackSizeMb: 4 },
    });
    this.#worker.on('message', (message: {
      kind: string; pid?: number; bytes?: Uint8Array; message?: string;
      code: number | null; signal: string | null;
    }) => {
      if (message.kind === 'started') this.pid = message.pid;
      else if (message.kind === 'closed') this.#closed = message;
      else if (message.kind === 'error') this.emit('error', Error(message.message));
      else if (message.kind === 'write-error') this.stdin.emit('error', Error(message.message));
      else if (message.kind === 'stdout' || message.kind === 'stderr') {
        if (!this.#stopping && message.bytes) {
          const bytes = message.bytes;
          this[message.kind].emit('data', Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
        }
        this.#worker.postMessage({ kind: 'ack', stream: message.kind });
      }
    });
    this.#worker.on('error', error => this.emit('error', error));
    this.#worker.once('exit', () => {
      this.#exited = true;
      if (this.#closed) this.emit('close', this.#closed.code, this.#closed.signal);
      else {
        this.emit('error', Error('UI process worker exited before native close.'));
        // The exit handler normally kills the child. Independently signal a
        // known child on abnormal Worker exit, and observe actual disappearance.
        if (this.pid !== undefined) {
          try { process.kill(this.pid); } catch { /* Already exited. */ }
        }
        const retired = () => {
          if (this.pid !== undefined) {
            try { process.kill(this.pid, 0); setTimeout(retired, 25); return; }
            catch { /* No live OS process remains. */ }
          }
          this.emit('close', null, null);
        };
        retired();
      }
    });
  }
  get started() { return this.pid !== undefined && !this.#exited; }
  kill() {
    if (this.#stopping || this.#exited) return false;
    this.#stopping = true;
    this.#worker.postMessage({ kind: 'kill' });
    return true;
  }
}
