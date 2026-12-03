import { createConnection } from 'node:net';
import { isTaskCostVersion, parseTaskCostSnapshot, type TaskCostVersion, type TaskCostSnapshot } from './task-cost.ts';
import type { ScheduledRequest, TaskProgress } from './coordinator.ts';
import { readTaskFrames, writeTaskFrame } from './transport.ts';

export class TaskRemoteError extends Error {
  readonly code: string;
  readonly details?: unknown;
  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'TaskRemoteError';
    this.code = code;
    this.details = details;
  }
}
export type RemoteScheduledTask<T> = {
  id: string;
  result: Promise<T>;
  closed: Promise<void>;
  cancel(): Promise<boolean>;
  cost?: Promise<TaskCostSnapshot>;
};
export type TaskSubmitOptions = { onProgress?: (progress: TaskProgress) => void; costObservation?: TaskCostVersion };
export type TaskClient = {
  submit<T = unknown>(
    request: ScheduledRequest,
    payload: unknown,
    options?: TaskSubmitOptions,
  ): Promise<RemoteScheduledTask<T>>;
  cancel(id: string): Promise<boolean>;
  invalidate(projectId: string, generation: number): Promise<void>;
  ping(): Promise<void>;
  close(): void;
  readonly closed: Promise<void>;
};
const remoteError = (value: unknown): TaskRemoteError => {
  if (
    !value ||
    typeof value !== 'object' ||
    !('code' in value) ||
    typeof value.code !== 'string' ||
    !('message' in value) ||
    typeof value.message !== 'string'
  )
    throw Error('Invalid task error');
  return new TaskRemoteError(
    value.code,
    value.message,
    'details' in value ? value.details : undefined,
  );
};

