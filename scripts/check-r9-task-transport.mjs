import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { createConnection } from 'node:net';
import { randomUUID, createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { TaskCoordinator } from '../studio/tasks/index.ts';
import { serveTasks, writeTaskFrame } from '../studio/tasks/transport.ts';

const output = mkdtempSync(resolve('artifacts/r9-task-transport-'));
const id = randomUUID();
const endpoint =
  process.platform === 'win32'
    ? `\\\\.\\pipe\\r9-tasks-${id}`
    : join(tmpdir(), `r9-${id}.sock`);
const token = randomUUID();
const coordinator = new TaskCoordinator();
const checks = [];
let live = 0,
  peak = 0,
  executions = 0;
const until = async (predicate) => {
  const end = performance.now() + 5000;
  while (!predicate()) {
    assert(performance.now() < end, 'Timed out');
    await delay(5);
  }
};
const service = await serveTasks({
  endpoint,
  token,
  coordinator,
  authorize(request, payload) {
    assert.equal(request.projectId, 'project');
    assert.deepEqual(payload, { fixture: 'worker' });
  },
  execute() {
    executions++;
    live++;
    peak = Math.max(peak, live);
    const worker = new Worker('setInterval(()=>{},1000)', { eval: true });
    let resolveResult, resolveClosed;
    const result = new Promise((resolve) => {
      resolveResult = resolve;
    });
    const closed = new Promise((resolve) => {
      resolveClosed = resolve;
    });
    worker.once('exit', () => {
      live--;
      resolveResult('late result');
      resolveClosed();
    });
    worker.once('error', () => {
      void worker.terminate();
    });
    return {
      result,
      closed,
      cancel() {
        void worker.terminate();
      },
    };
  },
  error(error) {
    return {
      code: error.code ?? 'TASK_INVALID',
      message: error.message ?? String(error),
    };
  },
});
const clients = [];
function client() {
  const child = fork('scripts/fixtures/r9-task-client.mjs', [endpoint, token], {
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    windowsHide: true,
  });
  const inbox = [];
  let sequence = 0,
    exit = false;
  child.on('message', (message) => inbox.push(message));
  child.once('exit', () => {
    exit = true;
  });
  const wait = async (predicate) => {
    await until(() => inbox.some(predicate));
    return inbox.splice(inbox.findIndex(predicate), 1)[0];
  };
  const rpc = async (type, fields = {}) => {
    const call = String(++sequence);
    child.send({ type, call, ...fields });
    return wait((message) => message.type === 'reply' && message.call === call);
  };
  const instance = { child, wait, rpc, exited: () => exit };
  clients.push(instance);
  return instance;
}
try {
  const denied = createConnection(endpoint);
  denied.on('error', () => {});
  await new Promise((resolve) => denied.once('connect', resolve));
  const closed = new Promise((resolve) => denied.once('close', resolve));
  writeTaskFrame(denied, { type: 'hello', version: 1, token: 'incorrect' });
  await closed;
  assert.equal(executions, 0);
  checks.push(
    'unauthenticated connection closed before creating task owner or executor',
  );
  const a = client(),
    b = client();
  await Promise.all([
    a.wait((m) => m.type === 'ready'),
    b.wait((m) => m.type === 'ready'),
  ]);
  assert.notEqual(a.child.pid, b.child.pid);
  const request = {
    projectId: 'project',
    generation: 1,
    attempt: 1,
    requestId: 'test',
    chain: 'model',
    priority: 'batch',
    timeoutMs: 30000,
  };
  const submit = (host, patch = {}) =>
    host.rpc('submit', {
      request: { ...request, ...patch },
      payload: { fixture: 'worker' },
    });
  assert.equal(
    (await submit(a, { ownerId: 'forged-owner' })).error.code,
    'TASK_INVALID',
  );
  assert.equal(executions, 0);
  const first = await submit(a),
    second = await submit(b, { chain: 'animation' });
  assert(first.value.id);
  assert(second.value.id);
  for (let i = 0; i < 16; i++) assert((await submit(i % 2 ? a : b)).value.id);
  assert.equal((await submit(b)).error.code, 'TASK_BUSY');
  await until(() => live === 2);
  assert.equal(coordinator.snapshot().length, 18);
  assert.equal(peak, 2);
  checks.push(
    'independent client processes share two active workers and sixteen waiting slots',
  );
  const pingStart = performance.now();
  assert.equal((await a.rpc('ping')).value, 'pong');
  const pingMs = performance.now() - pingStart;
  assert(pingMs < 100);
  assert.equal(
    (await b.rpc('cancel', { id: first.value.id })).value.cancelled,
    false,
  );
  assert.equal(live, 2);
  const cancelStart = performance.now();
  assert.equal(
    (await a.rpc('cancel', { id: first.value.id })).value.cancelled,
    true,
  );
  const cancelAckMs = performance.now() - cancelStart;
  assert(cancelAckMs < 100);
  assert.equal(
    (await a.wait((m) => m.type === 'result' && m.id === first.value.id)).error
      .code,
    'TASK_CANCELLED',
  );
  await until(() => executions === 3);
  assert.equal(peak, 2);
  checks.push(
    'fast ping and cancellation bypass heavy queue; another owner cannot cancel a task; capacity retained through worker close',
  );
  a.child.disconnect();
  b.child.disconnect();
  await until(() => live === 0 && coordinator.snapshot().length === 0);
  await until(() => clients.every((c) => c.exited()));
  checks.push(
    'disconnect of both real hosts removes queued tasks and terminates their workers without orphaned slots',
  );
  const sources = Object.fromEntries(
    [
      'studio/tasks/admission.ts',
      'studio/tasks/coordinator.ts',
      'studio/tasks/index.ts',
      'studio/tasks/transport.ts',
      'scripts/fixtures/r9-task-client.mjs',
      'scripts/check-r9-task-transport.mjs',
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
          'private transport and real independent client processes with real Worker executors; application composition and four production chains pending',
        checks,
        sources,
        metrics: { pingMs, cancelAckMs, peakWorkers: peak },
        command: ['node', 'scripts/check-r9-task-transport.mjs'],
        environment: { node: process.version, platform: process.platform },
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({ passed: true, checks: checks.length, output }, null, 2),
  );
} finally {
  for (const c of clients) if (c.child.connected) c.child.disconnect();
  await service.close();
  coordinator.close();
  await until(() => live === 0);
}
