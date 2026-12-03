import { isMainThread, Worker, workerData } from 'node:worker_threads';

const ISOLATE = 'engine-mcp-isolate/1';
/** These constrain the request VM, not native buffers or total process memory. */
const limits = Object.freeze({ maxYoungGenerationSizeMb: 8, maxOldGenerationSizeMb: 512, stackSizeMb: 4 });

if (isMainThread) {
  // Re-enter the same source/bundle URL. The service graph is initialized only
  // in the persistent request isolate; no alternate benchmark entry is needed.
  let worker: Worker | undefined;
  let failed = false;
  const stopInput = () => {
    if (worker?.stdin) process.stdin.unpipe(worker.stdin);
    process.stdin.pause();
  };
  const fail = (error: Error) => {
    if (failed) return;
    failed = true;
    process.exitCode = 1;
    stopInput();
    process.stderr.write(JSON.stringify({ code: 'MCP_CONTROL_ISOLATE_FAILED',
      operationStatus: 'MAY_HAVE_COMPLETED', retry: 'RECONCILE_FIRST',
      message: error.message }) + '\n');
  };
  try {
    worker = new Worker(new URL(import.meta.url), {
      argv: process.argv.slice(2), stdin: true,
      workerData: ISOLATE, resourceLimits: limits,
    });
    worker.once('error', fail);
    worker.once('exit', code => {
      stopInput();
      if (code !== 0) process.exitCode = code;
    });
    worker.stdin!.on('error', fail);
    process.stdin.once('error', error => {
      fail(error);
      worker!.stdin!.end();
    });
    // Raw ordered bytes and stream backpressure only. Protocol admission and
    // the asynchronous fd 1 output owner remain inside the unchanged service.
    process.stdin.pipe(worker.stdin!);
  } catch (error) {
    fail(error instanceof Error ? error : Error(String(error)));
  }
} else {
  if (workerData !== ISOLATE) throw Error('MCP_CONTROL_ISOLATE_IDENTITY');
  await import('./engine-mcp-service.ts');
}
