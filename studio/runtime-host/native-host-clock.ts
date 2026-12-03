import {spawn, type ChildProcessWithoutNullStreams} from 'node:child_process';

const version = 'native-host-clock/1';
type Pending = {id: number; due: number; callback: () => void};
type Child = {
  process: ChildProcessWithoutNullStreams;
  ready: boolean;
  retiring: boolean;
  sent: Pending | undefined;
  buffer: string;
  closed: Promise<void>;
  watchdog: ReturnType<typeof setTimeout> | undefined;
};

/** Host-only wakeups. Never admits a Tick or reads a project's data. */
export class NativeHostClock {
  readonly #executable: string;
  readonly #onFailure: (error: Error) => void;
  #child: Child | undefined;
  #pending: Pending | undefined;
  #nextId = 0;

  constructor(executable: string, onFailure: (error: Error) => void) {
    this.#executable = executable;
    this.#onFailure = onFailure;
  }

  now(): number { return performance.now(); }

  get residency() {
    return {childProcesses: this.#child?.process.pid ? 1 : 0, pid: this.#child?.process.pid ?? null, pendingCallbacks: this.#pending ? 1 : 0,
      outstandingRequests: this.#child?.sent ? 1 : 0};
  }

  schedule(delayMs: number, callback: () => void): () => void {
    if (!Number.isFinite(delayMs) || delayMs < 1 || delayMs > 100)
      throw Error('NATIVE_HOST_CLOCK_WAIT_INVALID');
    if (this.#pending) throw Error('NATIVE_HOST_CLOCK_PENDING_LIMIT');
    if (!Number.isSafeInteger(++this.#nextId)) throw Error('NATIVE_HOST_CLOCK_ID_EXHAUSTED');
    const pending = {id: this.#nextId, due: this.now() + delayMs, callback};
    this.#pending = pending;
    this.#flush();
    return () => { if (this.#pending === pending) this.#pending = undefined; };
  }

  #watch(child: Child, delay: number, callback: () => void) {
    clearTimeout(child.watchdog);
    child.watchdog = setTimeout(callback, delay);
    child.watchdog.unref();
  }

  #fail(child: Child, code: string) {
    if (this.#child !== child || child.retiring) return;
    this.#pending = undefined;
    child.retiring = true;
    clearTimeout(child.watchdog);
    child.process.kill();
    this.#onFailure(Error(code));
  }

  #open(): Child {
    const process = spawn(this.#executable, [], {windowsHide: true, stdio: ['pipe','pipe','pipe']});
    let closed!: () => void;
    const child: Child = {process, ready: false, retiring: false, sent: undefined,
      buffer: '', closed: new Promise<void>(resolve => {closed = resolve;}), watchdog: undefined};
    this.#child = child;
    // Error details are bounded and protocol-independent; stdout is the sole reply lane.
    let errorBytes = 0;
    process.stderr.on('data', (bytes: Buffer) => {
      errorBytes += bytes.length;
      if (errorBytes > 1024) this.#fail(child, 'NATIVE_HOST_CLOCK_STDERR_LIMIT');
    });
    process.on('error', () => this.#fail(child, 'NATIVE_HOST_CLOCK_SPAWN_FAILED'));
    process.stdin.on('error', () => this.#fail(child, 'NATIVE_HOST_CLOCK_PIPE_FAILED'));
    process.stdout.on('data', (bytes: Buffer) => {
      if (child.retiring) return;
      if (child.buffer.length + bytes.length > 1024) {
        this.#fail(child, 'NATIVE_HOST_CLOCK_REPLY_LIMIT'); return;
      }
      child.buffer += bytes.toString('utf8');
      for (;;) {
        const end = child.buffer.indexOf('\n');
        if (end < 0) return;
        const line = child.buffer.slice(0, end);
        child.buffer = child.buffer.slice(end + 1);
        let value: Record<string, unknown>;
        try {
          value = JSON.parse(line) as Record<string, unknown>;
          if (!value || typeof value !== 'object' || value.version !== version) throw Error();
        } catch { this.#fail(child, 'NATIVE_HOST_CLOCK_REPLY_INVALID'); return; }
        if (!child.ready) {
          if (value.status !== 'ready' || Object.keys(value).length !== 2) {
            this.#fail(child, 'NATIVE_HOST_CLOCK_HANDSHAKE_INVALID'); return;
          }
          child.ready = true;
          clearTimeout(child.watchdog);
          this.#flush();
        } else {
          const sent = child.sent;
          if (!sent || value.status !== 'fired' || value.id !== sent.id || Object.keys(value).length !== 3) {
            this.#fail(child, 'NATIVE_HOST_CLOCK_REPLY_IDENTITY'); return;
          }
          child.sent = undefined;
          clearTimeout(child.watchdog);
          if (this.#pending === sent) {
            this.#pending = undefined;
            sent.callback();
          }
          this.#flush();
        }
        if (child.retiring) return;
      }
    });
    process.once('close', () => {
      clearTimeout(child.watchdog);
      const unexpected = !child.retiring;
      if (this.#child === child) this.#child = undefined;
      child.sent = undefined;
      child.buffer = '';
      closed();
      if (unexpected) {
        this.#pending = undefined;
        this.#onFailure(Error('NATIVE_HOST_CLOCK_EXITED'));
      } else this.#flush();
    });
    this.#watch(child, 2000, () => this.#fail(child, 'NATIVE_HOST_CLOCK_READY_TIMEOUT'));
    return child;
  }

  #flush() {
    if (!this.#pending) return;
    const child = this.#child ?? this.#open();
    if (!child.ready || child.retiring || child.sent) return;
    const pending = this.#pending;
    child.sent = pending;
    const waitMicros = Math.min(100000, Math.max(1, Math.ceil((pending.due - this.now()) * 1000)));
    this.#watch(child, 2000, () => this.#fail(child, 'NATIVE_HOST_CLOCK_REPLY_TIMEOUT'));
    child.process.stdin.write(JSON.stringify({version, id: pending.id, waitMicros}) + '\n');
  }

  /** Retires the actual child; a new schedule waits for that child to close. */
  close(): Promise<void> {
    this.#pending = undefined;
    const child = this.#child;
    if (!child) return Promise.resolve();
    if (!child.retiring) {
      child.retiring = true;
      child.process.stdin.end();
      this.#watch(child, 250, () => {child.process.kill();});
    }
    return child.closed;
  }
}
