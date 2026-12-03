import { AsyncLocalStorage } from 'node:async_hooks';
import { parseTaskCostSnapshot, TASK_WORKER_COST_VERSION, type TaskCostVersion, type TaskCostSnapshotV2 } from '../tasks/task-cost.ts';

type Reason = 'EXPLICIT_SELECTION' | 'INVALID_REQUEST' | 'COST_REJECTED' | 'MISSING_COST' | 'INVALID_DATA';
type Record = {
  id: number;
  requestId: string;
  state: 'PENDING' | 'AVAILABLE' | 'UNAVAILABLE';
  reason: Reason | null;
  snapshot: TaskCostSnapshotV2 | null;
};
type Handle = { observer: WorkspaceTaskCostObserver | undefined };
let storage: AsyncLocalStorage<Handle> | undefined;

/** Private per-command selection; no source, business result, error or clock is retained. */
export class WorkspaceTaskCostObserver {
  readonly #records: Record[] = [];
  #state: 'NOT_STARTED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' = 'NOT_STARTED';
  #dropped = 0;
  constructor(version: string) {
    if (version !== 'workspace-task-cost/1') throw Error('WORKSPACE_TASK_COST_VERSION');
  }
  async run<T>(command: string, action: () => T | Promise<T>): Promise<T> {
    if (this.#state !== 'NOT_STARTED') throw Error('WORKSPACE_TASK_COST_ALREADY_USED');
    if (command !== 'change.propose') throw Error('WORKSPACE_TASK_COST_COMMAND');
    this.#state = 'RUNNING';
    const handle: Handle = { observer: this };
    storage ??= new AsyncLocalStorage<Handle>();
    try {
      const value = await storage.run(handle, action);
      this.#state = 'SUCCEEDED';
      return value;
    } catch (error) {
      this.#state = 'FAILED';
      throw error;
    } finally { handle.observer = undefined; }
  }
  request(handle: Handle, requestId: string, explicit?: TaskCostVersion) {
    if (this.#state !== 'RUNNING') return;
    if (this.#records.length >= 4) { this.#dropped++; return; }
    const id = this.#records.length;
    const valid = typeof requestId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(requestId);
    const reason = !valid ? 'INVALID_REQUEST' : explicit && explicit !== TASK_WORKER_COST_VERSION ? 'EXPLICIT_SELECTION' : null;
    this.#records.push({ id, requestId: valid ? requestId : '', state: reason ? 'UNAVAILABLE' : 'PENDING', reason, snapshot: null });
    if (reason) return;
    return {
      selection: TASK_WORKER_COST_VERSION,
      attach(promise?: Promise<unknown>) {
        if (!promise) { if (handle.observer) handle.observer.#unavailable(id, 'MISSING_COST'); return; }
        try {
          void promise.then(
            value => { if (handle.observer) handle.observer.#accept(id, value); },
            () => { if (handle.observer) handle.observer.#unavailable(id, 'COST_REJECTED'); },
          );
        } catch { if (handle.observer) handle.observer.#unavailable(id, 'INVALID_DATA'); }
      },
    };
  }
  #unavailable(id: number, reason: Reason) {
    const row = this.#records[id];
    if (row.state !== 'PENDING') return;
    row.state = 'UNAVAILABLE'; row.reason = reason;
  }
  #accept(id: number, value: unknown) {
    const row = this.#records[id];
    if (row.state !== 'PENDING') return;
    try {
      const raw = value as TaskCostSnapshotV2;
      if (typeof raw?.taskId !== 'string' || typeof raw.service?.complete !== 'boolean') throw Error('Invalid task cost');
      const parsed = parseTaskCostSnapshot(raw, raw.taskId, raw.service.complete, TASK_WORKER_COST_VERSION, row.requestId) as TaskCostSnapshotV2;
      row.snapshot = parsed; row.state = 'AVAILABLE';
    } catch { this.#unavailable(id, 'INVALID_DATA'); }
  }
  snapshot() {
    return structuredClone({ format: 'workspace-task-cost/1' as const, state: this.#state,
      complete: this.#state !== 'NOT_STARTED' && this.#state !== 'RUNNING' && this.#dropped === 0 && this.#records.every(r => r.state !== 'PENDING'),
      maxRecords: 4, maxReturnedBytes: 32768, droppedRecords: this.#dropped,
      timing: 'independent-service-and-worker-monotonic-origins' as const, records: this.#records });
  }
}

/** No active explicit observer means no selection, allocation or promise callback. */
export function workspaceTaskCostRequest(requestId: string, explicit?: TaskCostVersion) {
  const handle = storage?.getStore();
  return handle?.observer?.request(handle, requestId, explicit);
}
