import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioAssetJobBroker } from '../studio/workspace/asset-jobs/index.ts';

const output = mkdtempSync(resolve('artifacts/r9-asset-attempts-'));
mkdirSync(join(output, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHn0AAAAASUVORK5CYII=';
const checks = [];
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
for (const mode of [
  'duplicate',
  'late-error',
  'late-success',
  'late-body',
  'superseded-attempt',
]) {
  manager.closeProject();
  const { root } = manager.createProject({
    parentDirectory: join(output, 'projects'),
    directoryName: mode,
    name: mode,
    preset: 'empty-3d',
    initializeGit: false,
  });
  const registry = new StudioCommandRegistry({
    projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
  });
  const requests = [];
  const broker = new StudioAssetJobBroker({
    projectRoot: root,
    registry,
    getCredentialRef: () => 'credential:synthetic',
    getProviderConnection: () => ({
      credentialRef: 'credential:synthetic',
      apiHost: 'http://127.0.0.1:43929/v1',
    }),
    resolveCredential: () => 'SYNTHETIC_NOT_A_SECRET',
    fetchImpl: (_url, init) => {
      const pending = deferred();
      requests.push({ ...pending, signal: init.signal });
      return pending.promise;
    },
  });
  const job = broker.submit({
    kind: 'image',
    providerId: 'openai',
    modelId: 'gpt-image-2',
    prompt: 'local fixture',
    outputName: 'fixture.png',
  });
  const first = broker.approveAndRun(job.id, 'human');
  const snapshot = () => broker.list().find((item) => item.id === job.id);
  const before = snapshot();
  await assert.rejects(broker.approveAndRun(job.id, 'codex'), {
    code: 'ASSET_JOB_ALREADY_RUNNING',
  });
  await assert.rejects(broker.runAsync(job.id), {
    code: 'ASSET_JOB_ALREADY_RUNNING',
  });
  await assert.rejects(broker.runWithPolicy(job.id), {
    code: 'ASSET_JOB_ALREADY_RUNNING',
  });
  assert.deepEqual(
    snapshot(),
    before,
    'Duplicate starts cannot alter approval or attempts',
  );
  assert.equal(requests.length, 1);
  if (mode === 'duplicate') {
    requests[0].resolve(Response.json({ data: [{ b64_json: png }] }));
    assert.equal((await first).status, 'awaitingReview');
    await assert.rejects(broker.approveAndRun(job.id), {
      code: 'ASSET_JOB_NOT_RUNNABLE',
    });
    assert.equal(snapshot().attemptHistory[0].status, 'succeeded');
  } else {
    let body;
    if (mode === 'late-body') {
      body = deferred();
      const entered = deferred();
      requests[0].resolve({
        ok: true,
        json: () => {
          entered.resolve();
          return body.promise;
        },
      });
      await entered.promise;
    }
    const cancelled = broker.cancel(job.id);
    assert(requests[0].signal.aborted);
    assert.equal(cancelled.attemptHistory[0].status, 'cancelled');
    if (mode === 'superseded-attempt') {
      const second = broker.approveAndRetry(job.id, 'human');
      assert.equal(requests.length, 2);
      const active = snapshot();
      assert.notEqual(active.attemptHistory[0].id, active.attemptHistory[1].id);
      requests[0].resolve(Response.json({ data: [{ b64_json: png }] }));
      await first;
      assert.deepEqual(
        snapshot(),
        active,
        'Old response cannot publish over a newer attempt',
      );
      broker.cancel(job.id);
      assert(
        requests[1].signal.aborted,
        'Old finally must not remove the new cancellation handle',
      );
      requests[1].resolve(
        Response.json({ error: 'synthetic' }, { status: 400 }),
      );
      await second;
      assert.equal(snapshot().status, 'cancelled');
      assert(
        snapshot().attemptHistory.every(
          (attempt) => attempt.status === 'cancelled',
        ),
      );
    } else {
      if (body) body.resolve({ data: [{ b64_json: png }] });
      else
        requests[0].resolve(
          mode === 'late-error'
            ? Response.json({ error: 'synthetic' }, { status: 400 })
            : Response.json({ data: [{ b64_json: png }] }),
        );
      await first;
      assert.deepEqual(
        snapshot(),
        cancelled,
        'Late response cannot change cancellation state or publish candidates',
      );
    }
    assert.equal(snapshot().candidates.length, 0);
  }
  checks.push({
    mode,
    providerCalls: requests.length,
    attempts: snapshot().attempts,
    passed: true,
  });
  registry.dispose();
}
manager.closeProject();
const sources = Object.fromEntries(
  [
    'scripts/check-r9-asset-attempts.mjs',
    'studio/workspace/asset-jobs/index.ts',
  ].map((path) => [
    path,
    createHash('sha256').update(readFileSync(path)).digest('hex'),
  ]),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      node: process.version,
      platform: process.platform,
      scope:
        'Injected fetch only; no network or spending. One broker owner, duplicate starts and attempt supersession.',
      sources,
      checks,
      passed: true,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ output, checks, passed: true }, null, 2));
