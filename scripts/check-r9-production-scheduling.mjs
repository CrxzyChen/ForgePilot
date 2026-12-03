import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { serveComputeService } from '../studio/workspace/compute-service.ts';
import { computeProjectId } from '../studio/runtime-host/compute-identity.ts';
import { copySchedulingFixture } from './r9/scheduling-fixture.mjs';

const output = mkdtempSync(resolve('artifacts/r9-production-scheduling-'));
const fixture = copySchedulingFixture(output);
const temporary = join(output, 'temporary');
mkdirSync(temporary);
process.env.TMP = process.env.TEMP = process.env.TMPDIR = temporary;
const busyRoot = join(output, 'busy-runtime');
cpSync(fixture.projects.runtime, busyRoot, { recursive: true });
const manifestPath = join(busyRoot, 'scripts/runtime.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.modules.push({
  id: 'r9:busy',
  kind: 'behavior',
  source: 'scripts/busy.ts',
});
writeFileSync(manifestPath, JSON.stringify(manifest));
writeFileSync(
  join(busyRoot, 'scripts/busy.ts'),
  'while (true) {}\nexport const busy = true;',
);
const endpoint =
  process.platform === 'win32'
    ? `\\\\.\\pipe\\r9-mixed-${randomUUID()}`
    : join(output, 'service.sock');
