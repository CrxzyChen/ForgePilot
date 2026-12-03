import { randomUUID } from 'node:crypto';
import { isTaskCostVersion, TaskCostCollector, type TaskCostVersion, type TaskCostSnapshot } from './task-cost.ts';
import type { PreviewWorkerCostSnapshot } from '../contracts/preview-worker-cost.ts';
import { advanceAdmission, closeAdmissionOwner, createAdmissionState, invalidateAdmissionGeneration, releaseAdmission, stopAdmission, submitAdmission, type AdmissionEvent, type TaskRecord, type TaskRequest, type TaskStopReason } from './admission.ts';

export type ScheduledRequest = Omit<TaskRequest, 'ownerId'>;
export type TaskProgress = { phase: string };
export type TaskExecution<T> = {
  /** Must settle no later than closed; a closed executor without a result is a protocol failure. */
  result: Promise<T>;
  /** Confirmed release: disposable worker termination / child close, or a cached worker's idle acknowledgement with every child closed. Rejection retains the slot. */
  closed: Promise<void>;
  /** Request cooperative stop, with a bounded hard-termination fallback in the adapter. */
  cancel(): void;
  subscribeProgress?(listener: (progress: TaskProgress) => void): () => void;
  /** Optional selected worker observation; must settle no later than closed. */
  workerCost?: Promise<PreviewWorkerCostSnapshot>;
};
export type ScheduledTask<T> = {
  id: string;
  result: Promise<T>;
  closed: Promise<void>;
  cancel(): void;
  costSnapshot?(): TaskCostSnapshot;
};
export class TaskLifecycleError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'TaskLifecycleError';
    this.code = code;
  }
}

type Pending = {
  cost?: TaskCostCollector;
  start(): TaskExecution<unknown>;
  resolve(value: unknown): void;
  reject(error: unknown): void;
  confirmClosed(): void;
  rejectClosed(error: unknown): void;
  execution?: TaskExecution<unknown>;
  onProgress?: (progress: TaskProgress) => void;
  detachProgress?: () => void;
};

const stopped = (reason: TaskStopReason) =>
  new TaskLifecycleError(
    reason === 'timeout' || reason === 'queue-timeout'
      ? 'TASK_TIMEOUT'
      : 'TASK_CANCELLED',
    `Task stopped: ${reason}.`,
  );

/** One authoritative coordinator; remote hosts must share it, never instantiate one per request. */
export class TaskCoordinator {
  readonly #state = createAdmissionState(randomUUID());
  readonly #pending = new Map<string, Pending>();
  readonly #owners = new Set<string>();
  #timer: ReturnType<typeof setInterval> | undefined;
  #disposed = false;

