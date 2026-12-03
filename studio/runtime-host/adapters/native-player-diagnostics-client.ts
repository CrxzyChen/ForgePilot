import type { EventEmitter } from 'node:events';
import { ProjectError } from '../../contracts/project.ts';
import {
  decodePlayerDiagnosticFrame, PLAYER_DIAGNOSTIC_MAX_FRAME, PLAYER_DIAGNOSTIC_PROTOCOL,
  type PlayerDiagnosticSample,
} from '../../contracts/native-player-diagnostics.ts';

/** Trusted caller owns process lifetime and grants exclusive diagnostic stdin. */
export interface PlayerDiagnosticTransport extends EventEmitter {
  stdin: EventEmitter & { write(frame: string): boolean; end(): unknown };
  stdout: EventEmitter;
}
type Pending = { id: string; resolve: (value: PlayerDiagnosticSample) => void; reject: (error: unknown) => void };
const failure = (code: string) => new ProjectError(code, 'Player diagnostic connection is unavailable.');
const ignoreRetiredPipeError = () => {};

/** No process kill, history, automatic retries, queue or game-state mutation. */
export class NativePlayerDiagnosticsClient {
  readonly ready: Promise<string>;
  readonly #child: PlayerDiagnosticTransport;
  readonly #timeout: number;
  #resolveReady!: (owner: string) => void;
  #rejectReady!: (error: unknown) => void;
  #owner: string | undefined;
  #pending: Pending | undefined;
  #reading = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #failure: ProjectError | undefined;
  #buffer: Buffer | undefined;
  #bytes = 0;
  #sequence = 0;

