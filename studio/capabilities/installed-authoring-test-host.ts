import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createAuthoringTestScratch } from './authoring-test-scratch.ts';
import { authoringRecipeMode, type AuthoringTestProcessEvent } from './installed-authoring-test-protocol.ts';
import type { runAnimationParityScenario } from './animation-parity-scenario.ts';
import type { runCapabilityLifecycleScenario } from './capability-lifecycle-scenario.ts';
import type { runUiParityScenario } from './ui-parity-scenario.ts';
import type { runPrefabParityScenario } from './prefab-parity-scenario.ts';
import type { runAuthoringParityScenario } from './authoring-parity-scenario.ts';

type Result = {
  version: 'installed-authoring-test-result/1';
  recipe: string;
  backend: 'game-runtime';
  status: 'completed';
  qualification: 'NOT_EVALUATED';
  scenario:
    | Awaited<ReturnType<typeof runCapabilityLifecycleScenario>>
    | Awaited<ReturnType<typeof runAuthoringParityScenario>>
    | Awaited<ReturnType<typeof runPrefabParityScenario>>
    | Awaited<ReturnType<typeof runUiParityScenario>>
    | Awaited<ReturnType<typeof runAnimationParityScenario>>;
  diagnostics: [];
};

/** Fixed isolated host, no project executable or script arguments. */
export async function runInstalledAuthoringTest(
  recipe: string,
  signal: AbortSignal,
  observe?: (event: AuthoringTestProcessEvent) => void,
): Promise<Result> {
  authoringRecipeMode(recipe);
  signal.throwIfAborted();
  if (process.platform !== 'win32')
    throw new Error(
      'Authoring recipe process ownership currently requires Windows.',
    );
  const scratch = await createAuthoringTestScratch();
  if (signal.aborted) {
    await scratch.remove();
    signal.throwIfAborted();
  }
  let ownershipUpdates = Promise.resolve();
  let guardPid: number | undefined;
  let result: Result | undefined;
  let failure: Error | undefined;
  let stderr = '';
  let grace: ReturnType<typeof setTimeout> | undefined;
  const child = spawn(
    process.execPath,
    [
      '--max-old-space-size=384',
      fileURLToPath(
        import.meta.url.endsWith('.ts')
          ? new URL('./installed-authoring-test-worker.ts', import.meta.url)
          : new URL('../authoring-test/worker.js', import.meta.url),
      ),
    ],
    {
      cwd: scratch.root,
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      env: {
        NODE_ENV: 'production',
        SystemRoot: process.env.SystemRoot,
        WINDIR: process.env.WINDIR,
        PATH: join(process.env.SystemRoot ?? 'C:\\Windows', 'System32'),
        Path: join(process.env.SystemRoot ?? 'C:\\Windows', 'System32'),
        TEMP: scratch.root,
        TMP: scratch.root,
        TMPDIR: scratch.root,
        NODE_PATH: '',
        ELECTRON_RUN_AS_NODE: '1',
        AIGAME_COMPUTE_SERVICE_DIRECTORY: join(scratch.root, 'compute'),
      },
    },
  );
  const cancel = () => {
    if (child.connected) child.send({ type: 'cancel' }, () => {});
    grace ??= setTimeout(() => child.kill(), 5000);
  };
  const timer = setTimeout(() => {
    failure = new Error('Authoring recipe exceeded 120 seconds.');
    cancel();
  }, 120000);
  const closed = new Promise<number | null>((resolveClose) =>
    child.once('close', resolveClose),
  );
  child.on('error', (error) => {
    failure = error;
  });
  child.stderr!.on('data', (chunk: Buffer) => {
    stderr = (stderr + chunk.toString()).slice(-65536);
  });
  child.once('spawn', () => {
    ownershipUpdates = ownershipUpdates
      .then(() => scratch.recordWorker(child.pid!))
      .then(() => {
        observe?.({ type: 'spawned', pid: child.pid!, root: scratch.root });
        child.send({ type: 'run', recipe, root: scratch.root }, (error) => {
          if (error) {
            failure = error;
            cancel();
          }
        });
      })
      .catch((error) => {
        failure = error;
        cancel();
      });
  });
  child.on('message', (message: unknown) => {
    if (!message || typeof message !== 'object' || !('type' in message)) return;
    if (
      message.type === 'ready' &&
      'guardPid' in message &&
      Number.isSafeInteger(message.guardPid) &&
      Number(message.guardPid) > 0
    ) {
      guardPid = Number(message.guardPid);
      ownershipUpdates = ownershipUpdates
        .then(() => scratch.recordGuard(guardPid!))
        .then(() => {
          observe?.({ type: 'ready', pid: child.pid!, guardPid: guardPid! });
          if (signal.aborted || failure) cancel();
          else
            child.send({ type: 'execute' }, (error) => {
              if (error) {
                failure = error;
                cancel();
              }
            });
        })
        .catch((error) => {
          failure = error;
          cancel();
        });
    } else if (
      message.type === 'mcp-started' &&
      'pid' in message &&
      Number.isSafeInteger(message.pid)
    ) {
      observe?.({ type: 'mcp-started', pid: Number(message.pid) });
    } else if (message.type === 'result' && 'result' in message) {
      const received = message.result as Result;
      if (
        received.version !== 'installed-authoring-test-result/1' ||
        received.recipe !== recipe ||
        received.status !== 'completed'
      ) {
        failure = new Error('Invalid authoring recipe result.');
        cancel();
      } else result = received;
    } else if (message.type === 'failure' && 'message' in message)
      failure = new Error(String(message.message));
  });
  signal.addEventListener('abort', cancel, { once: true });
  if (signal.aborted) cancel();
  try {
    const code = await closed;
    signal.throwIfAborted();
    if (failure) throw failure;
    if (code !== 0 || !result)
      throw new Error(
        `Authoring recipe exited ${code} without a result: ${stderr}`,
      );
    return result;
  } finally {
    clearTimeout(timer);
    if (grace) clearTimeout(grace);
    signal.removeEventListener('abort', cancel);
    // The guard drops the sole Job handle before exiting: descendants are then terminated.
    if (guardPid) await waitForGuardExit(guardPid);
    await ownershipUpdates;
    await scratch.remove();
  }
}

/** Guard exit follows closure of its sole Job handle, including descendant termination. */
async function waitForGuardExit(pid: number) {
  const deadline = performance.now() + 5000;
  for (;;) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') return;
      throw error;
    }
    if (performance.now() >= deadline)
      throw new Error(
        'Authoring process guard has not exited; scratch retained.',
      );
    await delay(20);
  }
}