  /** Owner identities are minted here and bound to a transport connection by the host. */
  openOwner() {
    if (this.#disposed)
      throw new TaskLifecycleError('TASK_CLOSED', 'Coordinator is closed.');
    const ownerId = randomUUID();
    this.#owners.add(ownerId);
    return {
      submit: <T>(
        request: ScheduledRequest,
        start: () => TaskExecution<T>,
        onProgress?: (progress: TaskProgress) => void,
        costObservation?: TaskCostVersion,
      ): ScheduledTask<T> => {
        if (costObservation !== undefined && !isTaskCostVersion(costObservation))
          throw new TaskLifecycleError('TASK_COST_SELECTION_INVALID', 'Unsupported task cost selection.');
        if (!this.#owners.has(ownerId))
          throw new TaskLifecycleError('TASK_CLOSED', 'Task owner is closed.');
        this.#dispatch(advanceAdmission(this.#state, performance.now()));
        let resolve!: (value: T) => void;
        let reject!: (error: unknown) => void;
        const result = new Promise<T>((yes, no) => {
          resolve = yes;
          reject = no;
        });
        const admittedAt = performance.now();
        const admitted = submitAdmission(
          this.#state,
          { ...request, ownerId },
          admittedAt,
        );
        const cost = costObservation ? new TaskCostCollector(admitted.id, admittedAt, costObservation, request.requestId) : undefined;
        let confirmClosed!: () => void;
        let rejectClosed!: (error: unknown) => void;
        const closed = new Promise<void>((resolve, reject) => {
          confirmClosed = resolve;
          rejectClosed = reject;
        });
        void closed.catch(() => {});
        this.#pending.set(admitted.id, {
          cost,
          start,
          resolve: (value) => resolve(value as T),
          reject,
          confirmClosed,
          rejectClosed,
          onProgress,
        });
        this.#dispatch(admitted.events);
        this.#ensureTimer();
        return {
          id: admitted.id,
          result,
          closed,
          cancel: () => this.#cancel(admitted.id, ownerId),
          ...(cost ? { costSnapshot: () => cost.snapshot() } : {}),
        };
      },
      invalidate: (projectId: string, generation: number) => {
        this.#dispatch(
          invalidateAdmissionGeneration(this.#state, {
            ownerId,
            projectId,
            generation,
          }),
        );
        this.#dispatch(advanceAdmission(this.#state, performance.now()));
        this.#ensureTimer();
      },
      close: () => {
        this.#owners.delete(ownerId);
        this.#dispatch(closeAdmissionOwner(this.#state, ownerId));
        this.#dispatch(advanceAdmission(this.#state, performance.now()));
        this.#ensureTimer();
      },
    };
  }

  snapshot(): readonly TaskRecord[] {
    return this.#state.tasks.map((task) => ({ ...task }));
  }

  /** Closing rejects callers immediately, but never fabricates resource-release confirmation. */
  close(): void {
    this.#disposed = true;
    for (const ownerId of this.#owners)
      this.#dispatch(closeAdmissionOwner(this.#state, ownerId));
    this.#owners.clear();
    this.#ensureTimer();
  }

  #cancel(id: string, ownerId: string) {
    this.#dispatch(stopAdmission(this.#state, id, ownerId));
    this.#dispatch(advanceAdmission(this.#state, performance.now()));
    this.#ensureTimer();
  }

  #ensureTimer() {
    if (!this.#state.tasks.some((task) => task.status !== 'stopping')) {
      clearInterval(this.#timer);
      this.#timer = undefined;
    } else if (!this.#timer) {
      this.#timer = setInterval(() => {
        this.#dispatch(advanceAdmission(this.#state, performance.now()));
        this.#ensureTimer();
      }, 10);
      this.#timer.unref();
    }
  }

  #dispatch(events: AdmissionEvent[]) {
    for (const event of events) {
      const pending = this.#pending.get(event.task.id);
      if (!pending) continue;
      if (event.type === 'start') {
        pending.cost?.mark('dispatchMs');
        // Establish admission and promise ownership before any user-supplied adapter can reenter.
        queueMicrotask(() => this.#start(event.task, pending));
      } else {
        pending.cost?.stop(event.reason);
        pending.reject(stopped(event.reason));
        if (event.type === 'removed') {
          pending.cost?.finish('REMOVED_BEFORE_START', 'CANCELLED');
          this.#pending.delete(event.task.id);
          pending.confirmClosed();
        } else {
          try {
            pending.execution?.cancel();
          } catch {
            /* Fail closed: only the adapter's closed promise can release the slot. */
          }
        }
      }
    }
  }

  #start(task: TaskRecord, pending: Pending) {
    this.#dispatch(advanceAdmission(this.#state, performance.now()));
    const current = this.#state.tasks.find((item) => item.id === task.id);
    if (!current || current.status !== 'running') {
      this.#finish(task, pending, {
        ok: false,
        error: stopped(current?.stopReason ?? 'cancelled'),
      });
      return;
    }
    let execution: TaskExecution<unknown>;
    try {
      pending.cost?.mark('executorStartMs');
      execution = pending.start();
      pending.cost?.mark('executorReturnedMs');
      pending.execution = execution;
      pending.cost?.observeWorker(execution.workerCost);
    } catch (error) {
      // Adapter factories must clean up a partially-created resource before throwing.
      this.#finish(task, pending, { ok: false, error });
      return;
    }
    try {
      pending.detachProgress = execution.subscribeProgress?.((progress) => {
        if (
          this.#state.tasks.find((item) => item.id === task.id)?.status !==
          'running'
        )
          return;
        try {
          pending.onProgress?.(progress);
        } catch (error) {
          pending.reject(
            new TaskLifecycleError('TASK_PROGRESS_CALLBACK', String(error)),
          );
          this.#cancel(task.id, task.ownerId);
        }
      });
    } catch (error) {
      pending.reject(
        new TaskLifecycleError('TASK_PROGRESS_CALLBACK', String(error)),
      );
      this.#cancel(task.id, task.ownerId);
    }
    let outcome:
      | { ok: true; value: unknown }
      | { ok: false; error: unknown }
      | undefined;
    void execution.result.then(
      (value) => {
        pending.cost?.result(true);
        outcome = { ok: true, value };
      },
      (error) => {
        pending.cost?.result(false);
        outcome = { ok: false, error };
      },
    );
    void execution.closed.then(
      () => {
        queueMicrotask(() =>
          this.#finish(
            task,
            pending,
            outcome ?? {
              ok: false,
              error: new TaskLifecycleError(
                'TASK_EXECUTOR_PROTOCOL',
                'Executor closed without settling its result.',
              ),
            },
          ),
        );
      },
      (error) => {
        pending.cost?.finish('RELEASE_UNCONFIRMED', 'FAILED');
        pending.detachProgress?.();
        pending.rejectClosed(error);
        pending.reject(
          new TaskLifecycleError('TASK_RELEASE_UNCONFIRMED', String(error)),
        );
        this.#dispatch(stopAdmission(this.#state, task.id, task.ownerId));
        this.#ensureTimer();
      },
    );
    // A factory may synchronously trigger project switch or shutdown before it returns.
    if (
      this.#state.tasks.find((item) => item.id === task.id)?.status ===
      'stopping'
    ) {
      try {
        execution.cancel();
      } catch {
        /* Retain the slot until confirmed close. */
      }
    }
  }

  #finish(
    task: TaskRecord,
    pending: Pending,
    outcome: { ok: true; value: unknown } | { ok: false; error: unknown },
  ) {
    const releasedAt = performance.now();
    const released = releaseAdmission(
      this.#state,
      task.id,
      task.ownerId,
      releasedAt,
    );
    pending.cost?.finish('RELEASED', !released.acceptResult ? 'CANCELLED' : outcome.ok ? 'SUCCEEDED' : 'FAILED', releasedAt);
    this.#pending.delete(task.id);
    pending.detachProgress?.();
    if (!released.acceptResult) pending.reject(stopped('cancelled'));
    else if (outcome.ok) pending.resolve(outcome.value);
    else pending.reject(outcome.error);
    pending.confirmClosed();
    this.#dispatch(released.events);
    this.#ensureTimer();
  }
}