const token = randomUUID();
const service = await serveComputeService({ endpoint, token });
const clients = [];
const until = async (predicate, label, timeoutMs = 20000) => {
  const deadline = performance.now() + timeoutMs;
  while (!predicate()) {
    assert(performance.now() < deadline, label);
    await delay(2);
  }
};
function startClient() {
  const child = fork('scripts/fixtures/r9-task-client.mjs', [endpoint, token], {
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  const inbox = [];
  let sequence = 0,
    exited = false,
    stderr = '';
  child.stderr.on('data', (bytes) => {
    stderr += bytes;
  });
  child.on('message', (value) => inbox.push(value));
  child.once('exit', () => {
    exited = true;
  });
  const wait = async (predicate) => {
    await until(
      () => inbox.some(predicate),
      `Requester stopped or timed out: ${stderr}`,
    );
    return inbox.splice(inbox.findIndex(predicate), 1)[0];
  };
  const rpc = (type, fields = {}) => {
    const call = String(++sequence);
    child.send({ type, call, ...fields });
    return wait((message) => message.type === 'reply' && message.call === call);
  };
  const client = { child, wait, rpc, exited: () => exited };
  clients.push(client);
  return client;
}
function input(chain, requestId, priority, root = fixture.projects[chain]) {
  const request = {
    projectId: computeProjectId(root),
    generation: 1,
    attempt: 1,
    requestId,
    chain,
    priority,
    timeoutMs: 30000,
  };
  let payload;
  if (chain === 'runtime') {
    const sessionId =
      root === busyRoot ? `session:${requestId}` : 'session:ordered';
    request.orderedStream = sessionId;
    payload = {
      projectRoot: root,
      worldRuntimePath: resolve('target/debug/game-runtime.exe'),
      options: {
        ticks: 1,
        seed: 42,
        persistTrace: false,
        sessionId,
        generation: 1,
      },
    };
  } else if (chain === 'model')
    payload = { source: fixture.model, materialSources: [] };
  else if (chain === 'animation')
    payload = {
      kind: 'animation-query',
      requestId,
      projectRoot: root,
      command: 'animation.preview',
      input: {
        path: 'animations/r9.animation.json',
        expectedSourceHash: null,
        source: fixture.animation,
      },
    };
  else
    payload = {
      kind: 'changeset-preview',
      requestId,
      projectRoot: root,
      kernelCliPath: resolve('target/debug/kernelctl.exe'),
      inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
      proposal: {
        summary: 'Shared scheduling only',
        operations: [
          {
            command: 'project.file.write',
            input: {
              path: 'review.txt',
              content: 'candidate',
              baseHash: createHash('sha256').update('initial').digest('hex'),
            },
          },
        ],
      },
    };
  return { request, payload, summaryOnly: true };
}
const starts = [],
  seen = new Set(),
  violations = [];
let peak = 0;
const sample = () => {
  const snapshot = service.snapshot();
  const active = snapshot.filter((task) => task.status !== 'queued');
  peak = Math.max(peak, active.length);
  if (active.length > 2) violations.push(snapshot);
  for (const task of active.sort((a, b) => a.sequence - b.sequence)) {
    if (!seen.has(task.id)) {
      seen.add(task.id);
      starts.push(task);
    }
  }
};
const timer = setInterval(sample, 1);
try {
  const a = startClient(),
    b = startClient();
  await Promise.all(
    clients.map((client) => client.wait((message) => message.type === 'ready')),
  );
  assert.notEqual(a.child.pid, b.child.pid);
  const blockers = await Promise.all(
    clients.map((client, i) =>
      client.rpc(
        'submit',
        input('runtime', `hold-${i}`, 'interactive', busyRoot),
      ),
    ),
  );
  assert(blockers.every((reply) => !reply.error));
  await Promise.all(
    clients.map((client, i) =>
      client.wait(
        (message) =>
          message.type === 'progress' &&
          message.requestId === `hold-${i}` &&
          message.progress.phase === 'native',
      ),
    ),
  );
  assert.equal(
    service.snapshot().filter((task) => task.status === 'running').length,
    2,
  );
  const queued = [];
  for (let i = 0; i < 16; i++) {
    const chain = ['model', 'animation', 'changeset', 'runtime'][i % 4];
    const owner = clients[i % 2];
    const fields = input(
      chain,
      `queued-${i}`,
      i % 4 === 0 || i % 4 === 2 ? 'batch' : 'interactive',
    );
    const reply = await owner.rpc('submit', fields);
    assert(!reply.error, JSON.stringify(reply));
    queued.push({ owner, id: reply.value.id, request: fields.request });
  }
  assert.equal(
    service.snapshot().filter((task) => task.status === 'queued').length,
    16,
  );
  const rejected = await a.rpc('submit', input('model', 'overflow', 'batch'));
  assert.equal(rejected.error?.code, 'TASK_BUSY');
  const pingStart = performance.now();
  await b.rpc('ping');
  const pingMs = performance.now() - pingStart;
  assert(pingMs < 100);
  const cancelAt = performance.now();
  const acknowledgments = await Promise.all(
    clients.map((client, i) =>
      client.rpc('cancel', { id: blockers[i].value.id }),
    ),
  );
  const cancelAckMs = performance.now() - cancelAt;
  assert(acknowledgments.every((reply) => reply.value.cancelled));
  assert(cancelAckMs < 100);
  await Promise.all(
    clients.map((client, i) =>
      client.wait(
        (message) =>
          message.type === 'released' && message.id === blockers[i].value.id,
      ),
    ),
  );
  const cancelStopMs = performance.now() - cancelAt;
  assert(cancelStopMs < 1000);
  const outcomes = await Promise.all(
    queued.map(async (task) => {
      const result = await task.owner.wait(
        (message) => message.type === 'result' && message.id === task.id,
      );
      const released = await task.owner.wait(
        (message) => message.type === 'released' && message.id === task.id,
      );
      assert(released.ok);
      return {
        requestId: task.request.requestId,
        chain: task.request.chain,
        ok: result.ok,
        error: result.error,
      };
    }),
  );
  await until(
    () => service.snapshot().length === 0,
    'All slots must be released',
  );
  assert.deepEqual(violations, []);
  assert.equal(peak, 2);
  for (const chain of ['model', 'animation', 'changeset', 'runtime'])
    assert(
      outcomes.some((item) => item.chain === chain && item.ok),
      `${chain} must actually execute`,
    );
  assert(
    outcomes.every((item) => item.ok),
    JSON.stringify(outcomes),
  );
  const scheduled = starts.filter((task) =>
    task.requestId.startsWith('queued-'),
  );
  assert.equal(
    scheduled.length,
    16,
    'Every queued computation must actually start',
  );
  // All batch requests are eligible in this mixed fixture. A waiting batch must
  // start after at most four interactive starts; FIFO within each class remains.
  let burst = 0;
  const batchIds = queued
    .filter((task) => task.request.priority === 'batch')
    .map((task) => task.id);
  for (const task of scheduled) {
    if (task.priority === 'batch') {
      batchIds.splice(batchIds.indexOf(task.id), 1);
      burst = 0;
    } else if (batchIds.length) {
      burst++;
      assert(burst <= 4, 'Batch starvation');
    }
  }
  for (const priority of ['batch', 'interactive']) {
    const sequences = scheduled
      .filter((task) => task.priority === priority)
      .map((task) => task.sequence);
    assert.deepEqual(
      sequences,
      [...sequences].sort((a, b) => a - b),
    );
  }
  assert.equal(
    readFileSync(join(fixture.projects.changeset, 'review.txt'), 'utf8'),
    'initial',
  );
  const files = [
    'studio/workspace/compute-service.ts',
    'studio/tasks/admission.ts',
    'studio/tasks/coordinator.ts',
    'studio/tasks/transport.ts',
    'scripts/check-r9-production-scheduling.mjs',
    'scripts/fixtures/r9-task-client.mjs',
  ];
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        passed: true,
        acceptanceId: 'P56-01',
        scope:
          'Registered production composition, two real requester processes and all four real adapters; separate gates cover production service startup',
        requesterPids: clients.map((client) => client.child.pid),
        peak,
        waiting: 16,
        overflowCode: rejected.error.code,
        pingMs,
        cancelAckMs,
        cancelStopMs,
        starts: starts.map(({ requestId, chain, priority, sequence }) => ({
          requestId,
          chain,
          priority,
          sequence,
        })),
        outcomes,
        emptyAfterRelease: true,
        authoritativeFileUnchanged: true,
        sources: Object.fromEntries(
          files.map((path) => [
            path,
            createHash('sha256').update(readFileSync(path)).digest('hex'),
          ]),
        ),
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({
      passed: true,
      output,
      peak,
      pingMs,
      cancelAckMs,
      cancelStopMs,
      outcomes,
    }),
  );
} finally {
  clearInterval(timer);
  for (const client of clients)
    if (client.child.connected) client.child.disconnect();
  await service.close();
  await until(
    () => clients.every((client) => client.exited()),
    'Requester cleanup',
  );
}
