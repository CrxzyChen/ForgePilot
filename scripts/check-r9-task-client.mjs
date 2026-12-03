import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { randomUUID, createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { connectTaskClient, TaskCoordinator, serveTasks } from '../studio/tasks/index.ts';
import { readTaskFrames, writeTaskFrame } from '../studio/tasks/transport.ts';

const output = mkdtempSync(resolve('artifacts/r9-task-client-'));
const endpoint = () =>
  process.platform === 'win32'
    ? `\\\\.\\pipe\\r9-client-${randomUUID()}`
    : join(tmpdir(), `r9-${randomUUID()}.sock`);
const token = randomUUID(),
  address = endpoint(),
  checks = [];
const request = {
  projectId: 'project',
  generation: 1,
  attempt: 1,
  requestId: 'query',
  chain: 'model',
  priority: 'interactive',
  timeoutMs: 1000,
};
const coordinator = new TaskCoordinator();
let executions = 0;
const service = await serveTasks({
  endpoint: address,
  token,
  coordinator,
  authorize() {},
  execute(_request, payload) {
    executions++;
    return {
      result:
        payload === 'error'
          ? Promise.reject(
              Object.assign(Error('diagnostic'), {
                code: 'MODEL_DIAGNOSTIC',
                details: { path: '/mesh' },
              }),
            )
          : Promise.resolve(payload),
      closed: Promise.resolve(),
      cancel() {},
    };
  },
  error: (error) => ({
    code: error.code ?? 'TASK_FAILED',
    message: error.message,
    details: error.details,
  }),
});
try {
  await assert.rejects(connectTaskClient(address, 'wrong-token'), {
    code: 'TASK_TRANSPORT_CLOSED',
  });
  assert.equal(executions, 0);
  const client = await connectTaskClient(address, token);
  try {
    for (let i = 0; i < 20; i++) {
      const task = await client.submit(request, { sample: i });
      assert.deepEqual(await task.result, { sample: i });
    }
    const numeric = await client.submit(request, {
      negativeZero: -0,
      positiveZero: 0,
    });
    const numericResult = await numeric.result;
    assert(Object.is(numericResult.negativeZero, -0));
    assert(Object.is(numericResult.positiveZero, 0));
    const failed = await client.submit(request, 'error');
    await assert.rejects(
      failed.result,
      (error) =>
        error.code === 'MODEL_DIAGNOSTIC' && error.details.path === '/mesh',
    );
    await client.ping();
    await client.invalidate('project', 1);
    checks.push(
      'public client receives immediate task results and preserves structured error details',
    );
  } finally {
    client.close();
    await client.closed;
  }
  await assert.rejects(client.ping(), { code: 'TASK_TRANSPORT_CLOSED' });
  checks.push(
    'bad credentials create no execution; closed client rejects new work without replay',
  );
} finally {
  await service.close();
  coordinator.close();
}

// Deliberately coalesce replies to prove the client does not depend on packet boundaries.
const fakeAddress = endpoint();
let mode = 'coalesced';
const sockets = new Set();
const fake = createServer((socket) => {
  sockets.add(socket);
  socket.on('error', () => {});
  socket.once('close', () => sockets.delete(socket));
  readTaskFrames(socket, (message) => {
    if (message.type === 'hello') {
      writeTaskFrame(socket, { type: 'ready', version: 1 });
      return;
    }
    if (mode === 'coalesced')
      socket.write(
        JSON.stringify({
          type: 'reply',
          call: message.call,
          value: { id: 'task:coalesced:1' },
        }) +
          '\n' +
          JSON.stringify({
            type: 'result',
            id: 'task:coalesced:1',
            ok: true,
            value: 42,
          }) +
          '\n' +
          JSON.stringify({
            type: 'released',
            id: 'task:coalesced:1',
            ok: true,
          }) +
          '\n',
      );
    else if (mode === 'invalid')
      writeTaskFrame(socket, {
        type: 'reply',
        call: message.call,
        value: { unexpected: true },
      });
    else if (mode === 'disconnect') socket.destroy();
    else if (mode === 'result-disconnect') {
      writeTaskFrame(socket, {
        type: 'reply',
        call: message.call,
        value: { id: 'task:lost:1' },
      });
      setImmediate(() => socket.destroy());
    }
  });
});
await new Promise((resolve, reject) => {
  fake.once('error', reject);
  fake.listen(fakeAddress, resolve);
});
try {
  let client = await connectTaskClient(fakeAddress, token);
  const task = await client.submit(request, null);
  assert.equal(await task.result, 42);
  await task.closed;
  client.close();
  await client.closed;
  checks.push(
    'admission reply and immediate result in one packet are both delivered',
  );
  mode = 'invalid';
  client = await connectTaskClient(fakeAddress, token);
  await assert.rejects(client.submit(request, null), {
    code: 'TASK_TRANSPORT_PROTOCOL',
  });
  await client.closed;
  checks.push(
    'malformed admission reply rejects original call and closes connection',
  );
  mode = 'disconnect';
  client = await connectTaskClient(fakeAddress, token);
  await assert.rejects(client.submit(request, null), {
    code: 'TASK_TRANSPORT_CLOSED',
  });
  await client.closed;
  mode = 'result-disconnect';
  client = await connectTaskClient(fakeAddress, token);
  const lost = await client.submit(request, null);
  await assert.rejects(lost.result, { code: 'TASK_TRANSPORT_CLOSED' });
  await assert.rejects(lost.closed, { code: 'TASK_TRANSPORT_CLOSED' });
  await client.closed;
  checks.push(
    'disconnect rejects both pending acknowledgements and admitted task results',
  );
} finally {
  for (const socket of sockets) socket.destroy();
  await new Promise((resolve) => fake.close(resolve));
}
const sources = Object.fromEntries(
  [
    'studio/tasks/client.ts',
    'studio/tasks/index.ts',
    'studio/tasks/transport.ts',
    'scripts/check-r9-task-client.mjs',
    'scripts/fixtures/r9-task-client.mjs',
  ].map((path) => [
    path,
    createHash('sha256').update(readFileSync(path)).digest('hex'),
  ]),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      acceptanceId: 'P56-01',
      scope:
        'public client protocol and lifecycle; application startup/discovery and four production chains pending',
      checks,
      sources,
      command: ['node', 'scripts/check-r9-task-client.mjs'],
      environment: { node: process.version, platform: process.platform },
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({ passed: true, checks: checks.length, output }, null, 2),
);
