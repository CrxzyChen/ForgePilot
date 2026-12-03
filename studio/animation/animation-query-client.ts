import type { AnimationQueryInput, buildAnimationQuery } from './animation-query-worker.ts';
import type { PreviewProcessOptions } from '../runtime-host/adapters/preview-process.ts';
import { parseAnimationTaskInput } from './animation-task-input.ts';
import { startSharedComputation } from '../workspace/compute-client.ts';
import { computeProjectId } from '../runtime-host/compute-identity.ts';
import { TaskLifecycleError, TaskRemoteError } from '../tasks/index.ts';
import { ProjectError } from '../contracts/project.ts';
import { AnimationSourceError, type AnimationDiagnostic } from '../contracts/animation-source.ts';
/** Public asynchronous animation computation entry; admission belongs to the shared service. */
export function startAnimationQuery(
  input: AnimationQueryInput,
  options: PreviewProcessOptions = {},
) {
  const rejected = (error: unknown) => ({
    result: Promise.reject<ReturnType<typeof buildAnimationQuery>>(error),
    closed: Promise.resolve(),
    cancel() {},
  });
  try {
    parseAnimationTaskInput(input);
  } catch (error) {
    return rejected(error);
  }
  const timeoutMs = options.timeoutMs ?? 30000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000)
    return rejected(
      new ProjectError(
        'ANIMATION_QUERY_INVALID',
        'Invalid shared query execution options.',
      ),
    );
  if (options.signal?.aborted)
    return rejected(
      new ProjectError(
        'ANIMATION_QUERY_CANCELLED',
        'Preview cancelled before start.',
      ),
    );
  const task = startSharedComputation<ReturnType<typeof buildAnimationQuery>>(
    {
      projectId: computeProjectId(input.projectRoot),
      generation: 0,
      attempt: 1,
      requestId: input.requestId,
      chain: 'animation',
      priority: 'interactive',
      timeoutMs,
    },
    input,
    {
      onProgress: (progress) => {
        if (progress.phase === 'reading' || progress.phase === 'building')
          options.onProgress?.(progress.phase);
      },
    },
  );
  const cancel = () => task.cancel();
  options.signal?.addEventListener('abort', cancel, { once: true });
  if (options.signal?.aborted) cancel();
  const result = task.result
    .then(
      async (value) => {
        await task.closed;
        return value;
      },
      async (error) => {
        await task.closed;
        if (error instanceof TaskRemoteError && Array.isArray(error.details))
          throw new AnimationSourceError(
            error.details as AnimationDiagnostic[],
          );
        if (
          error instanceof TaskRemoteError ||
          error instanceof TaskLifecycleError
        ) {
          const code =
            error.code === 'TASK_CANCELLED'
              ? 'ANIMATION_QUERY_CANCELLED'
              : error.code === 'TASK_TIMEOUT'
                ? 'ANIMATION_QUERY_TIMEOUT'
                : error.code === 'TASK_BUSY'
                  ? 'ANIMATION_QUERY_BUSY'
                  : error.code === 'TASK_PROGRESS_CALLBACK'
                    ? 'ANIMATION_QUERY_CALLBACK_FAILED'
                    : error.code;
          throw new ProjectError(
            code,
            code === 'ANIMATION_QUERY_TIMEOUT'
              ? 'Preview exceeded its time budget.'
              : error.message,
            error instanceof TaskRemoteError ? error.details : undefined,
          );
        }
        throw error;
      },
    )
    .finally(() => options.signal?.removeEventListener('abort', cancel));
  const closed = result.then(
    () => task.closed,
    () => task.closed,
  );
  return { result, closed, cancel };
}
