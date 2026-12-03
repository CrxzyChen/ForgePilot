/** Diagnostic parent-side isolate counters. Never forces GC or changes Workers. */
import { threadId } from 'node:worker_threads';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export function startChildWorkerObservation(out, limits) {
  const workers = new Map(), rows = [], errors = [];
  let created = 0, skippedPeriodic = 0, overflow = 0, pending, stopped = false;
  const clock = () => ({ unixMs: Date.now(), monotonicMs: performance.now() });
  const record = row => { if (stopped) return; if (rows.length < limits.maximumRows) rows.push({ sequence: rows.length, ...clock(), ...row }); else overflow++; };
  function onWorker(worker) {
    const identity = { ordinal: created++, parentThreadId: threadId, threadId: worker.threadId, resourceLimits: worker.resourceLimits };
    if (created > limits.maximumWorkers) { errors.push('CHILD_WORKER_LIMIT'); return; }
    const state = { worker, identity, exited: false }; workers.set(identity.ordinal, state);
    record({ kind: 'created', ...identity });
    worker.once('exit', code => { state.exited = true; record({ kind: 'exit', ...identity, code }); });
  }
  process.on('worker', onWorker);
  async function capture(label) {
    for (const state of workers.values()) {
      if (state.exited) continue;
      const requested = clock(); let timer;
      try {
        if (typeof state.worker.getHeapStatistics !== 'function' || typeof state.worker.cpuUsage !== 'function') throw Error('CHILD_WORKER_API_UNSUPPORTED');
        const [heap, cpu] = await Promise.race([
          Promise.all([state.worker.getHeapStatistics(), state.worker.cpuUsage()]),
          new Promise((_, reject) => { timer = setTimeout(() => reject(Error('CHILD_WORKER_REQUEST_TIMEOUT')), limits.requestTimeoutMs); }),
        ]);
        record({ kind: 'sample', ...state.identity, label, requested, heap, cpu });
      } catch (error) {
        const retired = state.exited && error.code === 'ERR_WORKER_NOT_RUNNING';
        record({ kind: 'request-error', ...state.identity, label, requested, retired, error: String(error), code: error.code });
        if (!retired) errors.push(String(error));
      } finally { clearTimeout(timer); }
    }
    record({ kind: 'boundary-complete', label, liveChildren: [...workers.values()].filter(w => !w.exited).length });
  }
  async function sample(label) {
    if (stopped) throw Error('CHILD_OBSERVER_STOPPED');
    if (pending) {
      if (label.boundary === 'periodic') { skippedPeriodic++; return; }
      await pending;
    }
    const work = capture(label); pending = work;
    try { await work; } finally { if (pending === work) pending = undefined; }
  }
  const timer = setInterval(() => { void sample({ boundary: 'periodic' }).catch(e => errors.push(String(e))); }, limits.intervalMs); timer.unref();
  return { sample, async stop() {
    if (stopped) throw Error('CHILD_OBSERVER_ALREADY_STOPPED');
    clearInterval(timer);
    if (pending) await pending;
    await sample({ boundary: 'final' });
    stopped = true; process.off('worker', onWorker);
    const result = { identity: 'engine-native-control-child-worker-attribution/1', status: errors.length || overflow ? 'INCOMPLETE' : 'RECORDED_DIAGNOSTIC',
      pid: process.pid, parentThreadId: threadId, versions: process.versions, limits, created, skippedPeriodic, overflow, errors, rows,
      qualification: 'NOT_RUN', forcedGc: false };
    let encoded = JSON.stringify(result, null, 2);
    if (Buffer.byteLength(encoded) > limits.maximumBytes) { result.status = 'INCOMPLETE'; result.errors.push('CHILD_OBSERVER_BYTES'); encoded = JSON.stringify(result, null, 2); }
    await writeFile(join(out, 'child-workers.json'), encoded);
    return result;
  } };
}
