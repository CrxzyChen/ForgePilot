import { fork } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { discoverTaskService } from '../../studio/tasks/index.ts';
const send = (message) => {
  if (process.connected) process.send(message);
};
let client;
process.on('disconnect', () => client?.close());
process.once('message', async () => {
  try {
    client = await discoverTaskService({
      directory: process.argv[2],
      endpoint: (identity) =>
        process.platform === 'win32'
          ? `\\\\.\\pipe\\r9-discovery-${identity}`
          : join(tmpdir(), `r9-${identity.slice(0, 40)}.sock`),
      start: (connection) =>
        new Promise((resolve, reject) => {
          const child = fork('scripts/fixtures/r9-task-service-host.mjs', [], {
            stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
            windowsHide: true,
          });
          child.once('error', reject);
          child.once('spawn', () => {
            child.send(connection);
            resolve();
          });
          child.on('message', (message) => send(message));
          child.once('exit', (code) =>
            send({ type: 'service-exit', pid: child.pid, code }),
          );
          child.unref();
        }),
    });
    send({ type: 'connected' });
    process.on('message', async (message) => {
      if (message.type === 'run') {
        const task = await client.submit(
          {
            projectId: 'fixture',
            generation: 1,
            attempt: 1,
            requestId: 'identity',
            chain: 'model',
            priority: 'batch',
            timeoutMs: 1000,
          },
          message.payload,
        );
        send({ type: 'result', value: await task.result });
      } else if (message.type === 'close') {
        client.close();
        await client.closed;
        send({ type: 'closed' });
        if (process.connected) process.disconnect();
      }
    });
  } catch (error) {
    send({ type: 'failure', code: error.code, message: error.message });
    if (process.connected) process.disconnect();
  }
});
send({ type: 'ready' });
