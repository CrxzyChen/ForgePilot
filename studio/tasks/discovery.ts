import { createHash, randomUUID } from 'node:crypto';
import {
  link,
  lstat,
  mkdir,
  open,
  readFile,
  realpath,
  unlink,
} from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { connectTaskClient, TaskRemoteError, type TaskClient } from './client.ts';

export type TaskServiceConnection = { endpoint: string; token: string };

/** A complete token is published atomically; concurrent starters never rotate the winning secret. */
async function sharedToken(directory: string) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if ((await lstat(directory)).isSymbolicLink())
    throw new TaskRemoteError(
      'TASK_DISCOVERY_PATH',
      'Task service directory cannot be a symbolic link.',
    );
  const root = await realpath(directory);
  const path = join(root, 'task-service-v1.token');
  const temporary = join(root, `task-service-${randomUUID()}.tmp`);
  const handle = await open(temporary, 'wx', 0o600);
  try {
    try {
      await handle.writeFile(randomUUID() + randomUUID());
    } finally {
      await handle.close();
    }
    try {
      await link(temporary, path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  } finally {
    await unlink(temporary);
  }
  const stat = await lstat(path);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== 72)
    throw new TaskRemoteError(
      'TASK_DISCOVERY_INVALID',
      'Invalid task service token file.',
    );
  const token = await readFile(path, 'utf8');
  if (!/^[a-f0-9-]{72}$/.test(token))
    throw new TaskRemoteError(
      'TASK_DISCOVERY_INVALID',
      'Invalid task service token.',
    );
  const identity = createHash('sha256')
    .update(process.platform === 'win32' ? root.toLowerCase() : root)
    .digest('hex');
  return { identity, token };
}

/** Startup discovery only. A connected client's lost requests are never resubmitted here. */
export async function discoverTaskService(options: {
  directory: string;
  /** Host chooses an OS-exclusive local endpoint; never remove an endpoint owned by a live service. */
  endpoint(identity: string): string;
  /** Spawn the registered service entry; binding the endpoint elects one winner among concurrent starters. */
  start(connection: TaskServiceConnection): Promise<void>;
}): Promise<TaskClient> {
  const { identity, token } = await sharedToken(options.directory);
  const endpoint = options.endpoint(identity);
  try {
    return await connectTaskClient(endpoint, token);
  } catch (error) {
    if (
      !(error instanceof TaskRemoteError) ||
      !['TASK_TRANSPORT_CLOSED', 'TASK_TRANSPORT_TIMEOUT'].includes(error.code)
    )
      throw error;
  }
  let launchError: unknown;
  // A slow or failed child cannot strand callers indefinitely. Connection success is authoritative.
  void Promise.resolve()
    .then(() => options.start({ endpoint, token }))
    .catch((error) => {
      launchError = error;
    });
  const deadline = performance.now() + 5000;
  let lastError: unknown;
  while (performance.now() < deadline) {
    await delay(25);
    try {
      return await connectTaskClient(endpoint, token);
    } catch (error) {
      lastError = error;
    }
  }
  throw new TaskRemoteError(
    'TASK_SERVICE_UNAVAILABLE',
    'Shared task service did not become ready.',
    {
      cause: String(launchError ?? lastError),
    },
  );
}
