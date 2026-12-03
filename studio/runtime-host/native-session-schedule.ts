import { ProjectError } from '../contracts/project.ts';

export const SESSION_SCHEDULE = 'engine-session-schedule/1' as const;
export type SessionScheduleSelection = typeof SESSION_SCHEDULE;
export type SessionScheduleAction =
  | { op: 'resume' | 'pause' | 'reset' | 'fail' }
  | { op: 'manual'; ticks: number };

/** Only a fully formed native pre-admission debt rejection is non-terminal. */
export function sessionScheduleDebt(error: unknown): number | undefined {
  if (!(error instanceof ProjectError) || error.code !== 'HOST_SCHEDULE_OVERLOAD_DEBT')
    return undefined;
  const detail = error.details as { code?: unknown; detail?: unknown } | undefined;
  if (detail?.code !== error.code || typeof detail.detail !== 'string' ||
      !/^[0-9]+$/.test(detail.detail)) return undefined;
  const debt = Number(detail.detail);
  return Number.isSafeInteger(debt) && debt > 100_000_000 ? debt : undefined;
}

type Owner = { scheduleControl(action: SessionScheduleAction): Promise<void> };

/** Controls the one-request pipeline. Native code owns deadlines and completes
 * its permit before replying. This adapter has no timer or per-Tick clock IPC. */
export class NativeSessionScheduler {
  #active = false;
  #lifetime = 0;
  #controls: Promise<void> = Promise.resolve();
  #running: Promise<void> | undefined;
  #queued = 0;
  #failed = false;
  readonly owner: () => Owner | undefined;
  readonly advance: () => Promise<boolean>;
  readonly onFailure: (error: Error) => void;
  readonly onOverload: (debt: number) => void;
  constructor(
    owner: () => Owner | undefined,
    advance: () => Promise<boolean>,
    onFailure: (error: Error) => void,
    onOverload: (debt: number) => void,
  ) {
    this.owner = owner;
    this.advance = advance;
    this.onFailure = onFailure;
    this.onOverload = onOverload;
  }
  #control(action: SessionScheduleAction): Promise<void> {
    const owner = this.owner();
    if (!owner) return Promise.resolve();
    if (++this.#queued > 16) {
      this.#queued--;
      return Promise.reject(Error('HOST_SCHEDULE_CONTROL_LIMIT'));
    }
    // Submit immediately, preserving order with advance/manual/restore in the
    // session queue. A delayed callback must never target a replacement owner.
    const pending = owner.scheduleControl(action).finally(() => { this.#queued--; });
    this.#controls = Promise.allSettled([this.#controls, pending]).then(() => {});
    return pending;
  }
  #background(action: SessionScheduleAction) {
    if (this.#failed) return;
    const lifetime = this.#lifetime;
    void this.#control(action).catch(error => {
      if (lifetime === this.#lifetime) this.#fail(error);
    });
  }
  #fail(error: unknown) {
    if (this.#failed) return;
    this.#active = false;
    const debt = sessionScheduleDebt(error);
    if (debt !== undefined) this.onOverload(debt);
    else {
      this.#failed = true;
      this.onFailure(error instanceof Error ? error : Error(String(error)));
    }
  }
  async start() {
    if (this.#active) return;
    if (this.#failed) throw Error('HOST_SCHEDULE_FAILED');
    const lifetime = this.#lifetime;
    this.#active = true;
    try {
      await this.#control({ op: 'resume' });
      if (lifetime === this.#lifetime && this.#active) this.#pump();
    } catch (error) {
      if (lifetime === this.#lifetime) this.#fail(error);
      throw error;
    }
  }
  #pump() {
    if (this.#running) return;
    const lifetime = this.#lifetime;
    const run = (async () => {
      while (this.#active && lifetime === this.#lifetime) {
        await this.#controls;
        if (!this.#active || lifetime !== this.#lifetime) break;
        if (!await this.advance()) {
          // A false admission cannot become an unpaced microtask spin.
          this.stop();
          break;
        }
      }
    })();
    this.#running = run;
    void run.catch(error => {
      if (lifetime === this.#lifetime) this.#fail(error);
    }).finally(() => {
      if (this.#running === run) {
        this.#running = undefined;
        if (this.#active && lifetime === this.#lifetime) this.#pump();
      }
    });
  }
  stop() {
    if (!this.#active) return;
    this.#active = false;
    this.#background({ op: 'pause' });
  }
  reset() {
    this.stop();
    this.#background({ op: 'reset' });
  }
  async manual(ticks: number) {
    await this.#control({ op: 'manual', ticks });
  }
  async close() {
    this.#active = false;
    this.#lifetime++;
    await Promise.allSettled([this.#running, this.#controls]);
    this.#controls = Promise.resolve();
    this.#failed = false;
  }
}
