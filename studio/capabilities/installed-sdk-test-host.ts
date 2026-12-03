import { Worker } from 'node:worker_threads';
import { ProjectError } from '../contracts/project.ts';
import { createInstalledTestScratch } from './installed-test-scratch.ts';
import type { testInstalledSdkContract } from './installed-sdk-contract-test.ts';
import type { testInstalledAdmissionContract } from './installed-admission-contract-test.ts';
import { NATIVE_ADMISSION_TEST, NATIVE_SDK_TEST } from './installed-capability-test-catalog.ts';

/** Compile/type checking is a cold isolated task, never Studio's input thread. */
export async function runInstalledSdkContractTest(
  signal: AbortSignal,
  recipe = NATIVE_SDK_TEST,
) {
  if (recipe !== NATIVE_SDK_TEST && recipe !== NATIVE_ADMISSION_TEST)
    throw new ProjectError('CAPABILITY_TEST_UNKNOWN', 'Unknown worker recipe.');
  signal.throwIfAborted();
  const scratch = createInstalledTestScratch();
  let worker: Worker | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: (() => void) | undefined;
  try {
    worker = new Worker(
      import.meta.url.endsWith('.ts')
        ? new URL('./installed-sdk-test-worker.ts', import.meta.url)
        : new URL('../capability-test-worker/worker.js', import.meta.url),
      {
        execArgv: [],
        workerData: { root: scratch.root, recipe },
        resourceLimits: {
          maxOldGenerationSizeMb: 384,
          maxYoungGenerationSizeMb: 16,
          stackSizeMb: 8,
        },
      },
    );
    return await new Promise<
      | ReturnType<typeof testInstalledSdkContract>
      | ReturnType<typeof testInstalledAdmissionContract>
    >((resolve, reject) => {
      worker!.once('message', resolve);
      worker!.once('error', reject);
      worker!.once('exit', (code) =>
        reject(
          new ProjectError(
            'SDK_CONTRACT_WORKER_EXIT',
            `Worker exited before a result (${code}).`,
          ),
        ),
      );
      timer = setTimeout(
        () =>
          reject(
            new ProjectError(
              'SDK_CONTRACT_TEST_TIMEOUT',
              'SDK contract test exceeded 60 seconds.',
            ),
          ),
        60000,
      );
      cancel = () =>
        reject(
          new ProjectError(
            'SDK_CONTRACT_TEST_CANCELLED',
            'SDK contract test cancelled.',
          ),
        );
      signal.addEventListener('abort', cancel, { once: true });
      if (signal.aborted) cancel();
    });
  } catch (error) {
    if (signal.aborted) throw error;
    return {
      version:
        recipe === NATIVE_SDK_TEST
          ? 'installed-sdk-contract-test-result/1'
          : 'installed-admission-contract-test-result/1',
      recipe,
      backend: 'game-runtime',
      status: 'failed',
      qualification: 'NOT_EVALUATED',
      cases: [],
      diagnostics: [
        {
          code:
            error instanceof ProjectError
              ? error.code
              : 'SDK_CONTRACT_WORKER_FAILED',
          severity: 'error',
          message: error instanceof Error ? error.message : String(error),
        },
      ],
    };
  } finally {
    if (timer) clearTimeout(timer);
    if (cancel) signal.removeEventListener('abort', cancel);
    if (worker) await worker.terminate();
    scratch.remove();
  }
}
