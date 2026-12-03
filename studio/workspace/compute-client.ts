import { launchComputeService } from './compute-service-launch.ts';
import { workspaceAsyncCostPhase } from './workspace-command-cost.ts';
import { workspaceTaskCostRequest } from './workspace-task-cost.ts';
import { createHash } from 'node:crypto';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  discoverTaskService,
  TaskLifecycleError,
  TaskRemoteError,
  TASK_BUDGET,
  isTaskCostVersion,
  type TaskClient,
  type TaskExecution,
  type ScheduledRequest,
  type RemoteScheduledTask,
  type TaskCostSnapshot,
  type TaskSubmitOptions,
} from '../tasks/index.ts';

const entry = import.meta.url.endsWith('.ts')
  ? new URL('./compute-service-host.ts', import.meta.url)
  : new URL('../compute-service/host.js', import.meta.url);
type Lease = { client: Promise<TaskClient>; references: number };
const connections = new Map<string, Lease>();
// Bound ownership before discovery can suspend submissions outside the shared
// scheduler. Its global two-running/sixteen-waiting policy remains authoritative.
let outstandingComputations = 0;

async function acquire() {
  const installation = createHash('sha256')
    .update(fileURLToPath(entry))
    .digest('hex')
    .slice(0, 24);
  const directory = process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY
    ? resolve(process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY)
    : join(homedir(), '.forgepilot', 'compute', installation);
  let lease = connections.get(directory);
  if (!lease) {
    lease = {
      references: 0,
      client: discoverTaskService({
        directory,
        endpoint: (identity) =>
          process.platform === 'win32'
            ? `\\\\.\\pipe\\forgepilot-tasks-${identity}`
            : join(tmpdir(), `forgepilot-tasks-${identity.slice(0, 40)}.sock`),
        start: (connection) => launchComputeService(entry, directory, connection),
      }),
    };
    connections.set(directory, lease);
  }
  const owned = lease;
  owned.references++;
  const release = async () => {
    owned.references--;
    if (owned.references === 0) {
      if (connections.get(directory) === owned) connections.delete(directory);
      try {
        (await owned.client).close();
      } catch {
        /* No connection was established. */
      }
    }
  };
  try {
    const client = await owned.client;
    void client.closed.then(() => {
      if (connections.get(directory) === owned) connections.delete(directory);
    });
    return { client, release };
  } catch (error) {
    await release();
    throw error;
  }
}

/** All application hosts use the same registered service; no fallback to in-process computation. */
export function startSharedComputation<T>(
  request: ScheduledRequest,
  payload: unknown,
  options?: TaskSubmitOptions,
): TaskExecution<T> & { cost?: Promise<TaskCostSnapshot> } {
  let selection = options?.costObservation;
  if (selection !== undefined && !isTaskCostVersion(selection)) {
    const result = Promise.reject<T>(new TaskLifecycleError('TASK_COST_SELECTION_INVALID', 'Unsupported task cost selection.'));
    void result.catch(() => {});
    return { result, closed: Promise.resolve(), cancel() {} };
  }
  const observation = request.chain === 'changeset' ? workspaceTaskCostRequest(request.requestId, selection) : undefined;
  selection ??= observation?.selection;
  if (outstandingComputations >= TASK_BUDGET.concurrency + TASK_BUDGET.waiting) {
    const error = new TaskLifecycleError('TASK_BUSY', 'Shared computation client capacity exhausted.');
    const result = Promise.reject<T>(
      error,
    );
    void result.catch(() => {});
    const cost = selection ? Promise.reject<TaskCostSnapshot>(error) : undefined;
    void cost?.catch(() => {});
    observation?.attach(cost);
    return { result, closed: Promise.resolve(), cancel() {}, ...(cost ? { cost } : {}) };
  }
  outstandingComputations++;
  let released = false;
  let resolveResult!: (value: T) => void,
    rejectResult!: (error: unknown) => void;
  let confirmClosed!: () => void, rejectClosed!: (error: unknown) => void;
  const result = new Promise<T>((resolve, reject) => {
    resolveResult = resolve;
    rejectResult = reject;
  });
  const closed = new Promise<void>((resolve, reject) => {
    confirmClosed = () => {
      if (!released) {
        released = true;
        outstandingComputations--;
      }
      resolve();
    };
    // An uncertain remote release must not make capacity look available.
    rejectClosed = reject;
  });
  void closed.catch(() => {});
  let resolveCost: ((snapshot: TaskCostSnapshot) => void) | undefined;
  let rejectCost: ((error: unknown) => void) | undefined;
  const cost = selection ? new Promise<TaskCostSnapshot>((resolve, reject) => { resolveCost = resolve; rejectCost = reject; }) : undefined;
  void cost?.catch(() => {});
  observation?.attach(cost);
  let cancelled = false,
    remote: RemoteScheduledTask<T> | undefined;
  const submittedAt = performance.now();
  void (async () => {
    let lease: Awaited<ReturnType<typeof acquire>> | undefined;
    let submitting = false;
    try {
      lease = await workspaceAsyncCostPhase('compute-service-discovery', acquire);
      if (cancelled) {
        rejectCost?.(new TaskLifecycleError('TASK_CANCELLED', 'Computation cancelled before admission.'));
        confirmClosed();
        return;
      }
      const timeoutMs = Math.floor(
        request.timeoutMs - (performance.now() - submittedAt),
      );
      if (timeoutMs < 1)
        throw new TaskLifecycleError(
          'TASK_TIMEOUT',
          'Computation deadline elapsed during service startup.',
        );
      submitting = true;
      const client = lease.client;
      remote = await workspaceAsyncCostPhase('compute-submit', () => client.submit<T>(
        { ...request, timeoutMs },
        payload,
        {
          ...(selection ? { costObservation: selection } : {}),
          onProgress: (progress) => {
            if (!cancelled) options?.onProgress?.(progress);
          },
        },
      ));
      const submitted = remote;
      if (selection) {
        if (!submitted.cost) throw new TaskLifecycleError('TASK_COST_UNAVAILABLE', 'Selected task cost was not admitted.');
        void submitted.cost.then(resolveCost, rejectCost);
      }
      void workspaceAsyncCostPhase('compute-result', () => submitted.result).then((value) => {
        if (!cancelled) resolveResult(value);
      }, rejectResult);
      if (cancelled) await remote.cancel();
      await workspaceAsyncCostPhase('compute-close', () => submitted.closed);
      confirmClosed();
    } catch (error) {
      rejectCost?.(error);
      rejectResult(error);
      if (
        remote ||
        (submitting &&
          error instanceof TaskRemoteError &&
          error.code.startsWith('TASK_TRANSPORT_'))
      )
        rejectClosed(error);
      else confirmClosed();
    } finally {
      const owned = lease;
      await (owned ? workspaceAsyncCostPhase('compute-service-release', () => owned.release()) : undefined);
    }
  })();
  return {
    result,
    closed,
    ...(cost ? { cost } : {}),
    cancel() {
      if (cancelled) return;
      cancelled = true;
      rejectResult(
        new TaskLifecycleError('TASK_CANCELLED', 'Computation cancelled.'),
      );
      if (remote) void remote.cancel().catch(() => {});
    },
  };
}
