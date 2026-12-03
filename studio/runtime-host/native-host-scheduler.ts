import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';

const version = 'engine-host-schedule/1';
type Action =
  | { op: 'resume' | 'pause' | 'reset' | 'fail' }
  | { op: 'complete'; epoch: number; permit: number; executed: boolean }
  | { op: 'manual'; ticks: number };
type Child = {
  process: ChildProcessWithoutNullStreams;
  ready: Promise<void>;
  closed: Promise<void>;
  retiring: boolean;
  buffer: string;
  running: boolean;
  pending?: { id: number; resolve: () => void; reject: (e: Error) => void };
};

/** The native runtime owns all time/admission decisions; TS only adapts lifecycle. */
export class NativeHostScheduler {
  #child: Child | undefined;
  #active = false;
  #lifetime = 0;
  #sequence = 0;
  #queued = 0;
  #tail = Promise.resolve();
  #resetRequested = false;
  #overloadDebt = 0;
  readonly executable: string;
  readonly advance: () => Promise<boolean>;
  readonly onFailure: (error: Error) => void;
  readonly onOverload: (debtNs: number) => void;
  constructor(
    executable: string,
    advance: () => Promise<boolean>,
    onFailure: (error: Error) => void,
    onOverload: (debtNs: number) => void,
  ) {
    this.executable = executable;
    this.advance = advance;
    this.onFailure = onFailure;
    this.onOverload = onOverload;
  }
  get residency() {
    return {
      childProcesses: this.#child?.process.pid ? 1 : 0,
      pid: this.#child?.process.pid ?? null,
      pendingCallbacks: this.#child?.running ? 1 : 0,
      outstandingRequests: this.#queued,
    };
  }
  async start() {
    if (this.#active) return;
    this.#active = true;
    if (this.#resetRequested) return;
    const lifetime = this.#lifetime;
    try {
      await this.#send({ op: 'resume' });
      this.#overloadDebt = 0;
    } catch (error) {
      if (lifetime !== this.#lifetime) return;
      this.#active = false;
      if (
        error instanceof Error &&
        error.message === 'HOST_SCHEDULE_OVERLOAD_DEBT'
      ) {
        this.onOverload(this.#overloadDebt);
        throw error;
      }
      this.#fail(error);
      throw error;
    }
  }
  stop() {
    this.#active = false;
    if (this.#child && !this.#child.retiring) this.#control({ op: 'pause' });
  }
  reset() {
    this.stop();
    if (!this.#child) return;
    if (this.#child.running) {
      this.#resetRequested = true;
      return;
    }
    this.#control({ op: 'reset' });
  }
  #control(action: Action) {
    const lifetime = this.#lifetime;
    void this.#send(action).catch((error) => {
      if (lifetime === this.#lifetime) this.#fail(error);
    });
  }
  async manual(ticks: number) {
    if (this.#child && !this.#child.retiring)
      await this.#send({ op: 'manual', ticks });
  }
  #fail(error: unknown) {
    const child = this.#child;
    if (!child || child.retiring) return;
    this.#active = false;
    child.retiring = true;
    this.#lifetime++;
    child.pending?.reject(Error('HOST_SCHEDULE_CLOSED'));
    child.pending = undefined;
    child.process.kill();
    this.onFailure(error instanceof Error ? error : Error(String(error)));
  }
  #open(): Child {
    const process = spawn(this.executable, ['--host-schedule'], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let ready!: () => void,
      rejectReady!: (error: Error) => void,
      closed!: () => void;
    const child: Child = {
      process,
      retiring: false,
      running: false,
      buffer: '',
      ready: new Promise<void>((resolve, reject) => {
        ready = resolve;
        rejectReady = reject;
      }),
      closed: new Promise<void>((resolve) => {
        closed = resolve;
      }),
    };
    this.#child = child;
    let greeted = false,
      stderr = 0;
    const fail = (code: string) => {
      rejectReady(Error(code));
      this.#fail(Error(code));
    };
    process.on('error', () => fail('HOST_SCHEDULE_SPAWN_FAILED'));
    process.stdin.on('error', () => fail('HOST_SCHEDULE_PIPE_FAILED'));
    process.stderr.on('data', (data: Buffer) => {
      stderr += data.length;
      if (stderr > 2048) fail('HOST_SCHEDULE_STDERR_LIMIT');
    });
    process.stdout.on('data', (data: Buffer) => {
      if (child.retiring) return;
      child.buffer += data.toString('utf8');
      if (child.buffer.length > 4096) {
        fail('HOST_SCHEDULE_REPLY_LIMIT');
        return;
      }
      for (;;) {
        const end = child.buffer.indexOf('\n');
        if (end < 0) return;
        const line = child.buffer.slice(0, end);
        child.buffer = child.buffer.slice(end + 1);
        try {
          const value = JSON.parse(line) as Record<string, unknown>;
          if (!value || value.version !== version)
            throw Error('HOST_SCHEDULE_REPLY_VERSION');
          if (!greeted) {
            if (value.status !== 'ready' || Object.keys(value).length !== 2)
              throw Error('HOST_SCHEDULE_HANDSHAKE');
            greeted = true;
            ready();
          } else if (value.status === 'ack') {
            const pending = child.pending;
            if (
              !pending ||
              value.id !== pending.id ||
              Object.keys(value).length !== 6 ||
              typeof value.paused !== 'boolean' ||
              typeof value.overloaded !== 'boolean' ||
              !(value.error === null || typeof value.error === 'string')
            )
              throw Error('HOST_SCHEDULE_ACK_IDENTITY');
            child.pending = undefined;
            if (typeof value.error === 'string')
              pending.reject(Error(value.error));
            else pending.resolve();
          } else if (value.status === 'tick') {
            if (
              Object.keys(value).length !== 4 ||
              !Number.isSafeInteger(value.epoch) ||
              !Number.isSafeInteger(value.permit) ||
              (value.epoch as number) < 1 ||
              (value.permit as number) < 1 ||
              child.running
            )
              throw Error('HOST_SCHEDULE_PERMIT_INVALID');
            void this.#tick(
              child,
              value.epoch as number,
              value.permit as number,
            );
          } else if (value.status === 'overloaded') {
            if (
              Object.keys(value).length !== 3 ||
              !Number.isSafeInteger(value.debtNs) ||
              (value.debtNs as number) < 0
            )
              throw Error('HOST_SCHEDULE_OVERLOAD_INVALID');
            this.#active = false;
            this.#overloadDebt = value.debtNs as number;
            this.onOverload(value.debtNs as number);
          } else throw Error('HOST_SCHEDULE_REPLY_INVALID');
        } catch (error) {
          this.#fail(error);
          return;
        }
      }
    });
    process.once('close', () => {
      rejectReady(Error('HOST_SCHEDULE_EXITED'));
      child.pending?.reject(Error('HOST_SCHEDULE_EXITED'));
      child.pending = undefined;
      const unexpected = !child.retiring;
      if (this.#child === child) this.#child = undefined;
      closed();
      if (unexpected) {
        this.#active = false;
        this.onFailure(Error('HOST_SCHEDULE_EXITED'));
      }
    });
    return child;
  }
  async #tick(child: Child, epoch: number, permit: number) {
    child.running = true;
    let executed = false;
    try {
      if (this.#active && child === this.#child)
        executed = await this.advance();
    } catch (error) {
      if (child === this.#child && !child.retiring) this.#fail(error);
    } finally {
      child.running = false;
    }
    try {
      if (child === this.#child && !child.retiring) {
        await this.#send({ op: 'complete', epoch, permit, executed });
        if (this.#resetRequested) {
          await this.#send({ op: 'reset' });
          this.#resetRequested = false;
          if (this.#active) await this.#send({ op: 'resume' });
        }
      }
    } catch (error) {
      if (child === this.#child && !child.retiring) this.#fail(error);
    }
  }
  #send(action: Action): Promise<void> {
    if (++this.#queued > 16) {
      this.#queued--;
      return Promise.reject(Error('HOST_SCHEDULE_CONTROL_LIMIT'));
    }
    const lifetime = this.#lifetime;
    const run = this.#tail.then(async () => {
      if (lifetime !== this.#lifetime) throw Error('HOST_SCHEDULE_CLOSED');
      if (this.#child?.retiring) await this.#child.closed;
      if (lifetime !== this.#lifetime) throw Error('HOST_SCHEDULE_CLOSED');
      const child = this.#child ?? this.#open();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          (async () => {
            await child.ready;
            if (child.retiring) throw Error('HOST_SCHEDULE_CLOSED');
            const id = ++this.#sequence;
            if (!Number.isSafeInteger(id))
              throw Error('HOST_SCHEDULE_ID_EXHAUSTED');
            await new Promise<void>((resolve, reject) => {
              child.pending = { id, resolve, reject };
              child.process.stdin.write(
                JSON.stringify({ version, id, action }) + '\n',
              );
            });
          })(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(Error('HOST_SCHEDULE_TIMEOUT')),
              2000,
            );
            timer.unref();
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    });
    this.#tail = run.catch(() => {});
    return run.finally(() => {
      this.#queued--;
    });
  }
  async close(): Promise<void> {
    this.#active = false;
    this.#lifetime++;
    this.#resetRequested = false;
    const child = this.#child;
    if (!child) return;
    child.retiring = true;
    child.pending?.reject(Error('HOST_SCHEDULE_CLOSED'));
    child.pending = undefined;
    child.process.stdin.end();
    const timer = setTimeout(() => child.process.kill(), 250);
    timer.unref();
    try {
      await child.closed;
    } finally {
      clearTimeout(timer);
    }
  }
}
