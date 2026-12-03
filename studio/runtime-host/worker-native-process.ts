import { EventEmitter } from 'node:events';
import type { NativeProcessTransport } from './adapters/native-runtime-client.ts';

type ProcessMessage =
  | { kind: 'native-start' | 'native-kill' }
  | { kind: 'native-write'; frame: string };

/** Start the owned native process only when compilation has produced a request.
 * Cold compiler helpers must finish before a long-lived native child is created.
 */
export class WorkerNativeProcess extends EventEmitter implements NativeProcessTransport {
  pid: number | undefined;
  readonly stdout = new EventEmitter();
  readonly stderr = new EventEmitter();
  readonly stdin = Object.assign(new EventEmitter(), {
    write: (frame: string): boolean => {
      if (this.#stopping) return false;
      if (!this.#started) {
        this.#started = true;
        this.#send({ kind: 'native-start' });
      }
      this.#send({ kind: 'native-write', frame });
      return true;
    },
  });
  readonly #send: (message: ProcessMessage) => void;
  #started = false;
  #stopping = false;

  constructor(send: (message: ProcessMessage) => void) {
    super();
    this.#send = send;
    this.once('close', () => { this.#stopping = true; });
  }

  get started(): boolean {
    return this.#started;
  }

  kill(): boolean {
    if (this.#stopping) return false;
    this.#stopping = true;
    if (this.#started) this.#send({ kind: 'native-kill' });
    // No OS child exists on a compiler failure before the first write. Complete
    // the transport close locally so NativeRuntimeClient.dispose cannot hang.
    else queueMicrotask(() => this.emit('close', null, null));
    return true;
  }
}
