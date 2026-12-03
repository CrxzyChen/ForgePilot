import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import { setTimeout as delay } from 'node:timers/promises';
import { build } from 'esbuild';
import { TaskCoordinator, serveTasks } from '../../studio/tasks/index.ts';
import { startSharedComputation } from '../../studio/workspace/compute-client.ts';
import { runEngineGate } from './evidence.ts';
const parent = resolve('artifacts/engine-functional/r17-compute-release-admission'); mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-')), observations = [];
const deps = await build({ entryPoints: [process.argv[1]], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
const submit = id => {
  const task = startSharedComputation({ projectId: 'neutral-release', generation: 0, attempt: 1, requestId: id, chain: 'changeset', priority: 'batch', timeoutMs: 10000 }, { fixture: 'release' });
  const result = task.result.then(() => ({ status: 'success' }), error => ({ status: 'error', code: error.code }));
  const closed = task.closed.then(() => ({ confirmed: true }), error => ({ confirmed: false, code: error.code }));
  return { task, result, closed };
};
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-compute-release-admission', 'ACTUAL_LOCAL_TRANSPORT_RELEASE_BOUNDARIES', [
  { id: 'known-pre-admission-failure-releases-full-capacity', async run() {
    const dir = join(out, 'invalid'); mkdirSync(dir); writeFileSync(join(dir, 'task-service-v1.token'), 'invalid'); process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = dir;
    const waves = [];
    for (let wave = 0; wave < 3; wave++) {
      const tasks = Array.from({ length: 18 }, (_, i) => submit(`${wave}-${i}`));
      const results = await Promise.all(tasks.map(t => t.result)), closed = await Promise.all(tasks.map(t => t.closed));
      assert(results.every(r => r.code === 'TASK_DISCOVERY_INVALID')); assert(closed.every(r => r.confirmed)); waves.push({ results, closed });
    }
    observations.push({ waves }); return { waves: 3, knownFailures: 54, confirmedClosed: 54, busyRejections: 0, remoteSubmissions: 0 };
  } },
  { id: 'unconfirmed-remote-release-retains-client-capacity', async run() {
    const dir = join(out, 'remote'); mkdirSync(dir); const token = randomUUID() + randomUUID(); writeFileSync(join(dir, 'task-service-v1.token'), token);
    const identity = createHash('sha256').update(realpathSync(dir).toLowerCase()).digest('hex'), coordinator = new TaskCoordinator(), workers = new Set();
    process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = dir; let started = 0, exited = 0;
    const service = await serveTasks({ endpoint: `\\\\.\\pipe\\forgepilot-tasks-${identity}`, token, coordinator,
      authorize(request, payload) { assert.equal(request.projectId, 'neutral-release'); assert.deepEqual(payload, { fixture: 'release' }); },
      execute() {
        started++; const worker = new Worker('setInterval(()=>{},1000)', { eval: true }); workers.add(worker);
        let finish; const result = new Promise(r => { finish = r; });
        const closed = new Promise(resolve => worker.once('exit', () => { workers.delete(worker); exited++; finish('late result'); resolve(); }));
        return { result, closed, cancel() { void worker.terminate(); } };
      }, error(error) { return { code: error.code ?? 'FIXTURE_ERROR', message: error.message }; },
    });
    let serviceClosed = false;
    try {
      const tasks = Array.from({ length: 18 }, (_, i) => submit('owned-' + i));
      const deadline = Date.now() + 5000;
      while (coordinator.snapshot().length !== 18) { assert(Date.now() < deadline); await delay(5); }
      await delay(50); const before = coordinator.snapshot();
      assert.equal(before.filter(t => t.status === 'running').length, 2); assert.equal(before.filter(t => t.status === 'queued').length, 16);
      await service.close(); serviceClosed = true;
      const results = await Promise.all(tasks.map(t => t.result)), closed = await Promise.all(tasks.map(t => t.closed));
      assert(results.every(r => r.status === 'error')); assert(closed.every(r => !r.confirmed && r.code === 'TASK_TRANSPORT_CLOSED'));
      while (workers.size || coordinator.snapshot().length) { assert(Date.now() < deadline); await delay(5); }
      const probe = submit('after-unknown-release'); const probeResult = await probe.result, probeClosed = await probe.closed;
      assert.equal(probeResult.code, 'TASK_BUSY'); assert.equal(probeClosed.confirmed, true);
      assert.equal(started, 2); assert.equal(exited, 2);
      observations.push({ before, results, closed, probeResult, probeClosed, started, exited, remainingWorkers: workers.size });
      return { remoteAccepted: 18, clientReleaseUnconfirmed: 18, retainedCapacity: true, fixtureWorkersActuallyRetired: 2, clientDidNotInferRemoteCleanup: true };
    } finally { if (!serviceClosed) await service.close(); coordinator.close(); await Promise.all([...workers].map(w => w.terminate())); }
  } },
], [process.argv[1], 'docs/design/R17-COMPUTE-STARTUP-ADMISSION-v1.json', ...Object.keys(deps.metafile.inputs)], () => { const p = join(out, 'observations.json'); writeFileSync(p, JSON.stringify(observations, null, 2)); return [p]; });
