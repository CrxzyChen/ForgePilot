import { parentPort, workerData } from 'node:worker_threads';
import { buildModelArtifact } from './model-build.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

const input = workerData as {
  source: string;
  cancel: SharedArrayBuffer;
  materialSources?: Map<string, string>;
};
const cancel = new Int32Array(input.cancel);
try {
  parentPort?.postMessage({ type: 'progress', phase: 'building' });
  const artifact = buildModelArtifact(input.source, {
    materialSources: input.materialSources,
    shouldCancel: () => Atomics.load(cancel, 0) !== 0,
  });
  if (Atomics.load(cancel, 0) !== 0)
    throw new ModelDocumentError(
      'MODEL_BUILD_CANCELLED',
      '',
      'Build cancelled.',
    );
  parentPort?.postMessage({ type: 'result', artifact });
} catch (error) {
  parentPort?.postMessage({
    type: 'error',
    diagnostic:
      error instanceof ModelDocumentError
        ? error.diagnostic
        : {
            code: 'MODEL_WORKER_FAILED',
            path: '',
            message: error instanceof Error ? error.message : String(error),
          },
  });
}
