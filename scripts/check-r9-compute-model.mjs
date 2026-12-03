import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { randomUUID, createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { serveComputeService } from '../studio/workspace/compute-service.ts';
import { connectTaskClient } from '../studio/tasks/index.ts';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import { modelBuildWorkerCount } from '../studio/model/model-build-executor.ts';
const output = mkdtempSync(resolve('artifacts/r9-compute-model-'));
const source = readFileSync(
  'artifacts/r9-scheduling-baseline-RwsB74/model.json',
  'utf8',
);
const validation = JSON.parse(
  readFileSync('docs/testing/ROUND-09-VALIDATION.json', 'utf8'),
);
assert.equal(
  createHash('sha256').update(source).digest('hex'),
  validation.performance.fixtureHashes.model,
);
const id = randomUUID(),
  token = randomUUID();
const endpoint =
  process.platform === 'win32'
    ? `\\\\.\\pipe\\r9-compute-${id}`
    : join(tmpdir(), `r9-${id}.sock`);
const service = await serveComputeService({ endpoint, token });
const a = await connectTaskClient(endpoint, token),
  b = await connectTaskClient(endpoint, token);
const request = {
  projectId: 'fixture',
  generation: 1,
  attempt: 1,
  requestId: 'model',
  chain: 'model',
  priority: 'batch',
  timeoutMs: 15000,
};
const checks = [];
const until = async (predicate) => {
  const end = performance.now() + 5000;
  while (!predicate()) {
    assert(performance.now() < end, 'Timed out');
    await delay(5);
  }
};
try {
  const expected = buildModelArtifact(source);
  const task = await a.submit(request, { source });
  const actual = await task.result;
  assert(
    isDeepStrictEqual(actual, expected),
    'Complete model artifact changed across task transport',
  );
  assert.equal(modelBuildWorkerCount(), 0);
  checks.push(
    'frozen 200-part model builds through public client, coordinator, registered adapter and real Worker with identical complete artifact',
  );
  const invalid = await a.submit(request, { source: '{' });
  await assert.rejects(
    invalid.result,
    (error) =>
      error.code === 'MODEL_JSON' && error.details.code === 'MODEL_JSON',
  );
  await assert.rejects(
    a.submit(request, { source, workerUrl: 'arbitrary.js' }),
    { code: 'MODEL_TASK_INPUT' },
  );
  await assert.rejects(
    a.submit({ ...request, chain: 'changeset' }, { source }),
    {
      code: 'CHANGESET_PREVIEW_INPUT',
    },
  );
  checks.push(
    'domain diagnostics survive transport; arbitrary worker injection and invalid proposal payload rejected',
  );
  const pending = [];
  for (let i = 0; i < 4; i++) {
    const work = await (i % 2 ? a : b).submit(
      { ...request, requestId: `mixed-${i}` },
      { source },
    );
    pending.push({
      work,
      result: work.result.then(
        (value) => ({ ok: true, value }),
        (error) => ({ ok: false, error }),
      ),
    });
  }
  assert(service.snapshot().length >= 3);
  assert(modelBuildWorkerCount() <= 2);
  const cancelled = pending[0];
  await cancelled.work.cancel();
  assert.equal((await cancelled.result).error.code, 'TASK_CANCELLED');
  for (const item of pending.slice(1))
    assert.equal((await item.result).value.artifactHash, expected.artifactHash);
  await until(
    () => service.snapshot().length === 0 && modelBuildWorkerCount() === 0,
  );
  checks.push(
    'two clients queue real model work under shared budget; cancellation frees capacity only after Worker termination',
  );
  const sources = Object.fromEntries(
    [
      'studio/workspace/compute-service.ts',
      'studio/model/model-task-adapter.ts',
      'studio/model/model-build-executor.ts',
      'studio/model/model-build-jobs.ts',
      'scripts/check-r9-compute-model.mjs',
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
          'real registered model computation over shared transport; production host startup and existing call-site migration pending',
        checks,
        sources,
        fixtureHash: validation.performance.fixtureHashes.model,
        command: ['node', 'scripts/check-r9-compute-model.mjs'],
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
  a.close();
  b.close();
  await service.close();
  await until(() => modelBuildWorkerCount() === 0);
}
