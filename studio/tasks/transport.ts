import { createServer, type Socket } from 'node:net';
import { timingSafeEqual } from 'node:crypto';
import { TASK_COST_VERSION, isTaskCostVersion, type TaskCostVersion } from './task-cost.ts';
import type { ScheduledRequest, TaskCoordinator, TaskExecution, ScheduledTask } from './coordinator.ts';

type Message = Record<string, unknown>;
// Existing model inputs permit 16 MB source + 16 MB dependencies, with JSON escaping.
const MAX_FRAME = 64 * 1024 * 1024;

/** Private local transport; framing is bounded before any task is admitted. */
export function readTaskFrames(
  socket: Socket,
  receive: (message: Message) => void,
) {
  let buffer = '';
  socket.setEncoding('utf8');
  socket.on('data', (chunk: string) => {
    buffer += chunk;
    if (Buffer.byteLength(buffer) > MAX_FRAME) {
      socket.destroy();
      return;
    }
    for (;;) {
      const end = buffer.indexOf('\n');
      if (end < 0) break;
      const frame = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      try {
        const value: unknown = JSON.parse(frame);
        if (!value || typeof value !== 'object' || Array.isArray(value))
          throw Error('Invalid task frame');
        receive(value as Message);
      } catch {
        socket.destroy();
        return;
      }
      if (socket.destroyed) return;
    }
  });
}

export function writeTaskFrame(socket: Socket, message: Message) {
  let frame: string;
  try {
    // Numeric DTOs must survive transport exactly; JSON's default serializer erases -0.
    frame =
      JSON.stringify(message, (_key, value: unknown) =>
        typeof value === 'number' && Object.is(value, -0)
          ? (
              JSON as typeof JSON & { rawJSON(source: string): unknown }
            ).rawJSON('-0')
          : value,
      ) + '\n';
  } catch {
    socket.destroy();
    return;
  }
  if (
    Buffer.byteLength(frame) > MAX_FRAME ||
    socket.writableLength + Buffer.byteLength(frame) > MAX_FRAME
  ) {
    socket.destroy();
    return;
  }
  if (!socket.destroyed) socket.write(frame);
}

