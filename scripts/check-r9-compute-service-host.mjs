import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { discoverTaskService } from '../studio/tasks/index.ts';
import { buildModelArtifact } from '../studio/model/model-build.ts';
const output = mkdtempSync(resolve('artifacts/r9-compute-service-host-'));
const entry = process.argv[2] ?? 'studio/workspace/compute-service-host.ts';
const children = [],
  clients = [];
const source = readFileSync(
  'artifacts/r9-scheduling-baseline-RwsB74/model.json',
  'utf8',
);
const expected = buildModelArtifact(source);
const config = {
  directory: join(output, 'private'),
  endpoint: (identity) =>
    process.platform === 'win32'
      ? `\\\\.\\pipe\\r9-compute-host-${identity}`
      : join(tmpdir(), `r9-${identity.slice(0, 40)}.sock`),
  start: (connection) =>
    new Promise((resolve, reject) => {
      const child = fork(entry, [], {
        stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
        windowsHide: true,
      });
      const record = { child, exited: false, messages: [], stderr: '' };
      children.push(record);
      child.stderr.on('data', (chunk) => {
        record.stderr += chunk;
      });
      child.on('message', (message) => record.messages.push(message));
      child.once('exit', (code) => {
        record.exited = true;
        record.exitCode = code;
      });
      child.once('error', reject);
      child.once('spawn', () => {
        child.send({ ...connection, storageDirectory: config.directory });
        resolve();
      });
    }),
};
const until = async (predicate) => {
  const end = performance.now() + 15000;
  while (!predicate()) {
    assert(performance.now() < end, 'Compute host did not terminate');
    await delay(20);
  }
};
try {
  clients.push(
    ...(await Promise.all([
      discoverTaskService(config),
      discoverTaskService(config),
    ])),
  );
  const request = {
    projectId: 'fixture',
    generation: 1,
    attempt: 1,
    requestId: 'model',
    chain: 'model',
    priority: 'batch',
    timeoutMs: 15000,
  };
  const tasks = await Promise.all(
    clients.map((client) => client.submit(request, { source })),
  );
  const results = await Promise.all(tasks.map((task) => task.result));
  assert(
    results.every((result) => isDeepStrictEqual(result, expected)),
    'Complete artifacts changed across compute process boundary',
  );
  const ready = children.flatMap((record) =>
    record.messages.filter((message) => message.type === 'ready'),
  );
  assert.equal(ready.length, 1);
  assert.notEqual(ready[0].pid, process.pid);
  for (const client of clients) client.close();
  await until(() => children.every((record) => record.exited));
  assert(
    children.every((record) => record.exitCode === 0),
    JSON.stringify(
      children.map(({ exitCode, stderr }) => ({ exitCode, stderr })),
    ),
  );
  const paths = [
    'studio/workspace/compute-service-host.ts',
    'studio/workspace/compute-service.ts',
    'studio/model/model-task-adapter.ts',
    'studio/model/model-build-executor.ts',
    'studio/tasks/transport.ts',
    'scripts/check-r9-compute-service-host.mjs',
    'scripts/build-electron.mjs',
  ];
  const sources = Object.fromEntries(
    [...new Set([...paths, entry])].map((path) => [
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
          'registered production compute process entry with discovery and real model workers; existing application call-site migration pending',
        checks: [
          'concurrent discovery reaches one real compute process',
          'two model artifacts match frozen source baseline',
          'service exits after clients close and idle period; losing starters exit cleanly',
        ],
        children: children.map(({ child, exitCode, messages }) => ({
          pid: child.pid,
          exitCode,
          messages,
        })),
        sources,
        command: [
          'node',
          'scripts/check-r9-compute-service-host.mjs',
          ...process.argv.slice(2),
        ],
        environment: { node: process.version, platform: process.platform },
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ passed: true, output }, null, 2));
} finally {
  for (const client of clients) client.close();
  await until(() => children.every((record) => record.exited));
}
