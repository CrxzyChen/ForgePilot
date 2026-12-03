import { rm } from 'node:fs/promises';
import { createScratch } from '../workspace-storage.mjs';
import { ProjectError } from '../../contracts/project.ts';
import { selectChangeSetPreviewProfile } from './preview-capacity.ts';
import { computeInstalledUiFontPath } from '../../runtime-host/compute-native-path.ts';
import type { PreviewWorkerCostSnapshot } from '../../runtime-host/adapters/preview-worker-cost.ts';
import {
  startPreviewProcess,
  PREVIEW_PROCESS_PROFILES,
  type PreviewProcessOptions,
} from '../../runtime-host/adapters/preview-process.ts';
import type {
  ChangeSetPreviewInput,
  ChangeSetPreviewOutput,
  ChangeSetApprovalInput,
  ChangeSetApprovalOutput,
  ChangeSetFileReviewWorkerInput,
  ChangeSetFileReviewWorkerOutput,
  ChangeSetResourceBytesInput,
  ChangeSetResourceBytesOutput,
  ChangeSetResourceModelImagesInput,
  ChangeSetResourceModelGeometryInput,
  ChangeSetResourceModelImagesOutput,
  ChangeSetResourceModelGeometryOutput,
} from './preview-protocol.ts';
/** Trusted host composition only; never part of a public proposal/task payload. */
export type ChangeSetWorkerOptions = PreviewProcessOptions & { uiFontPath?: string; taskTimeoutMs?: number };

export function startChangeSetPreviewWorker(
  input: ChangeSetPreviewInput,
  options: ChangeSetWorkerOptions = {},
) {
  return startChangeSetWorker<ChangeSetPreviewOutput>(
    input,
    options,
    (reply) =>
      reply?.kind === 'changeset-preview' &&
      reply.requestId === input.requestId &&
      reply.proposal?.status === 'awaitingApproval',
  );
}

export function startChangeSetFileReviewWorker(
  input: ChangeSetFileReviewWorkerInput,
  options: ChangeSetWorkerOptions = {},
) {
  return startChangeSetWorker<ChangeSetFileReviewWorkerOutput>(
    input,
    options,
    (reply) =>
      reply?.kind === 'changeset-file-review' &&
      reply.requestId === input.requestId &&
      reply.review?.id === input.review.id &&
      reply.review.proposalHash === input.review.proposalHash &&
      reply.review.path === input.review.path,
  );
}

export function startChangeSetApprovalWorker(
  input: ChangeSetApprovalInput,
  options: ChangeSetWorkerOptions = {},
) {
  return startChangeSetWorker<ChangeSetApprovalOutput>(input, options, reply =>
    reply?.kind === 'changeset-approval' && reply.requestId === input.requestId &&
    reply.prepared?.changeId === input.changeId &&
    reply.prepared.proposalHash === input.expectedProposalHash);
}

export function startChangeSetResourceBytesWorker(
  input: ChangeSetResourceBytesInput,
  options: ChangeSetWorkerOptions = {},
) {
  return startChangeSetWorker<ChangeSetResourceBytesOutput>(
    input,
    options,
    (reply) =>
      reply?.kind === 'changeset-resource-bytes' &&
      reply.requestId === input.requestId &&
      reply.review?.id === input.review.id &&
      reply.review.proposalHash === input.review.proposalHash &&
      reply.review.path === input.review.path,
  );
}

export function startChangeSetResourceModelImagesWorker(input: ChangeSetResourceModelImagesInput, options: ChangeSetWorkerOptions = {}) {
  return startChangeSetWorker<ChangeSetResourceModelImagesOutput>(input, options, reply => reply?.kind === input.kind && reply.requestId === input.requestId && reply.review?.id === input.review.id && reply.review.proposalHash === input.review.proposalHash && reply.review.path === input.review.path);
}
export function startChangeSetResourceModelGeometryWorker(input: ChangeSetResourceModelGeometryInput, options: ChangeSetWorkerOptions = {}) {
  return startChangeSetWorker<ChangeSetResourceModelGeometryOutput>(input, options, reply => reply?.kind === input.kind && reply.requestId === input.requestId && reply.review?.id === input.review.id && reply.review.proposalHash === input.review.proposalHash && reply.review.path === input.review.path);
}

