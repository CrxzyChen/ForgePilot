import { serveComputeService } from './compute-service.ts';
import { startWindowsComputeGuard } from '../runtime-host/compute-process-guard.ts';
import { recoverComputeScratch } from '../runtime-host/compute-scratch.ts';
import { isAbsolute } from 'node:path';
import { NativeCompileCacheOwner, type NativeCompileCachePort } from '../runtime-host/native-compile-cache.ts';

// Fixed process entry. Startup configuration arrives through the spawning host's private IPC.
process.once('message', async (input: unknown) => {
  if (
    !input ||
    typeof input !== 'object' ||
    !('endpoint' in input) ||
    typeof input.endpoint !== 'string' ||
    !('token' in input) ||
    typeof input.token !== 'string' ||
    !('storageDirectory' in input) ||
    typeof input.storageDirectory !== 'string' ||
    !isAbsolute(input.storageDirectory)
  ) {
    process.exitCode = 1;
    if (process.connected) process.disconnect();
    return;
  }
  try {
    if (process.platform === 'win32') await startWindowsComputeGuard();
    const endpoint = input.endpoint;
    const storageDirectory = input.storageDirectory;
    let cacheOwner: NativeCompileCacheOwner | undefined;
    const compileCache: NativeCompileCachePort = { lease: () => cacheOwner?.lease() };
    const service = await serveComputeService(
      {
        endpoint: input.endpoint,
        token: input.token,
      },
      {
        compileCache,
        async initialize() {
          const scratch = await recoverComputeScratch(
            endpoint,
            storageDirectory,
          );
          process.env.TMP =
            process.env.TEMP =
            process.env.TMPDIR =
              scratch.root;
          cacheOwner = await NativeCompileCacheOwner.open(endpoint, storageDirectory);
        },
      },
    );
    process.send?.({ type: 'ready', pid: process.pid });
    let idleAt = performance.now();
    const timer = setInterval(() => {
      if (service.connectionCount() || service.snapshot().length)
        idleAt = performance.now();
      else if (performance.now() - idleAt >= 5000) {
        clearInterval(timer);
        void service.close();
      }
    }, 250);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    process.send?.({
      type: 'unavailable',
      code: code ?? 'TASK_SERVICE_START',
      message: error instanceof Error ? error.message : String(error),
    });
    process.exitCode = code === 'EADDRINUSE' ? 0 : 1;
  }
  if (process.connected) process.disconnect();
});
