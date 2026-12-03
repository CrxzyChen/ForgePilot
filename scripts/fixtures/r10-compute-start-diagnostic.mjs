import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { appendFileSync, openSync, closeSync } from 'node:fs';
import { join } from 'node:path';

// Diagnostic preload only. Observe production cold-start children without
// keeping their spawning process alive or changing the registered entry point.
const spawn = childProcess.spawn;
childProcess.spawn = function (command, args, options) {
  if (
    !args?.some(
      (arg) =>
        typeof arg === 'string' && arg.endsWith('compute-service-host.ts'),
    )
  )
    return spawn.call(this, command, args, options);
  const path = join(
    process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY,
    `starter-${process.pid}.jsonl`,
  );
  const stderr = openSync(path + '.stderr', 'a');
  let child;
  try {
    child = spawn.call(this, command, args, {
      ...options,
      stdio: ['ignore', 'ignore', stderr, 'ipc'],
    });
  } finally {
    closeSync(stderr);
  }
  const record = (event) =>
    appendFileSync(
      path,
      JSON.stringify({
        time: Date.now(),
        starter: process.pid,
        service: child.pid,
        ...event,
      }) + '\n',
    );
  record({ event: 'spawn' });
  child.on('message', (message) => record({ event: 'message', message }));
  child.on('exit', (code, signal) => record({ event: 'exit', code, signal }));
  return child;
};
syncBuiltinESMExports();
