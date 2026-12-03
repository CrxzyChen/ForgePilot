import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { discoverTaskService } from '../studio/tasks/index.ts';
const output = mkdtempSync(resolve('artifacts/r9-task-discovery-'));
const directory = join(output, 'private-service');
const checks = [],
  clients = [],
  services = new Set();
const until = async (predicate) => {
  const end = performance.now() + 10000;
  while (!predicate()) {
    assert(performance.now() < end, 'Discovery fixture timed out');
    await delay(10);
  }
};
function spawnClient() {
  const child = fork(
    'scripts/fixtures/r9-task-discovery-client.mjs',
    [directory],
    { stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true },
  );
  const messages = [];
  let exited = false;
  child.on('message', (message) => {
    messages.push(message);
    if (message.type === 'service') services.add(message.pid);
  });
  child.once('exit', () => {
    exited = true;
  });
  const wait = async (type) => {
    await until(() =>
      messages.some((m) => m.type === type || m.type === 'failure'),
    );
    assert(
      !messages.some((m) => m.type === 'failure'),
      JSON.stringify(messages),
    );
    return messages.splice(
      messages.findIndex((m) => m.type === type),
      1,
    )[0];
  };
  const value = { child, messages, wait, exited: () => exited };
  clients.push(value);
  return value;
}
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === 'ESRCH') return false;
    throw error;
  }
};
try {
  const a = spawnClient(),
    b = spawnClient();
  await Promise.all([a.wait('ready'), b.wait('ready')]);
  a.child.send({ type: 'connect' });
  b.child.send({ type: 'connect' });
  await Promise.all([a.wait('connected'), b.wait('connected')]);
  a.child.send({ type: 'run', payload: 'a' });
  b.child.send({ type: 'run', payload: 'b' });
  const [ar, br] = await Promise.all([a.wait('result'), b.wait('result')]);
  assert.equal(ar.value.pid, br.value.pid);
  assert.notEqual(ar.value.pid, a.child.pid);
  assert.equal(ar.value.payload, 'a');
  assert.equal(br.value.payload, 'b');
  const token = readFileSync(join(directory, 'task-service-v1.token'), 'utf8');
  assert.equal(token.length, 72);
  assert.equal(
    readdirSync(directory).filter((path) => path.endsWith('.tmp')).length,
    0,
  );
  checks.push(
    'concurrent independent starters publish one complete secret and connect to one elected service process',
  );
  const c = spawnClient();
  await c.wait('ready');
  c.child.send({ type: 'connect' });
  await c.wait('connected');
  c.child.send({ type: 'run', payload: 'reuse' });
  assert.equal((await c.wait('result')).value.pid, ar.value.pid);
  assert(!c.messages.some((message) => message.type === 'service'));
  checks.push('later host reuses the live service without spawning another');
  for (const client of [a, b, c]) client.child.send({ type: 'close' });
  await until(() => [a, b, c].every((client) => client.exited()));
  await until(() => !alive(ar.value.pid));
  const d = spawnClient();
  await d.wait('ready');
  d.child.send({ type: 'connect' });
  await d.wait('connected');
  d.child.send({ type: 'run', payload: 'fresh' });
  const fresh = (await d.wait('result')).value;
  assert.notEqual(fresh.pid, ar.value.pid);
  assert.equal(fresh.payload, 'fresh');
  assert.equal(
    readFileSync(join(directory, 'task-service-v1.token'), 'utf8'),
    token,
  );
  d.child.send({ type: 'close' });
  await until(() => d.exited());
  await until(() => !alive(fresh.pid));
  checks.push(
    'after authoritative service exit a fresh caller starts a new instance with the same secret and no task replay',
  );
  writeFileSync(join(directory, 'task-service-v1.token'), 'invalid');
  let starts = 0;
  await assert.rejects(
    discoverTaskService({
      directory,
      endpoint: () => '',
      start: async () => {
        starts++;
      },
    }),
    { code: 'TASK_DISCOVERY_INVALID' },
  );
  assert.equal(starts, 0);
  assert.equal(
    readFileSync(join(directory, 'task-service-v1.token'), 'utf8'),
    'invalid',
  );
  checks.push(
    'invalid secret fails closed before spawning and is not silently replaced',
  );
  const failedAt = performance.now();
  let failedStarts = 0;
  await assert.rejects(
    discoverTaskService({
      directory: join(output, 'failed-start'),
      endpoint: (identity) =>
        process.platform === 'win32'
          ? `\\\\.\\pipe\\r9-failed-${identity}`
          : join(output, 'absent.sock'),
      start: async () => {
        failedStarts++;
        throw Error('fixture launch failure');
      },
    }),
    (error) =>
      error.code === 'TASK_SERVICE_UNAVAILABLE' &&
      error.details.cause.includes('fixture launch failure'),
  );
  assert.equal(failedStarts, 1);
  assert(performance.now() - failedAt < 8000);
  checks.push(
    'failed launch has bounded connection retries, starts only once and returns structured failure',
  );
  const sources = Object.fromEntries(
    [
      'studio/tasks/discovery.ts',
      'studio/tasks/client.ts',
      'studio/tasks/transport.ts',
      'studio/tasks/index.ts',
      'scripts/check-r9-task-discovery.mjs',
      'scripts/fixtures/r9-task-discovery-client.mjs',
      'scripts/fixtures/r9-task-service-host.mjs',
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
          'discovery/startup with isolated real processes; production service entry and four chains pending',
        checks,
        sources,
        command: ['node', 'scripts/check-r9-task-discovery.mjs'],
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
  for (const client of clients)
    if (client.child.connected) client.child.disconnect();
  await until(() => clients.every((client) => client.exited()));
  await until(() => [...services].every((pid) => !alive(pid)));
}
