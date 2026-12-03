import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import { setTimeout as delay } from 'node:timers/promises';
import { build } from 'esbuild';
import { TaskCoordinator, TASK_BUDGET, serveTasks } from '../../studio/tasks/index.ts';
import { startSharedComputation } from '../../studio/workspace/compute-client.ts';
import { runEngineGate } from './evidence.ts';
const parent = resolve('artifacts/engine-functional/r17-compute-startup-admission'); mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-')), directory = join(out, 'service'); mkdirSync(directory);
const token = randomUUID() + randomUUID(); writeFileSync(join(directory, 'task-service-v1.token'), token);
const identity = createHash('sha256').update(realpathSync(directory).toLowerCase()).digest('hex');
const endpoint = `\\\\.\\pipe\\forgepilot-tasks-${identity}`;
const profile = 'docs/design/R17-COMPUTE-STARTUP-ADMISSION-v1.json';
const deps = await build({ entryPoints: [process.argv[1]], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-02-compute-startup-admission', process.argv.includes('--baseline') ? 'BASELINE' : 'CONTROLLED_SERVICE_INITIALIZATION_AND_REAL_WORKER_RELEASE', [{ id: 'startup-capacity-cancel-release-and-recovery', async run() {
  const previous = process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY; process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = directory;
  const coordinator = new TaskCoordinator(); let initialized = false, release, bound, executions = 0, workerExits = 0;
  const ready = new Promise(r => { bound = r; }), barrier = new Promise(r => { release = r; });
  const workers = new Set(), snapshots = [];
  const servicePromise = serveTasks({ endpoint, token, coordinator,
    async initialize() { bound(); await barrier; initialized = true; },
    authorize(request, payload) { assert.equal(request.projectId, 'neutral-startup'); assert.deepEqual(payload, { values: [1, 2, 3] }); },
    execute(_request, payload) {
      executions++;
      const worker = new Worker('const {parentPort,workerData}=require("node:worker_threads");parentPort.postMessage(workerData.values.reduce((a,b)=>a+b,0));', { eval: true, workerData: payload }); workers.add(worker);
      let value, error, finish, fail;
      const result = new Promise((resolve, reject) => { finish = resolve; fail = reject; });
      worker.once('message', v => { value = v; }); worker.once('error', e => { error = e; });
      const closed = new Promise(resolve => worker.once('exit', code => { workerExits++; workers.delete(worker); if (error || code !== 0) fail(error ?? Error('Worker exit ' + code)); else finish(value); resolve(); }));
      return { result, closed, cancel() { void worker.terminate(); } };
    },
    error(error) { return { code: error.code ?? 'FIXTURE_ERROR', message: error.message }; },
  });
  const interval = setInterval(() => snapshots.push(coordinator.snapshot().map(t => ({ id: t.id, status: t.status }))), 2);
  const submit = id => {
    const task = startSharedComputation({ projectId: 'neutral-startup', generation: 0, attempt: 1, requestId: id, chain: 'changeset', priority: 'batch', timeoutMs: 10000 }, { values: [1, 2, 3] });
    const state = { id, result: 'pending', closed: false };
    const settled = task.result.then(value => { state.result = 'success'; state.value = value; }, error => { state.result = 'error'; state.code = error.code; });
    const closed = task.closed.then(() => { state.closed = true; }, error => { state.closedError = error.code; });
    return { task, state, settled, closed };
  };
  let service;
  try {
    await ready;
    const initial = Array.from({ length: 19 }, (_, i) => submit('initial-' + i));
    await delay(100);
    const held = { initialized, executions, states: structuredClone(initial.map(t => t.state)) };
    for (const t of initial) { t.task.cancel(); t.task.cancel(); }
    const duringCancel = submit('during-cancel'); await delay(20);
    const beforeRelease = { initialized, executions, states: structuredClone([...initial, duringCancel].map(t => t.state)) };
    duringCancel.task.cancel(); release(); service = await servicePromise;
    await Promise.all([...initial, duringCancel].flatMap(t => [t.settled, t.closed]));
    const afterRelease = structuredClone([...initial, duringCancel].map(t => t.state));
    assert.equal(executions, 0, 'Cancelled-before-start tasks executed');
    const recovery = Array.from({ length: 18 }, (_, i) => submit('recovery-' + i));
    await Promise.all(recovery.flatMap(t => [t.settled, t.closed]));
    const observation = { held, beforeRelease, afterRelease, recovery: recovery.map(t => t.state), executions, workerExits, remainingWorkers: workers.size, snapshots,
      budget: TASK_BUDGET, globalSchedulerUnchanged: true, performanceQualification: 'NOT_RUN' };
    writeFileSync(join(out, 'observations.json'), JSON.stringify(observation, null, 2));
    assert.equal(held.initialized, false); assert.equal(held.executions, 0);
    assert.equal(held.states.filter(s => s.result === 'pending').length, 18);
    assert.equal(held.states[18].code, 'TASK_BUSY'); assert.equal(held.states[18].closed, true);
    assert.equal(beforeRelease.states[19].code, 'TASK_BUSY');
    assert.equal(beforeRelease.states.filter(s => s.closed).length, 2, 'Cancellation must not release startup ownership');
    assert(afterRelease.every(s => s.closed && !s.closedError));
    assert(recovery.every(t => t.state.result === 'success' && t.state.value === 6 && t.state.closed));
    assert.equal(executions, 18); assert.equal(workerExits, 18); assert.equal(workers.size, 0);
    assert(snapshots.every(s => s.filter(t => t.status === 'queued').length <= 16 && s.filter(t => t.status !== 'queued').length <= 2));
    return { startupPending: 18, busy: 2, recoveredWorkers: workerExits, cancelledBeforeExecution: 18, leakedWorkers: 0, performanceQualification: 'NOT_RUN' };
  } finally {
    clearInterval(interval); release(); service ??= await servicePromise; await service.close(); coordinator.close();
    await Promise.all([...workers].map(w => w.terminate()));
    if (previous === undefined) delete process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY; else process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = previous;
  }
} }], [process.argv[1], profile, ...Object.keys(deps.metafile.inputs)], () => [join(out, 'observations.json')]);