/** Connect once; loss of this connection invalidates all its tasks. Never automatically replay writes. */
export async function connectTaskClient(
  endpoint: string,
  token: string,
): Promise<TaskClient> {
  const socket = createConnection(endpoint);
  let sequence = 0,
    ready = false,
    stopped = false;
  let costAvailable: unknown[] = [];
  let readyResolve!: () => void, readyReject!: (error: unknown) => void;
  const connected = new Promise<void>((resolve, reject) => {
    readyResolve = resolve;
    readyReject = reject;
  });
  let closedResolve!: () => void;
  const closed = new Promise<void>((resolve) => {
    closedResolve = resolve;
  });
  const calls = new Map<
    string,
    {
      accept(value: unknown): void;
      reject(error: unknown): void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  const tasks = new Map<
    string,
    {
      resolve(value: unknown): void;
      reject(error: unknown): void;
      confirmClosed(): void;
      rejectClosed(error: unknown): void;
      resultReceived: boolean;
      releaseReceived: boolean;
      muted?: boolean;
      onProgress?: (progress: TaskProgress) => void;
      resolveCost?: (cost: TaskCostSnapshot) => void;
      rejectCost?: (error: unknown) => void;
      costVersion?: TaskCostVersion;
      requestId?: string;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  const unavailable = () =>
    new TaskRemoteError(
      'TASK_TRANSPORT_CLOSED',
      'Shared task connection closed.',
    );
  const fail = (error: unknown) => {
    if (stopped) return;
    stopped = true;
    clearTimeout(handshake);
    readyReject(error);
    for (const pending of calls.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    calls.clear();
    for (const pending of tasks.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
      pending.rejectClosed(error);
      pending.rejectCost?.(error);
    }
    tasks.clear();
    socket.destroy();
  };
  const handshake = setTimeout(
    () =>
      fail(
        new TaskRemoteError(
          'TASK_TRANSPORT_TIMEOUT',
          'Task handshake timed out.',
        ),
      ),
    2000,
  );
  socket.once('connect', () =>
    writeTaskFrame(socket, { type: 'hello', version: 1, token }),
  );
  socket.on('error', (error) =>
    fail(new TaskRemoteError('TASK_TRANSPORT_CLOSED', error.message)),
  );
  socket.once('close', () => {
    fail(unavailable());
    closedResolve();
  });
  readTaskFrames(socket, (message) => {
    try {
      if (!ready) {
        if (message.type !== 'ready' || message.version !== 1)
          throw Error('Invalid task handshake');
        ready = true;
        costAvailable = Array.isArray(message.costObservation) ? message.costObservation : [];
        clearTimeout(handshake);
        readyResolve();
        return;
      }
      if (message.type === 'reply' && typeof message.call === 'string') {
        const pending = calls.get(message.call);
        if (!pending) throw Error('Unknown task call');
        if (message.error !== undefined) {
          const error = remoteError(message.error);
          clearTimeout(pending.timer);
          calls.delete(message.call);
          pending.reject(error);
        } else {
          // Install the result waiter synchronously, before the next frame in the same packet.
          pending.accept(message.value);
          clearTimeout(pending.timer);
          calls.delete(message.call);
        }
      } else if (
        message.type === 'progress' &&
        typeof message.id === 'string'
      ) {
        const pending = tasks.get(message.id);
        if (!pending) throw Error('Unknown task progress');
        const progress = message.progress;
        if (
          !progress ||
          typeof progress !== 'object' ||
          !('phase' in progress) ||
          typeof progress.phase !== 'string'
        )
          throw Error('Invalid task progress');
        if (!pending.muted && !pending.resultReceived) {
          try {
            pending.onProgress?.({ phase: progress.phase });
          } catch (error) {
            pending.muted = true;
            pending.reject(
              new TaskRemoteError('TASK_PROGRESS_CALLBACK', String(error)),
            );
            void cancel(message.id).catch(() => {});
          }
        }
      } else if (
        (message.type === 'result' || message.type === 'released') &&
        typeof message.id === 'string' &&
        typeof message.ok === 'boolean'
      ) {
        const pending = tasks.get(message.id);
        if (!pending) throw Error('Unknown task result');
        const error = message.ok ? undefined : remoteError(message.error);
        if (message.type === 'result') {
          if (Object.hasOwn(message, 'cost')) throw Error('Task cost must accompany release');
          if (pending.resultReceived) throw Error('Duplicate task result');
          pending.resultReceived = true;
          if (message.ok) pending.resolve(message.value);
          else pending.reject(error);
        } else {
          if (pending.releaseReceived)
            throw Error('Duplicate release confirmation');
          if (pending.resolveCost) pending.resolveCost(parseTaskCostSnapshot(message.cost, message.id, message.ok, pending.costVersion, pending.requestId));
          else if (Object.hasOwn(message, 'cost')) throw Error('Unsolicited task cost snapshot');
          pending.releaseReceived = true;
          if (message.ok) pending.confirmClosed();
          else pending.rejectClosed(error);
        }
        if (pending.resultReceived && pending.releaseReceived) {
          clearTimeout(pending.timer);
          tasks.delete(message.id);
        }
      } else throw Error('Invalid task response');
    } catch (error) {
      fail(new TaskRemoteError('TASK_TRANSPORT_PROTOCOL', String(error)));
    }
  });
  const call = <T>(
    type: string,
    fields: Record<string, unknown>,
    accept: (value: unknown) => T,
  ): Promise<T> => {
    if (stopped) return Promise.reject(unavailable());
    const id = String(++sequence);
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(
        () =>
          fail(
            new TaskRemoteError(
              'TASK_TRANSPORT_TIMEOUT',
              'Task acknowledgement timed out.',
            ),
          ),
        2000,
      );
      calls.set(id, {
        accept: (value) => resolve(accept(value)),
        reject,
        timer,
      });
      writeTaskFrame(socket, { type, call: id, ...fields });
    });
  };
  const cancel = (id: string) => {
    const pending = tasks.get(id);
    if (pending) pending.muted = true;
    return call('cancel', { id }, (value) => {
      if (
        !value ||
        typeof value !== 'object' ||
        !('cancelled' in value) ||
        typeof value.cancelled !== 'boolean'
      )
        throw Error('Invalid cancellation reply');
      return value.cancelled;
    });
  };
  await connected;
  return {
    closed,
    close: () => fail(unavailable()),
    cancel,
    ping: () =>
      call('ping', {}, (value) => {
        if (value !== 'pong') throw Error('Invalid ping reply');
      }),
    invalidate: (projectId, generation) =>
      call('invalidate', { projectId, generation }, (value) => {
        if (value !== null) throw Error('Invalid invalidation reply');
      }),
    submit: <T>(
      request: ScheduledRequest,
      payload: unknown,
      options?: TaskSubmitOptions,
    ) => {
      const selection = options?.costObservation;
      if (selection !== undefined && !isTaskCostVersion(selection))
        return Promise.reject(new TaskRemoteError('TASK_COST_SELECTION_INVALID', 'Unsupported task cost selection.'));
      if (selection && !costAvailable.includes(selection))
        return Promise.reject(new TaskRemoteError('TASK_COST_UNAVAILABLE', 'Service does not advertise task cost observation.'));
      const submittedAt = performance.now();
      return call('submit', { request, payload, ...(selection ? { costObservation: selection } : {}) }, (value) => {
        if (
          !value ||
          typeof value !== 'object' ||
          !('id' in value) ||
          typeof value.id !== 'string' ||
          tasks.has(value.id)
        )
          throw Error('Invalid task admission reply');
        const id = value.id;
        let confirmClosed!: () => void;
        let rejectClosed!: (error: unknown) => void;
        const closed = new Promise<void>((resolve, reject) => {
          confirmClosed = resolve;
          rejectClosed = reject;
        });
        void closed.catch(() => {});
        let resolveCost: ((cost: TaskCostSnapshot) => void) | undefined;
        let rejectCost: ((error: unknown) => void) | undefined;
        const cost = selection ? new Promise<TaskCostSnapshot>((resolve, reject) => { resolveCost = resolve; rejectCost = reject; }) : undefined;
        void cost?.catch(() => {});
        const result = new Promise<T>((resolve, reject) => {
          const timer = setTimeout(
            () =>
              fail(
                new TaskRemoteError(
                  'TASK_TRANSPORT_TIMEOUT',
                  'Task completion exceeded its deadline.',
                ),
              ),
            Math.max(
              1,
              request.timeoutMs + 2000 - (performance.now() - submittedAt),
            ),
          );
          tasks.set(id, {
            resolve: (result) => resolve(result as T),
            reject,
            confirmClosed,
            rejectClosed,
            resultReceived: false,
            releaseReceived: false,
            onProgress: options?.onProgress,
            resolveCost,
            rejectCost,
            costVersion: selection,
            requestId: selection ? request.requestId : undefined,
            timer,
          });
        });
        // A disconnect can arrive before the caller receives the handle; retain rejection for await.
        void result.catch(() => {});
        return { id, result, closed, cancel: () => cancel(id), ...(cost ? { cost } : {}) };
      });
    },
  };
}
