import { startPreviewProcess, type PreviewProcessOptions } from '../runtime-host/adapters/preview-process.ts';
import { ProjectError } from '../contracts/project.ts';
import type { AnimationQueryInput, buildAnimationQuery } from './animation-query-worker.ts';
import { parseAnimationTaskInput } from './animation-task-input.ts';
import { selectInstalledAuthoringProfile } from '../workspace/changesets/preview-capacity.ts';

/** Registered compute service only. Shared admission owns all execution slots. */
export function startAnimationQueryWorker(
  input: AnimationQueryInput,
  options: PreviewProcessOptions = {},
) {
  try {
    parseAnimationTaskInput(input);
  } catch (error) {
    return {
      result: Promise.reject<ReturnType<typeof buildAnimationQuery>>(error),
      closed: Promise.resolve(),
      cancel: () => {},
    };
  }
  const controller = new AbortController();
  const cancel = () => controller.abort();
  options.signal?.addEventListener('abort', cancel, { once: true });
  if (options.signal?.aborted) cancel();
  let task: ReturnType<typeof startQueryProcess> | undefined;
  const started = performance.now();
  const result = (async () => {
    const timeout = options.timeoutMs ?? 30000;
    if (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 60000)
      throw new ProjectError('ANIMATION_QUERY_INVALID', 'Invalid preview timeout.');
    const profile = await selectInstalledAuthoringProfile(input.projectRoot, controller.signal);
    controller.signal.throwIfAborted();
    const remaining = timeout - Math.ceil(performance.now() - started);
    if (remaining < 1) throw new ProjectError('ANIMATION_QUERY_TIMEOUT', 'Preview exceeded its time budget.');
    task = startQueryProcess(input, { ...options, signal: controller.signal, timeoutMs: remaining, processProfile: profile });
    return await task.result;
  })().catch(error => {
    if (controller.signal.aborted) throw new ProjectError('ANIMATION_QUERY_CANCELLED', 'Preview cancelled.');
    throw error;
  }).finally(async () => {
    await task?.closed;
    options.signal?.removeEventListener('abort', cancel);
  });
  return { result, closed: result.then(() => {}, () => {}), cancel };
}

function startQueryProcess(input: AnimationQueryInput, options: PreviewProcessOptions) {
  return startPreviewProcess<ReturnType<typeof buildAnimationQuery>>(input, {
    ...options,
    workerUrl: import.meta.url.endsWith('.ts')
      ? new URL('./animation-query-process.ts', import.meta.url)
      : new URL('../animation-query-worker/worker.js', import.meta.url),
    validInput: true,
    matches: (reply) =>
      reply?.kind === 'animation-query' &&
      reply.requestId === input.requestId &&
      reply.command === input.command,
    error: (suffix, message) =>
      new ProjectError('ANIMATION_QUERY_' + suffix, message),
    decodeError(reply) {
      const error = reply.error as
        { code?: string; message?: string; details?: unknown } | undefined;
      return typeof error?.code === 'string' &&
        typeof error.message === 'string'
        ? new ProjectError(error.code, error.message, error.details)
        : undefined;
    },
  });
}
