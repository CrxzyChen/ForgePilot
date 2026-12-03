import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TaskRemoteError, type TaskServiceConnection } from '../tasks/index.ts';

/** Start the trusted service entry and observe its private startup handshake. */
export function launchComputeService(
  entry: URL,
  storageDirectory: string,
  connection: TaskServiceConnection,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(entry)], {
      windowsHide: true,
      // Shared service must survive its first Studio/MCP client exiting.
      detached: true,
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      env: {
        SystemRoot: process.env.SystemRoot,
        WINDIR: process.env.WINDIR,
        TMP: process.env.TMP,
        TEMP: process.env.TEMP,
        TMPDIR: process.env.TMPDIR,
        NODE_ENV: 'production',
        ELECTRON_RUN_AS_NODE: '1',
      },
    });
    let settled = false;
    const failure = (code: string, message: string) =>
      new TaskRemoteError(
        code,
        `Shared task service startup failed (${code}): ${message
          .split(connection.token)
          .join('[redacted]')
          .slice(0, 2048)}`,
      );
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.off('spawn', onSpawn);
      child.off('message', onMessage);
      child.off('error', onError);
      child.off('exit', onExit);
      child.off('disconnect', onDisconnect);
      if (child.connected) child.disconnect();
      child.unref();
      if (error) reject(error);
      else resolve();
    };
    const onError = (error: NodeJS.ErrnoException) =>
      finish(failure(error.code ?? 'TASK_SERVICE_START', error.message));
    const onExit = (code: number | null, signal: NodeJS.Signals | null) =>
      finish(
        failure(
          'TASK_SERVICE_EXITED',
          `Service exited before readiness (code=${code}, signal=${signal}).`,
        ),
      );
    const onDisconnect = () =>
      finish(
        failure(
          'TASK_SERVICE_DISCONNECTED',
          'Startup IPC closed before readiness.',
        ),
      );
    const onMessage = (message: unknown) => {
      if (!message || typeof message !== 'object' || !('type' in message))
        return;
      if (
        message.type === 'ready' &&
        'pid' in message &&
        message.pid === child.pid
      ) {
        finish();
      } else if (message.type === 'unavailable') {
        const code =
          'code' in message &&
          typeof message.code === 'string' &&
          /^[A-Z0-9_]{1,64}$/.test(message.code)
            ? message.code
            : 'TASK_SERVICE_START';
        finish(
          failure(
            code,
            'message' in message && typeof message.message === 'string'
              ? message.message
              : 'Service rejected startup.',
          ),
        );
      }
    };
    const onSpawn = () => {
      child.send({ ...connection, storageDirectory }, (error) => {
        if (error) onError(error);
      });
      child.unref();
    };
    // Discovery still prefers an authenticated connection to any elected winner.
    // Keep the private starter bounded too, including a child which never replies.
    const timer = setTimeout(
      () =>
        finish(
          failure('TASK_SERVICE_START_TIMEOUT', 'Startup handshake timed out.'),
        ),
      4500,
    );
    child.once('error', onError);
    child.once('spawn', onSpawn);
    child.on('message', onMessage);
    child.once('exit', onExit);
    child.once('disconnect', onDisconnect);
  });
}
