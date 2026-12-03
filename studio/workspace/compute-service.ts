import {
  TaskCoordinator,
  TaskAdmissionError,
  TaskLifecycleError,
  serveTasks,
  TASK_COST_VERSION,
  TASK_WORKER_COST_VERSION,
  type TaskServiceConnection,
} from '../tasks/index.ts';
import { PREVIEW_WORKER_COST_VERSION } from '../contracts/preview-worker-cost.ts';
import {
  parseModelTaskPayload,
  executeModelTask,
} from '../model/model-task-adapter.ts';
import { commandError } from '../commands/command-result.ts';
import { parseAnimationTaskInput } from '../animation/animation-task-input.ts';
import { executeAnimationTask } from '../animation/animation-task-adapter.ts';
import { computeProjectId } from '../runtime-host/compute-identity.ts';
import { computeNativePath } from '../runtime-host/compute-native-path.ts';
import {
  parseChangeSetPreview,
  executeChangeSetPreview,
} from './changesets/preview-task.ts';

/** Composition root for registered computation adapters; no authoring writes or arbitrary code. */
export async function serveComputeService(
  connection: TaskServiceConnection,
  options: { worldRuntimePath?: string; initialize?: () => Promise<void>; compileCache?: import('../runtime-host/native-compile-cache.ts').NativeCompileCachePort } = {},
) {
  const coordinator = new TaskCoordinator();
  const worldRuntimePath =
    options.worldRuntimePath ?? computeNativePath('game-runtime');
  const transport = await serveTasks({
    ...connection,
    coordinator,
    costVersions: [TASK_COST_VERSION, TASK_WORKER_COST_VERSION],
    initialize: options.initialize,
    authorize(request, payload, costObservation) {
      if (costObservation === TASK_WORKER_COST_VERSION && request.chain !== 'changeset')
        throw new TaskLifecycleError('TASK_COST_UNAVAILABLE', 'Worker cost is available only for changeset preview tasks.');
      if (request.chain === 'changeset') {
        const input = parseChangeSetPreview(payload, worldRuntimePath);
        if (
          request.projectId !== computeProjectId(input.projectRoot) ||
          request.requestId !== input.requestId
        )
          throw new TaskLifecycleError(
            'TASK_INPUT',
            'Proposal task identity does not match its input.',
          );
        return;
      }
      if (request.chain === 'animation') {
        const input = parseAnimationTaskInput(payload);
        if (
          request.projectId !== computeProjectId(input.projectRoot) ||
          request.requestId !== input.requestId
        )
          throw new TaskLifecycleError(
            'TASK_INPUT',
            'Animation task identity does not match its input.',
          );
        return;
      }
      if (request.chain !== 'model')
        throw new TaskLifecycleError(
          'TASK_EXECUTOR_UNAVAILABLE',
          'This computation adapter is not registered.',
        );
      parseModelTaskPayload(payload);
    },
    execute(request, payload, costObservation) {
      if (request.chain === 'changeset')
        return executeChangeSetPreview(
          parseChangeSetPreview(payload, worldRuntimePath),
          options.compileCache,
          costObservation === TASK_WORKER_COST_VERSION ? PREVIEW_WORKER_COST_VERSION : undefined,
          request.timeoutMs,
        );
      if (request.chain === 'animation')
        return executeAnimationTask(parseAnimationTaskInput(payload));
      return executeModelTask(parseModelTaskPayload(payload));
    },
    error(error) {
      if (
        error instanceof TaskAdmissionError ||
        error instanceof TaskLifecycleError
      )
        return { code: error.code, message: error.message };
      return commandError(error);
    },
  });
  return {
    connectionCount: transport.connectionCount,
    snapshot: () => coordinator.snapshot(),
    async close() {
      coordinator.close();
      await transport.close();
    },
  };
}
