import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startWindowsComputeGuard } from '../../studio/runtime-host/compute-process-guard.ts';
const file = fileURLToPath(import.meta.url);
if (process.argv[2] === '--leaf') {
  setInterval(() => {}, 1000);
} else if (process.argv[2] === '--branch') {
  const leaf = spawn(process.execPath, [file, '--leaf'], {
    windowsHide: true,
    stdio: 'ignore',
  });
  leaf.once('spawn', () => process.send({ leaf: leaf.pid }));
  setInterval(() => {}, 1000);
} else {
  const guard = await startWindowsComputeGuard();
  const branch = spawn(process.execPath, [file, '--branch'], {
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  });
  branch.once('message', ({ leaf }) =>
    process.send({
      parent: process.pid,
      guard: guard.pid,
      branch: branch.pid,
      leaf,
    }),
  );
  setInterval(() => {}, 1000);
}