function matchesToken(actual: unknown, expected: string) {
  if (typeof actual !== 'string') return false;
  const left = Buffer.from(actual),
    right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export type TaskWireError = {
  code: string;
  message: string;
  details?: unknown;
};
export async function serveTasks(options: {
  endpoint: string;
  token: string;
  coordinator: TaskCoordinator;
  costVersions?: readonly TaskCostVersion[];
  /** Runs after exclusive endpoint binding, while accepted sockets remain paused. */
  initialize?(): Promise<void>;
  /** Host resolves registered adapters and validates project authority; never evaluates client code. */
  authorize(request: ScheduledRequest, payload: unknown, costObservation?: TaskCostVersion): void;
  execute(request: ScheduledRequest, payload: unknown, costObservation?: TaskCostVersion): TaskExecution<unknown>;
  error(error: unknown): TaskWireError;
}) {
  if (options.token.length < 32)
    throw Error('Task transport token must contain at least 32 characters.');
  const sockets = new Set<Socket>();
  let releaseStartup!: () => void;
  const startup = new Promise<void>((resolve) => {
    releaseStartup = resolve;
  });
  const server = createServer({ pauseOnConnect: true }, (socket) => {
    sockets.add(socket);
    let owner: ReturnType<TaskCoordinator['openOwner']> | undefined;
    const tasks = new Map<string, ScheduledTask<unknown>>();
    const authTimer = setTimeout(() => socket.destroy(), 2000);
    socket.on('error', () => socket.destroy());
    socket.once('close', () => {
      clearTimeout(authTimer);
      owner?.close();
      sockets.delete(socket);
    });
    readTaskFrames(socket, (message) => {
      if (!owner) {
        if (
          message.type !== 'hello' ||
          message.version !== 1 ||
          !matchesToken(message.token, options.token)
        ) {
          socket.destroy();
          return;
        }
        owner = options.coordinator.openOwner();
        clearTimeout(authTimer);
        writeTaskFrame(socket, { type: 'ready', version: 1, costObservation: options.costVersions ?? [TASK_COST_VERSION] });
        return;
      }
      const call = message.call;
      if (typeof call !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(call)) {
        socket.destroy();
        return;
      }
      try {
        if (message.type === 'submit') {
          if (message.costObservation !== undefined && !isTaskCostVersion(message.costObservation))
            throw Object.assign(new Error('Unsupported task cost selection.'), { code: 'TASK_COST_SELECTION_INVALID' });
          const selection = message.costObservation as TaskCostVersion | undefined;
          if (selection && !(options.costVersions ?? [TASK_COST_VERSION]).includes(selection))
            throw Object.assign(new Error('Task cost version is unavailable.'), { code: 'TASK_COST_UNAVAILABLE' });
          if (
            !message.request ||
            typeof message.request !== 'object' ||
            Array.isArray(message.request)
          )
            throw Error('Invalid task request');
          const request = message.request as ScheduledRequest;
          const allowed = [
            'projectId',
            'generation',
            'attempt',
            'requestId',
            'chain',
            'priority',
            'timeoutMs',
            'orderedStream',
          ];
          if (Object.keys(request).some((key) => !allowed.includes(key)))
            throw Error('Unknown task identity field');
          options.authorize(request, message.payload, selection);
          const task: ScheduledTask<unknown> = owner.submit(
            request,
            () => options.execute(request, message.payload, selection),
            (progress) =>
              writeTaskFrame(socket, {
                type: 'progress',
                id: task.id,
                progress,
              }),
            selection,
          );
          tasks.set(task.id, task);
          writeTaskFrame(socket, {
            type: 'reply',
            call,
            value: { id: task.id },
          });
          void task.result.then(
            (value) => {
              tasks.delete(task.id);
              writeTaskFrame(socket, {
                type: 'result',
                id: task.id,
                ok: true,
                value,
              });
            },
            (error) => {
              tasks.delete(task.id);
              writeTaskFrame(socket, {
                type: 'result',
                id: task.id,
                ok: false,
                error: options.error(error),
              });
            },
          );
          void task.closed.then(
            () =>
              writeTaskFrame(socket, {
                type: 'released',
                id: task.id,
                ok: true,
                ...(task.costSnapshot ? { cost: task.costSnapshot() } : {}),
              }),
            (error) =>
              writeTaskFrame(socket, {
                type: 'released',
                id: task.id,
                ok: false,
                error: options.error(error),
                ...(task.costSnapshot ? { cost: task.costSnapshot() } : {}),
              }),
          );
        } else if (message.type === 'cancel') {
          const task =
            typeof message.id === 'string' ? tasks.get(message.id) : undefined;
          task?.cancel();
          writeTaskFrame(socket, {
            type: 'reply',
            call,
            value: { cancelled: !!task },
          });
        } else if (message.type === 'invalidate') {
          if (
            typeof message.projectId !== 'string' ||
            !Number.isSafeInteger(message.generation) ||
            (message.generation as number) < 0
          )
            throw Error('Invalid task generation');
          owner.invalidate(message.projectId, message.generation as number);
          writeTaskFrame(socket, { type: 'reply', call, value: null });
        } else if (message.type === 'ping') {
          writeTaskFrame(socket, { type: 'reply', call, value: 'pong' });
        } else throw Error('Unknown task transport operation');
      } catch (error) {
        writeTaskFrame(socket, {
          type: 'reply',
          call,
          error: options.error(error),
        });
      }
    });
    socket.pause();
    void startup.then(() => {
      if (!socket.destroyed) socket.resume();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.endpoint, () => {
      server.off('error', reject);
      resolve();
    });
  });
  try {
    await options.initialize?.();
  } catch (error) {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    releaseStartup();
    throw error;
  }
  releaseStartup();
  return {
    connectionCount: () => sockets.size,
    close: () =>
      new Promise<void>((resolve, reject) => {
        for (const socket of sockets) socket.destroy();
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