  constructor(child: PlayerDiagnosticTransport, options: { timeoutMs?: number } = {}) {
    this.#timeout = options.timeoutMs ?? 8000;
    if (!Number.isSafeInteger(this.#timeout) || this.#timeout < 1 || this.#timeout > 30000)
      throw failure('PLAYER_DIAGNOSTIC_BUDGET');
    this.#child = child;
    this.ready = new Promise((resolve, reject) => { this.#resolveReady = resolve; this.#rejectReady = reject; });
    // A failed attach may precede a caller awaiting ready; the original stays rejected.
    void this.ready.catch(() => {});
    child.stdout.on('data', this.#receive);
    child.stdout.on('end', this.#eof);
    child.stdout.on('error', this.#streamError);
    child.stdin.on('error', this.#writeError);
    child.on('close', this.#exit);
    child.on('error', this.#processError);
    this.#arm();
  }

  get state() {
    return { status: this.#failure ? (this.#failure.code === 'PLAYER_DIAGNOSTIC_DETACHED' ? 'detached' : 'failed') : this.#owner ? 'attached' : 'attaching',
      bufferedBytes: this.#bytes, pendingReads: this.#reading ? 1 : 0, timerActive: this.#timer !== undefined };
  }
  async readResourceDecode(): Promise<PlayerDiagnosticSample> {
    if (this.#failure) throw this.#failure;
    if (this.#reading) throw failure('PLAYER_DIAGNOSTIC_BUSY');
    this.#reading = true;
    try {
    await this.ready;
    if (this.#failure) throw this.#failure;
    if (!Number.isSafeInteger(this.#sequence + 1)) { this.#stop(failure('PLAYER_DIAGNOSTIC_SEQUENCE')); throw this.#failure; }
    const id = `host:read:${++this.#sequence}`;
    const frame = JSON.stringify({ protocol: PLAYER_DIAGNOSTIC_PROTOCOL, requestId: id, owner: this.#owner, operation: { op: 'read-resource-decode' } });
    if (Buffer.byteLength(frame) > 4096) { this.#stop(failure('PLAYER_DIAGNOSTIC_FRAME_LIMIT')); throw this.#failure; }
    const result = new Promise<PlayerDiagnosticSample>((resolve, reject) => { this.#pending = { id, resolve, reject }; });
    this.#arm();
    try { this.#child.stdin.write(frame + '\n'); } catch { this.#stop(failure('PLAYER_DIAGNOSTIC_WRITE')); }
    // Backpressure retains only this one request. The timer bounds its lifetime.
    const sample = await result;
    if (this.#failure) throw this.#failure;
    return sample;
    } finally { this.#reading = false; }
  }
  detach(): void { this.#stop(failure('PLAYER_DIAGNOSTIC_DETACHED')); }
  #arm() {
    this.#clearTimer();
    this.#timer = setTimeout(() => this.#stop(failure('PLAYER_DIAGNOSTIC_TIMEOUT')), this.#timeout);
  }
  #clearTimer() { if (this.#timer !== undefined) clearTimeout(this.#timer); this.#timer = undefined; }
  #exit = () => this.#stop(failure('PLAYER_DIAGNOSTIC_EXIT'));
  #eof = () => this.#stop(failure('PLAYER_DIAGNOSTIC_EOF'));
  #streamError = () => this.#stop(failure('PLAYER_DIAGNOSTIC_READ'));
  #writeError = () => this.#stop(failure('PLAYER_DIAGNOSTIC_WRITE'));
  #processError = () => this.#stop(failure('PLAYER_DIAGNOSTIC_PROCESS'));
  #receive = (chunk: Buffer) => {
    if (this.#failure) return;
    if (!Buffer.isBuffer(chunk)) { this.#stop(failure('PLAYER_DIAGNOSTIC_PROTOCOL')); return; }
    let start = 0;
    while (start < chunk.length && !this.#failure) {
      const newline = chunk.indexOf(10, start), end = newline === -1 ? chunk.length : newline;
      if (this.#bytes + end - start > PLAYER_DIAGNOSTIC_MAX_FRAME) { this.#stop(failure('PLAYER_DIAGNOSTIC_FRAME_LIMIT')); return; }
      this.#buffer ??= Buffer.allocUnsafe(PLAYER_DIAGNOSTIC_MAX_FRAME);
      chunk.copy(this.#buffer, this.#bytes, start, end); this.#bytes += end - start;
      if (newline === -1) return;
      try {
        const value = decodePlayerDiagnosticFrame(this.#buffer.subarray(0, this.#bytes));
        this.#bytes = 0;
        if (!this.#owner) {
          if (value.status !== 'ATTACHED') throw failure('PLAYER_DIAGNOSTIC_PROTOCOL');
          this.#owner = value.owner; this.#clearTimer(); this.#resolveReady(value.owner);
        } else {
          if (!this.#pending || value.owner !== this.#owner || value.requestId !== this.#pending.id || value.status === 'ATTACHED')
            throw failure('PLAYER_DIAGNOSTIC_PROTOCOL');
          if (value.status !== 'OBSERVED') throw failure(value.error!.code);
          const pending = this.#pending; this.#pending = undefined; this.#clearTimer();
          pending.resolve(value as PlayerDiagnosticSample);
        }
      } catch (error) { this.#stop(error instanceof ProjectError ? error : failure('PLAYER_DIAGNOSTIC_PROTOCOL')); }
      start = end + 1;
    }
  };
  #stop(error: ProjectError) {
    if (this.#failure) return;
    this.#failure = error; this.#clearTimer(); this.#buffer = undefined; this.#bytes = 0;
    this.#rejectReady(error); this.#pending?.reject(error); this.#pending = undefined; this.#reading = false; this.#owner = undefined;
    const child = this.#child;
    child.stdout.off('data', this.#receive); child.stdout.off('end', this.#eof); child.stdout.off('error', this.#streamError);
    child.stdin.off('error', this.#writeError); child.off('close', this.#exit); child.off('error', this.#processError);
    // end() can emit an asynchronous EPIPE after detachment. This neutral listener
    // retains no client or snapshot; process ownership still belongs to the caller.
    child.stdin.once('error', ignoreRetiredPipeError);
    try { child.stdin.end(); } catch { /* Preserve the original diagnostic cause. */ }
  }
}
