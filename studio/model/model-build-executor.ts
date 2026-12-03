import type { ModelDiagnostic } from '../contracts/commands/model-jobs.ts';
import { Worker } from 'node:worker_threads';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { MODEL_SOURCE_SAFETY_BYTES } from './model-recipe.ts';
import type { ModelBuildArtifact } from './model-build.ts';

export interface ModelBuildTask {
  result: Promise<ModelBuildArtifact>;
  closed: Promise<void>;
  cancel(): void;
}
let activeWorkers = 0;
export function modelBuildWorkerCount(): number {
  return activeWorkers;
}

/** Private worker transport; no source edits, authorization or resource publication. */
export function startModelBuild(
  source: string,
  options: {
    signal?: AbortSignal;
    onProgress?: (phase: 'building') => void;
    workerUrl?: URL;
    materialSources?: ReadonlyMap<string, string>;
  } = {},
): ModelBuildTask {
  const rejected = (code: string, message: string): ModelBuildTask => ({
    result: Promise.reject(new ModelDocumentError(code, '', message)),
    closed: Promise.resolve(),
    cancel() {},
  });
  if (options.signal?.aborted)
    return rejected('MODEL_BUILD_CANCELLED', 'Build cancelled before start.');
  if (
    source.length > MODEL_SOURCE_SAFETY_BYTES ||
    Buffer.byteLength(source) > MODEL_SOURCE_SAFETY_BYTES
  )
    return rejected('MODEL_SOURCE_BUDGET', 'Model source is too large.');
  if (
    options.materialSources &&
    [...options.materialSources.values()].reduce(
      (total, text) => total + Buffer.byteLength(text),
      0,
    ) > 16_000_000
  )
    return rejected(
      'MODEL_MATERIAL_BUDGET',
      'Material dependency budget exceeded.',
    );
  const workerUrl =
    options.workerUrl ??
    (import.meta.url.endsWith('.ts')
      ? new URL('./model-build-worker.ts', import.meta.url)
      : new URL('../model-worker/worker.js', import.meta.url));
  const shared = new SharedArrayBuffer(4),
    cancellation = new Int32Array(shared);
  let worker: Worker;
  try {
    worker = new Worker(workerUrl, {
      workerData: {
        source,
        cancel: shared,
        materialSources: options.materialSources,
      },
      resourceLimits: { maxOldGenerationSizeMb: 256, stackSizeMb: 8 },
    });
  } catch (error) {
    return rejected(
      'MODEL_WORKER_START_FAILED',
      error instanceof Error ? error.message : String(error),
    );
  }
  activeWorkers++;
  let confirmClosed!: () => void;
  let rejectClosed!: (error: unknown) => void;
  const closed = new Promise<void>((resolve, reject) => {
    confirmClosed = resolve;
    rejectClosed = reject;
  });
  void closed.catch(() => {});
  let settle: (
    error?: ModelDocumentError,
    artifact?: ModelBuildArtifact,
  ) => void;
  let terminating = false;
  let forceCancel: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    if (terminating) return;
    Atomics.store(cancellation, 0, 1);
    forceCancel ??= setTimeout(
      () =>
        settle(
          new ModelDocumentError(
            'MODEL_BUILD_CANCELLED',
            '',
            'Build cancelled.',
          ),
        ),
      500,
    );
  };
  const result = new Promise<ModelBuildArtifact>((resolve, reject) => {
    const timeout = setTimeout(
      () =>
        settle(
          new ModelDocumentError(
            'MODEL_BUILD_TIMEOUT',
            '',
            'Build worker exceeded its 15-second time budget.',
          ),
        ),
      15000,
    );
    settle = (error, artifact) => {
      if (terminating) return;
      terminating = true;
      clearTimeout(timeout);
      clearTimeout(forceCancel);
      options.signal?.removeEventListener('abort', cancel);
      void worker.terminate().then(
        () => {
          activeWorkers--;
          if (Atomics.load(cancellation, 0) !== 0)
            reject(
              new ModelDocumentError(
                'MODEL_BUILD_CANCELLED',
                '',
                'Build cancelled.',
              ),
            );
          else if (error) reject(error);
          else if (artifact) resolve(artifact);
          else
            reject(
              new ModelDocumentError(
                'MODEL_WORKER_PROTOCOL',
                '',
                'Worker returned no artifact.',
              ),
            );
          confirmClosed();
        },
        (terminationError: unknown) => {
          rejectClosed(terminationError);
          reject(
            new ModelDocumentError(
              'MODEL_WORKER_TERMINATION',
              '',
              String(terminationError),
            ),
          );
        },
      );
    };
    worker.on(
      'message',
      (message: {
        type: string;
        artifact?: ModelBuildArtifact;
        diagnostic?: ModelDiagnostic;
      }) => {
        if (terminating) return;
        if (message.type === 'progress') {
          try {
            options.onProgress?.('building');
          } catch {
            settle(
              new ModelDocumentError(
                'MODEL_PROGRESS_CALLBACK',
                '',
                'Build progress consumer failed.',
              ),
            );
          }
        } else if (message.type === 'result' && message.artifact)
          settle(undefined, message.artifact);
        else if (message.type === 'error' && message.diagnostic)
          settle(
            new ModelDocumentError(
              message.diagnostic.code,
              message.diagnostic.path,
              message.diagnostic.message,
            ),
          );
        else
          settle(
            new ModelDocumentError(
              'MODEL_WORKER_PROTOCOL',
              '',
              'Invalid build worker response.',
            ),
          );
      },
    );
    worker.on('error', (error) =>
      settle(new ModelDocumentError('MODEL_WORKER_FAILED', '', error.message)),
    );
    worker.on('exit', () => {
      if (!terminating)
        settle(
          new ModelDocumentError(
            'MODEL_WORKER_EXIT',
            '',
            'Build worker exited without a result.',
          ),
        );
    });
  });
  options.signal?.addEventListener('abort', cancel, { once: true });
  if (options.signal?.aborted) cancel();
  return { result, closed, cancel };
}
