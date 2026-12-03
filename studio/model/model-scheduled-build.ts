import { computeProjectId } from '../runtime-host/compute-identity.ts';
import { startSharedComputation } from '../workspace/compute-client.ts';
import { TaskLifecycleError, TaskRemoteError } from '../tasks/index.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import type { ModelBuildTask } from './model-build-executor.ts';
import type { ModelBuildArtifact } from './model-build.ts';

export function startScheduledModelBuild(
  source: string,
  options: {
    projectRoot: string;
    requestId: string;
    attempt: number;
    materialSources: ReadonlyMap<string, string>;
  },
): ModelBuildTask {
  const task = startSharedComputation<ModelBuildArtifact>(
    {
      projectId: computeProjectId(options.projectRoot),
      generation: 0,
      attempt: options.attempt,
      requestId: options.requestId,
      chain: 'model',
      priority: 'batch',
      timeoutMs: 15000,
    },
    { source, materialSources: [...options.materialSources] },
  );
  const completed = task.result.then(
    async (value) => {
      await task.closed;
      return value;
    },
    async (error) => {
      await task.closed;
      throw error;
    },
  );
  return {
    ...task,
    result: completed.catch((error: unknown) => {
      if (
        error instanceof TaskRemoteError ||
        error instanceof TaskLifecycleError
      ) {
        const details =
          error instanceof TaskRemoteError ? error.details : undefined;
        const path =
          details &&
          typeof details === 'object' &&
          'path' in details &&
          typeof details.path === 'string'
            ? details.path
            : '';
        const code =
          error.code === 'TASK_CANCELLED'
            ? 'MODEL_BUILD_CANCELLED'
            : error.code === 'TASK_TIMEOUT'
              ? 'MODEL_BUILD_TIMEOUT'
              : error.code === 'TASK_BUSY'
                ? 'MODEL_BUILD_BUSY'
                : error.code;
        throw new ModelDocumentError(code, path, error.message);
      }
      throw error;
    }),
  };
}
