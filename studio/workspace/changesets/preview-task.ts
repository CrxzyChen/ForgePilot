import { dirname, isAbsolute, join, resolve } from 'node:path';
import { ProjectError } from '../../contracts/project.ts';
import { startSharedComputation } from '../compute-client.ts';
import { computeProjectId } from '../../runtime-host/compute-identity.ts';
import { startChangeSetPreviewWorker } from './preview-executor.ts';
import type { ChangeSetPreviewInput, ChangeSetPreviewOutput } from './preview-protocol.ts';
import type { TaskProgress } from '../../tasks/index.ts';
import type { PREVIEW_WORKER_COST_VERSION } from '../../contracts/preview-worker-cost.ts';
import { assertChangeSetProposalBudget } from './proposal-admission.ts';
import { PREVIEW_PROCESS_PROFILES } from '../../runtime-host/adapters/preview-process.ts';
import { selectChangeSetPreviewProfile } from './preview-capacity.ts';

const normalized = (path: string) =>
  process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);
export function parseChangeSetPreview(
  value: unknown,
  worldRuntimePath: string,
): ChangeSetPreviewInput {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new ProjectError('CHANGESET_PREVIEW_INPUT', 'Invalid proposal task.');
  const input = value as Record<string, unknown>;
  const suffix = process.platform === 'win32' ? '.exe' : '';
  if (
    Object.keys(input).some(
      (key) =>
        ![
          'kind',
          'projectRoot',
          'kernelCliPath',
          'inspectorExecutable',
          'requestId',
          'proposal',
          'inverse',
        ].includes(key),
    ) ||
    input.kind !== 'changeset-preview' ||
    (input.inverse !== undefined && typeof input.inverse !== 'boolean') ||
    typeof input.projectRoot !== 'string' ||
    !isAbsolute(input.projectRoot) ||
    typeof input.requestId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(input.requestId) ||
    typeof input.kernelCliPath !== 'string' ||
    normalized(input.kernelCliPath) !==
      normalized(join(dirname(worldRuntimePath), `kernelctl${suffix}`)) ||
    typeof input.inspectorExecutable !== 'string' ||
    normalized(input.inspectorExecutable) !==
      normalized(join(dirname(worldRuntimePath), `ai-game-player${suffix}`)) ||
    !input.proposal ||
    typeof input.proposal !== 'object' ||
    Array.isArray(input.proposal)
  )
    throw new ProjectError(
      'CHANGESET_PREVIEW_INPUT',
      'Proposal task must use structured inputs and installed executables.',
    );
  assertChangeSetProposalBudget(
    (input as ChangeSetPreviewInput).proposal,
  );
  return input as ChangeSetPreviewInput;
}

export function executeChangeSetPreview(input: ChangeSetPreviewInput, compileCache?: import('../../runtime-host/native-compile-cache.ts').NativeCompileCachePort, costObservation?: typeof PREVIEW_WORKER_COST_VERSION, taskTimeoutMs?: number) {
  const listeners = new Set<(progress: TaskProgress) => void>();
  const task = startChangeSetPreviewWorker(input, {
    compileCache,
    ...(taskTimeoutMs !== undefined ? { taskTimeoutMs } : {}),
    ...(costObservation ? { costObservation } : {}),
    onProgress(phase) {
      for (const listener of listeners) listener({ phase });
    },
  });
  return {
    ...task,
    subscribeProgress(listener: (progress: TaskProgress) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function startChangeSetPreview(
  input: ChangeSetPreviewInput,
  options: {
    signal?: AbortSignal;
    onProgress?: (phase: 'reading' | 'building') => void;
  } = {},
) {
  assertChangeSetProposalBudget(input.proposal);
  const cancellation = new AbortController();
  let task: ReturnType<typeof startSharedComputation<ChangeSetPreviewOutput>> | undefined;
  const cancel = () => { cancellation.abort(); task?.cancel(); };
  options.signal?.addEventListener('abort', cancel, { once: true });
  if (options.signal?.aborted) cancel();
  const result = Promise.resolve().then(async () => {
    const profile = await selectChangeSetPreviewProfile(input, cancellation.signal);
    cancellation.signal.throwIfAborted();
    task = startSharedComputation<ChangeSetPreviewOutput>({
      projectId: computeProjectId(input.projectRoot),
      generation: 0,
      attempt: 1,
      requestId: input.requestId,
      chain: 'changeset',
      priority: 'batch',
      timeoutMs: PREVIEW_PROCESS_PROFILES[profile].timeoutMs,
    },
    input,
    {
      onProgress(progress) {
        if (
          !options.signal?.aborted &&
          (progress.phase === 'reading' || progress.phase === 'building')
        )
          options.onProgress?.(progress.phase);
      },
    },
    );
    return task.result;
  })
    .catch((reason) => {
      const error = reason as {
        code?: string;
        message?: string;
        details?: unknown;
      };
      throw new ProjectError(
        cancellation.signal.aborted || error.code === 'TASK_CANCELLED'
          ? 'CHANGESET_PREVIEW_CANCELLED'
          : error.code === 'TASK_TIMEOUT'
            ? 'CHANGESET_PREVIEW_TIMEOUT'
            : (error.code ?? 'CHANGESET_PREVIEW_FAILED'),
        error.message ?? String(reason),
        error.details,
      );
    })
    .finally(async () => {
      try {
        await task?.closed;
      } finally {
        options.signal?.removeEventListener('abort', cancel);
      }
    });
  return { result, closed: result.then(() => {}, () => {}), cancel };
}
