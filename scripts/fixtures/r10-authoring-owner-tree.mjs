import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startWindowsComputeGuard } from '../../studio/runtime-host/compute-process-guard.ts';
import { runInstalledAuthoringTest } from '../../studio/capabilities/installed-authoring-test-host.ts';
import { NATIVE_HIERARCHY_TEST } from '../../studio/capabilities/installed-authoring-test-protocol.ts';

const file = fileURLToPath(import.meta.url);
const mode = process.argv[2];
if (mode === 'leaf') setInterval(() => {}, 1000);
else if (mode === 'blocked-worker') {
  const guard = await startWindowsComputeGuard(
    process.argv[3] === 'legacy' ? undefined : process.ppid,
  );
  const leaf = spawn(process.execPath, [file, 'leaf'], {
    windowsHide: true,
    stdio: 'ignore',
  });
  leaf.once('spawn', () => {
    process.send(
      { worker: process.pid, guard: guard.pid, leaf: leaf.pid },
      () => {
        // Deliberately prevent IPC disconnect handlers or JS timers from running.
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60000);
      },
    );
  });
} else if (mode === 'owner') {
  const worker = spawn(
    process.execPath,
    [file, 'blocked-worker', process.argv[3]],
    {
      windowsHide: true,
      // Isolate from inherited-console teardown; this tests Job ownership itself.
      detached: true,
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    },
  );
  worker.once('message', (tree) =>
    process.send({ owner: process.pid, ...tree }),
  );
  setInterval(() => {}, 1000);
} else if (mode === 'recipe-owner' || mode === 'recipe-retry') {
  try {
    const result = await runInstalledAuthoringTest(
      NATIVE_HIERARCHY_TEST,
      new AbortController().signal,
      (event) => process.send(event),
    );
    process.send({ type: 'completed', result }, () => {
      if (process.connected) process.disconnect();
    });
  } catch (error) {
    process.stderr.write(String(error));
    process.exitCode = 1;
  }
} else throw new Error('Unknown fixed owner fixture mode');