function startChangeSetWorker<T>(
  input:
    | ChangeSetPreviewInput
    | ChangeSetApprovalInput
    | ChangeSetFileReviewWorkerInput
    | ChangeSetResourceBytesInput
    | ChangeSetResourceModelImagesInput
    | ChangeSetResourceModelGeometryInput,
  options: ChangeSetWorkerOptions,
  matches: (reply: T) => boolean,
) {
  const cancellation = new AbortController();
  let task: ReturnType<typeof startSelectedChangeSetWorker<T>> | undefined;
  let resolveCost: ((value: PreviewWorkerCostSnapshot) => void) | undefined;
  let rejectCost: ((reason: unknown) => void) | undefined;
  const workerCost = options.costObservation === undefined ? undefined : new Promise<PreviewWorkerCostSnapshot>((resolve, reject) => {
    resolveCost = resolve; rejectCost = reject;
  });
  void workerCost?.catch(() => {});
  const cancel = () => { cancellation.abort(); task?.cancel(); };
  options.signal?.addEventListener('abort', cancel, { once: true });
  if (options.signal?.aborted) cancel();
  const result = Promise.resolve().then(async () => {
    const profile = await selectChangeSetPreviewProfile(input, cancellation.signal);
    cancellation.signal.throwIfAborted();
    // Discovery consumes part of the shared deadline before dispatch. A smaller
    // remaining budget is valid; it never selects a larger process profile.
    if (options.taskTimeoutMs !== undefined && (!Number.isSafeInteger(options.taskTimeoutMs) || options.taskTimeoutMs < 1 || options.taskTimeoutMs > PREVIEW_PROCESS_PROFILES[profile].timeoutMs))
      throw new ProjectError('CHANGESET_PREVIEW_PROFILE_MISMATCH', 'Shared deadline does not match the admitted authoring profile.');
    task = startSelectedChangeSetWorker(input, { ...options, processProfile: profile,
      ...(options.taskTimeoutMs !== undefined ? { timeoutMs: Math.min(options.timeoutMs ?? options.taskTimeoutMs, options.taskTimeoutMs) } : {}),
    }, matches);
    if (workerCost) void task.workerCost!.then(resolveCost, rejectCost);
    return task.result;
  }).catch(error => {
    const failure = cancellation.signal.aborted
      ? new ProjectError('CHANGESET_PREVIEW_CANCELLED', 'Preview cancelled.') : error;
    rejectCost?.(failure); throw failure;
  }).finally(() => options.signal?.removeEventListener('abort', cancel));
  const closed = result.then(() => task?.closed, () => task?.closed).then(() => {});
  return { result, closed, cancel, ...(workerCost ? { workerCost } : {}) };
}

function startSelectedChangeSetWorker<T>(
  input: ChangeSetPreviewInput | ChangeSetApprovalInput | ChangeSetFileReviewWorkerInput |
    ChangeSetResourceBytesInput | ChangeSetResourceModelImagesInput | ChangeSetResourceModelGeometryInput,
  options: ChangeSetWorkerOptions,
  matches: (reply: T) => boolean,
) {
  // The parent owns cleanup because cancellation kills the worker before its finally.
  const previewDirectory = createScratch('preview', 'aigame-changeset-preview-');
  const task = startPreviewProcess<T>(
    { ...input, previewDirectory, uiFontPath: options.uiFontPath ?? computeInstalledUiFontPath() },
    {
      ...options,
      workerUrl: import.meta.url.endsWith('.ts')
        ? new URL('./preview-worker.ts', import.meta.url)
        : new URL('../changeset-preview-worker/worker.js', import.meta.url),
      validInput:
        typeof input.requestId === 'string' &&
        /^[a-zA-Z0-9_-]{1,128}$/.test(input.requestId),
      matches,
      error: (suffix, message, diagnostic) =>
        new ProjectError('CHANGESET_PREVIEW_' + suffix, message, diagnostic),
      decodeError(reply) {
        const error = reply.projectError as
          | { code?: string; message?: string; details?: unknown }
          | undefined;
        return typeof error?.code === 'string' &&
          typeof error.message === 'string'
          ? new ProjectError(error.code, error.message, error.details)
          : undefined;
      },
    },
  );
  const cleanup = task.closed.then(() =>
    rm(previewDirectory, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 50,
    }),
  );
  const result = task.result.finally(() => cleanup);
  const closed = result.then(
    () => cleanup,
    () => cleanup,
  );
  void closed.catch(() => {});
  return { cancel: task.cancel, result, closed,
    ...(task.workerCost ? { workerCost: task.workerCost } : {}) };
}
