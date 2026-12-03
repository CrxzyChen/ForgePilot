import { parsePreviewWorkerCost, type PreviewWorkerCostSnapshot } from '../contracts/preview-worker-cost.ts';
export const TASK_COST_VERSION = 'task-lifecycle-cost/1' as const;
export const TASK_WORKER_COST_VERSION = 'task-lifecycle-cost/2' as const;
export type TaskCostVersion = typeof TASK_COST_VERSION | typeof TASK_WORKER_COST_VERSION;
export const isTaskCostVersion = (value: unknown): value is TaskCostVersion => value === TASK_COST_VERSION || value === TASK_WORKER_COST_VERSION;
type Outcome = 'SUCCEEDED' | 'FAILED' | 'CANCELLED';
type Terminal = 'RUNNING' | 'RELEASED' | 'REMOVED_BEFORE_START' | 'RELEASE_UNCONFIRMED';
export type TaskCostSnapshotV1 = {
  format: typeof TASK_COST_VERSION;
  taskId: string;
  clock: 'service-monotonic-relative-ms';
  complete: boolean;
  admittedMs: 0;
  dispatchMs: number | null;
  executorStartMs: number | null;
  executorReturnedMs: number | null;
  executorResultMs: number | null;
  executorResultStatus: 'SUCCEEDED' | 'FAILED' | null;
  stopMs: number | null;
  stopReason: string | null;
  terminalMs: number | null;
  terminal: Terminal;
  outcome: Outcome | null;
};
export type TaskWorkerObservation = {
  state: 'NOT_STARTED' | 'AVAILABLE' | 'NO_RESPONSE' | 'UNAVAILABLE' | 'INVALID';
  snapshot: PreviewWorkerCostSnapshot | null;
};
export type TaskCostSnapshotV2 = {
  format: typeof TASK_WORKER_COST_VERSION;
  taskId: string;
  requestId: string;
  service: TaskCostSnapshotV1;
  worker: TaskWorkerObservation;
};
export type TaskCostSnapshot = TaskCostSnapshotV1 | TaskCostSnapshotV2;

/** Fixed-size selected-task data only; never holds task payloads or outcomes. */
export class TaskCostCollector {
  readonly #origin: number;
  readonly #data: TaskCostSnapshotV1;
  readonly #requestId: string;
  readonly #worker?: TaskWorkerObservation;
  readonly #workerHandle?: { collector: TaskCostCollector | undefined };
  constructor(taskId: string, origin: number, version: TaskCostVersion = TASK_COST_VERSION, requestId = '') {
    this.#origin = origin;
    this.#requestId = requestId;
    if (version === TASK_WORKER_COST_VERSION) {
      this.#worker = { state: 'NOT_STARTED', snapshot: null };
      this.#workerHandle = { collector: this };
    }
    this.#data = { format: TASK_COST_VERSION, taskId,
      clock: 'service-monotonic-relative-ms', complete: false, admittedMs: 0,
      dispatchMs: null, executorStartMs: null, executorReturnedMs: null,
      executorResultMs: null, executorResultStatus: null, stopMs: null,
      stopReason: null, terminalMs: null, terminal: 'RUNNING', outcome: null };
  }
  mark(key: 'dispatchMs' | 'executorStartMs' | 'executorReturnedMs') {
    if (this.#data.terminal === 'RUNNING' && this.#data[key] === null) {
      this.#data[key] = performance.now() - this.#origin;
      if (key === 'executorStartMs' && this.#worker) this.#worker.state = 'NO_RESPONSE';
    }
  }
  observeWorker(promise?: Promise<PreviewWorkerCostSnapshot>) {
    const handle = this.#workerHandle;
    if (!handle?.collector) return;
    if (!promise) { this.#worker!.state = 'UNAVAILABLE'; return; }
    try {
      void promise.then(
        value => { if (handle.collector) handle.collector.#acceptWorker(value); },
        () => { if (handle.collector) handle.collector.#worker!.state = 'NO_RESPONSE'; },
      );
    } catch { this.#worker!.state = 'INVALID'; }
  }
  #acceptWorker(value: PreviewWorkerCostSnapshot) {
    try {
      this.#worker!.snapshot = parsePreviewWorkerCost(value, this.#requestId, value?.handlerStatus === 'SUCCEEDED');
      this.#worker!.state = 'AVAILABLE';
    } catch { this.#worker!.state = 'INVALID'; this.#worker!.snapshot = null; }
  }
  result(ok: boolean) {
    if (this.#data.terminal !== 'RUNNING' || this.#data.executorResultMs !== null) return;
    this.#data.executorResultMs = performance.now() - this.#origin;
    this.#data.executorResultStatus = ok ? 'SUCCEEDED' : 'FAILED';
  }
  stop(reason: string) {
    if (this.#data.terminal !== 'RUNNING' || this.#data.stopMs !== null) return;
    this.#data.stopMs = performance.now() - this.#origin;
    this.#data.stopReason = reason;
  }
  finish(terminal: Exclude<Terminal, 'RUNNING'>, outcome: Outcome, now = performance.now()) {
    if (this.#data.terminal !== 'RUNNING') return;
    this.#data.terminalMs = now - this.#origin;
    this.#data.terminal = terminal;
    this.#data.outcome = outcome;
    this.#data.complete = terminal !== 'RELEASE_UNCONFIRMED';
    if (outcome === 'SUCCEEDED' && this.#worker?.snapshot?.handlerStatus === 'FAILED') {
      this.#worker.state = 'INVALID';
      this.#worker.snapshot = null;
    }
    if (this.#workerHandle) this.#workerHandle.collector = undefined;
  }
  snapshot(): TaskCostSnapshot {
    const service = { ...this.#data };
    if (!this.#worker) return service;
    return { format: TASK_WORKER_COST_VERSION, taskId: service.taskId, requestId: this.#requestId,
      service, worker: { state: this.#worker.state, snapshot: this.#worker.snapshot ? { ...this.#worker.snapshot } : null } };
  }
}

/** Validate the small private wire DTO before treating a release as confirmed. */
export function parseTaskCostSnapshot(value: unknown, taskId: string, released: boolean, version: TaskCostVersion = TASK_COST_VERSION, requestId?: string): TaskCostSnapshot {
  const fail = (): never => { throw new Error('Invalid task cost snapshot'); };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail();
  const v = value as Record<string, unknown>;
  if (version === TASK_WORKER_COST_VERSION) {
    if (Object.keys(v).length !== 5 || Object.keys(v).some(k => !['format','taskId','requestId','service','worker'].includes(k)) ||
        Buffer.byteLength(JSON.stringify(v)) > 4096 || v.format !== version || v.taskId !== taskId ||
        typeof v.requestId !== 'string' || !v.requestId || v.requestId.length > 512 || v.requestId !== requestId ||
        !v.worker || typeof v.worker !== 'object' || Array.isArray(v.worker)) return fail();
    const service = parseTaskCostSnapshot(v.service, taskId, released) as TaskCostSnapshotV1;
    const worker = v.worker as Record<string, unknown>;
    if (Object.keys(worker).length !== 2 || Object.keys(worker).some(k => !['state','snapshot'].includes(k)) ||
        !['NOT_STARTED','AVAILABLE','NO_RESPONSE','UNAVAILABLE','INVALID'].includes(worker.state as string)) return fail();
    let snapshot: PreviewWorkerCostSnapshot | null = null;
    if (worker.state === 'AVAILABLE') {
      const raw = worker.snapshot as PreviewWorkerCostSnapshot | undefined;
      snapshot = parsePreviewWorkerCost(raw, v.requestId, raw?.handlerStatus === 'SUCCEEDED');
      if (service.executorReturnedMs === null || (service.outcome === 'SUCCEEDED' && snapshot.handlerStatus !== 'SUCCEEDED')) return fail();
    } else if (worker.snapshot !== null) return fail();
    if ((worker.state === 'NOT_STARTED') !== (service.executorStartMs === null)) return fail();
    return { format: version, taskId, requestId: v.requestId, service, worker: { state: worker.state as TaskWorkerObservation['state'], snapshot } };
  }
  const times = ['dispatchMs','executorStartMs','executorReturnedMs','executorResultMs','stopMs','terminalMs'];
  const keys = ['format','taskId','clock','complete','admittedMs',...times,'executorResultStatus','stopReason','terminal','outcome'];
  if (Object.keys(v).length !== keys.length || Object.keys(v).some(k => !keys.includes(k)) ||
      Buffer.byteLength(JSON.stringify(v)) > 4096 || typeof v.taskId !== 'string' || v.taskId.length > 256 || v.format !== TASK_COST_VERSION || v.taskId !== taskId ||
      v.clock !== 'service-monotonic-relative-ms' || v.admittedMs !== 0 ||
      typeof v.complete !== 'boolean' || v.complete !== released ||
      !['SUCCEEDED','FAILED','CANCELLED'].includes(v.outcome as string) ||
      !(released ? ['RELEASED','REMOVED_BEFORE_START'] : ['RELEASE_UNCONFIRMED']).includes(v.terminal as string) ||
      ![null,'SUCCEEDED','FAILED'].includes(v.executorResultStatus as null | string) ||
      ![null,'cancelled','timeout','queue-timeout','owner-closed'].includes(v.stopReason as null | string)) return fail();
  for (const k of times) if (v[k] !== null && (typeof v[k] !== 'number' || !Number.isFinite(v[k]) || v[k] < 0)) return fail();
  if (typeof v.terminalMs !== 'number') return fail();
  for (const k of times) if (typeof v[k] === 'number' && v[k] > v.terminalMs) return fail();
  const ordered = ['dispatchMs','executorStartMs','executorReturnedMs','executorResultMs'];
  for (let i = 1; i < ordered.length; i++) {
    const previous = v[ordered[i-1]], current = v[ordered[i]];
    if (current !== null && (previous === null || (current as number) < (previous as number))) return fail();
  }
  if ((v.executorResultMs === null) !== (v.executorResultStatus === null) ||
      (v.stopMs === null) !== (v.stopReason === null) ||
      (v.terminal === 'REMOVED_BEFORE_START' && (v.dispatchMs !== null || v.outcome !== 'CANCELLED' || v.stopMs === null)) ||
      (v.terminal !== 'REMOVED_BEFORE_START' && v.dispatchMs === null) ||
      (v.terminal === 'RELEASE_UNCONFIRMED' && (v.executorReturnedMs === null || v.outcome !== 'FAILED')) ||
      (v.terminal === 'RELEASED' && v.stopReason !== null && v.outcome !== 'CANCELLED') ||
      (v.outcome === 'SUCCEEDED' && v.executorResultStatus !== 'SUCCEEDED')) return fail();
  return { ...value } as TaskCostSnapshotV1;
}
