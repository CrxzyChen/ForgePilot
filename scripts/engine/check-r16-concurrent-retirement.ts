import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setImmediate as immediate } from 'node:timers/promises';
import { Worker } from 'node:worker_threads';
import { buildSync } from 'esbuild';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { NativeStudioRuntime } from '../../studio/workspace/runtime-control-service.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { NativeUiSessionOwnerV2 } from '../../studio/runtime-host/native-ui-session-owner-v2.ts';
import { NativeUiSessionOwner } from '../../studio/runtime-host/native-ui-session-owner.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { runEngineGate } from './evidence.ts';

const baseline = process.argv.includes('--baseline');
const rust = verifiedRustRegression();
const base = resolve('artifacts/engine-functional/r16-concurrent-retirement');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const manager = new ProjectManager({ templateRoot: resolve('templates'), storageDirectory: join(out, 'studio'), engineVersion: 'test' });
const project = manager.createProject({ parentDirectory: out, directoryName: 'project', name: 'Concurrent retirement', preset: 'empty-2d', initializeGit: false });
cpSync(resolve('fixtures/r10/native-project'), project.root, { recursive: true });
const executable = resolve('target/debug/game-runtime.exe');
const source = buildSync({ entryPoints: [import.meta.filename, 'studio/workspace/runtime-session-worker.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: 'unused', metafile: true, logLevel: 'silent' });
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>(yes => { resolve = yes; });
  return { promise, resolve };
};
async function flush() { for (let i = 0; i < 20; i++) await immediate(); }

async function race(kind: 'stop' | 'restart' | 'supersede' | 'publish') {
  let failPublication = false;
  const runtime = new NativeStudioRuntime(project.root, executable, () => {
    if (failPublication) { failPublication = false; throw Error('CONTROLLED_PUBLICATION_FAILURE'); }
  });
  // Save the exact method for restoration; invoke it with its original receiver.
  // oxlint-disable-next-line typescript/unbound-method
  const originalOpen = NativeSessionHost.open;
  let opened: Awaited<ReturnType<typeof originalOpen>> | undefined;
  let opens = 0;
  NativeSessionHost.open = async (...args) => { opens++; return (opened = await Reflect.apply(originalOpen, NativeSessionHost, args)); };
  const gate = deferred();
  const operations: Promise<unknown>[] = [];
  try {
    await runtime.execute('runtime.start', { continuous: false });
    const host = opened!;
    const close = host.close.bind(host);
    host.close = async (...args) => { await gate.promise; return close(...args); };
    let firstDone = false, nextDone = false;
    failPublication = kind === 'publish';
    const first = runtime.stop();
    operations.push((kind === 'publish' ? first.catch(error => error.message) : first).finally(() => { firstDone = true; }));
    if (kind === 'supersede') operations.push(runtime.execute('runtime.start', { continuous: false }).catch(error => ({ rejected: error.code })));
    const onlyStop = kind === 'stop' || kind === 'publish';
    operations.push((onlyStop ? runtime.stop() : runtime.execute('runtime.start', { continuous: false })).finally(() => { nextDone = true; }));
    await flush();
    const before = { firstDone, nextDone, opens, oldPid: host.pid, status: runtime.summary().status };
    // Always release the owned native host before assertions, including baseline failures.
    gate.resolve();
    const outcomes = await Promise.all(operations);
    await runtime.stop();
    assert.equal(before.firstDone, false);
    assert.equal(before.nextDone, false, 'A subsequent lifecycle operation acknowledged retirement early');
    assert.equal(before.opens, 1, 'A new native session opened before the old host retired');
    assert.equal(opens, onlyStop ? 1 : 2);
    if (kind === 'supersede') assert.deepEqual(outcomes[1], { rejected: 'RUNTIME_SESSION_STALE' });
    if (kind === 'publish') assert.equal(outcomes[0], 'CONTROLLED_PUBLICATION_FAILURE');
    return { before, opens, outcomes: kind === 'supersede' ? outcomes[1] : undefined, stopped: runtime.summary().status };
  } finally {
    gate.resolve();
    await Promise.allSettled(operations);
    await runtime.stop();
    NativeSessionHost.open = originalOpen;
    await NativeSessionHost.shutdownIdleWorkers();
  }
}

async function failureDrain() {
  const runtime = new NativeStudioRuntime(project.root, executable, () => {});
  // Captured only for restoring the prototype, never invoked unbound.
  // oxlint-disable-next-line typescript/unbound-method
  const originalClose = NativeUiSessionOwnerV2.prototype.close;
  const gate = deferred();
  let calls = 0, settled = false;
  NativeUiSessionOwnerV2.prototype.close = function () {
    calls++;
    return calls === 1 ? Promise.reject(Error('CONTROLLED_RETIREMENT_FAILURE')) : gate.promise;
  };
  let first: Promise<unknown> | undefined, second: Promise<unknown> | undefined;
  try {
    first = runtime.stop().catch(error => error.message);
    second = runtime.stop().catch(error => error.message).finally(() => { settled = true; });
    await flush();
    const early = settled;
    gate.resolve();
    const results = await Promise.all([first, second]);
    assert.equal(early, false);
    assert.deepEqual(results, ['CONTROLLED_RETIREMENT_FAILURE', 'CONTROLLED_RETIREMENT_FAILURE']);
    return { early, results };
  } finally {
    gate.resolve();
    await Promise.allSettled([first, second]);
    NativeUiSessionOwnerV2.prototype.close = originalClose;
    await runtime.stop();
  }
}

async function siblingFailureDrain() {
  const runtime = new NativeStudioRuntime(project.root, executable, () => {});
  // Captured only for restoring the prototypes, never invoked unbound.
  // oxlint-disable-next-line typescript/unbound-method
  const originalLegacy = NativeUiSessionOwner.prototype.close;
  // oxlint-disable-next-line typescript/unbound-method
  const originalCurrent = NativeUiSessionOwnerV2.prototype.close;
  const gate = deferred();
  NativeUiSessionOwner.prototype.close = () => gate.promise;
  NativeUiSessionOwnerV2.prototype.close = () => Promise.reject(Error('CONTROLLED_UI_RETIREMENT_FAILURE'));
  let settled = false;
  const closing = runtime.stop().catch(error => error.message).finally(() => { settled = true; });
  try {
    await flush();
    const early = settled;
    gate.resolve();
    const result = await closing;
    assert.equal(early, false, 'A failing UI owner bypassed its still-closing sibling');
    assert.equal(result, 'CONTROLLED_UI_RETIREMENT_FAILURE');
    return { early, result };
  } finally {
    gate.resolve();
    await closing;
    NativeUiSessionOwner.prototype.close = originalLegacy;
    NativeUiSessionOwnerV2.prototype.close = originalCurrent;
    await runtime.stop();
  }
}

async function failedHostOwnership() {
  const runtime = new NativeStudioRuntime(project.root, executable, () => {});
  // Preserve the exact composition method and call it with its original receiver.
  // oxlint-disable-next-line typescript/unbound-method
  const originalOpen = NativeSessionHost.open;
  let firstHost: Awaited<ReturnType<typeof originalOpen>> | undefined;
  let realClose: (() => Promise<void>) | undefined;
  let opens = 0, closeAttempts = 0, allowClose = false, retired = false;
  const openedBeforeRetirement: number[] = [];
  NativeSessionHost.open = async (...args) => {
    opens++;
    if (firstHost && !retired) openedBeforeRetirement.push(opens);
    const host = await Reflect.apply(originalOpen, NativeSessionHost, args);
    if (!firstHost) firstHost = host;
    return host;
  };
  try {
    await runtime.execute('runtime.start', { continuous: false });
    const host = firstHost!;
    const originalClose = host.close.bind(host);
    realClose = () => originalClose('retire-compiler');
    // The real native host remains alive until its actual close is allowed.
    host.close = async () => {
      closeAttempts++;
      if (!allowClose) throw Error('CONTROLLED_HOST_RETIREMENT_FAILURE');
      await realClose!(); retired = true;
    };
    const stopped = await runtime.stop().then(() => 'unexpected-success', e => e.message);
    const failedState = runtime.summary();
    const restarted = await runtime.execute('runtime.restart', { continuous: false }).then(() => 'unexpected-success', e => e.message);
    const attemptsBeforeRecovery = closeAttempts;
    const opensBeforeRecovery = opens;
    allowClose = true;
    await runtime.execute('runtime.restart', { continuous: false });
    const recovered = runtime.summary();
    await runtime.stop();
    const observed = { stopped, restarted, failedState, attemptsBeforeRecovery, opensBeforeRecovery,
      openedBeforeRetirement, opens, retired, recovered: { status: recovered.status, tick: recovered.tick } };
    assert.equal(stopped, 'CONTROLLED_HOST_RETIREMENT_FAILURE');
    assert.equal(failedState.status, 'failed', JSON.stringify(observed));
    assert(failedState.diagnostics?.some(d => d.code === 'NATIVE_RETIREMENT_FAILED'));
    assert.equal(restarted, 'CONTROLLED_HOST_RETIREMENT_FAILURE', JSON.stringify(observed));
    assert.equal(opensBeforeRecovery, 1);
    assert.equal(attemptsBeforeRecovery, 2);
    assert.deepEqual(openedBeforeRetirement, []);
    assert.equal(opens, 2);
    assert(retired);
    assert.equal(recovered.status, 'paused');
    assert.equal(recovered.tick, 1);
    return observed;
  } finally {
    allowClose = true;
    await realClose?.();
    await runtime.stop();
    NativeSessionHost.open = originalOpen;
    await NativeSessionHost.shutdownIdleWorkers();
  }
}

async function workerTerminationRetry(mode: 'synchronous' | 'asynchronous') {
  const runtime = new NativeStudioRuntime(project.root, executable, () => {});
  // Exact methods are restored; calls below retain their original receivers.
  // oxlint-disable-next-line typescript/unbound-method
  const terminate = Worker.prototype.terminate;
  // oxlint-disable-next-line typescript/unbound-method
  const open = NativeSessionHost.open;
  let worker: Worker | undefined;
  let terminationCalls = 0, opens = 0;
  const nextOpenThreadIds: number[] = [];
  NativeSessionHost.open = async (...args) => {
    opens++;
    if (worker) nextOpenThreadIds.push(worker.threadId);
    return Reflect.apply(open, NativeSessionHost, args);
  };
  Worker.prototype.terminate = function () {
    terminationCalls++;
    if (!worker) {
      // Retain this concrete worker for thread-lifetime assertions after failure.
      // oxlint-disable-next-line typescript/no-this-alias
      worker = this;
      const error = Error('CONTROLLED_WORKER_TERMINATION_FAILURE');
      if (mode === 'synchronous') throw error;
      return Promise.reject(error);
    }
    return Reflect.apply(terminate, this, []);
  };
  try {
    await runtime.execute('runtime.start', { continuous: false });
    const failed = await runtime.stop().then(() => 'unexpected-success', error => error.message);
    const afterFailure = { status: runtime.summary().status, threadId: worker?.threadId, terminationCalls, opens };
    const recovered = await runtime.execute('runtime.restart', { continuous: false }).then(() => 'recovered', error => error.message);
    const afterRetry = { status: runtime.summary().status, threadId: worker?.threadId, terminationCalls, opens, nextOpenThreadIds };
    assert.equal(failed, 'CONTROLLED_WORKER_TERMINATION_FAILURE');
    assert.equal(afterFailure.status, 'failed');
    assert(afterFailure.threadId! > 0);
    assert.equal(recovered, 'recovered', JSON.stringify({ mode, afterFailure, afterRetry }));
    assert.equal(afterRetry.threadId, -1);
    assert.equal(afterRetry.terminationCalls, 2);
    assert.equal(afterRetry.opens, 2);
    assert.deepEqual(nextOpenThreadIds, [-1]);
    assert.equal(afterRetry.status, 'paused');
    return { mode, afterFailure, afterRetry };
  } finally {
    Worker.prototype.terminate = terminate;
    NativeSessionHost.open = open;
    // Baseline failure leaves a real worker alive; retire it without claiming
    // this explicit test cleanup was a successful product retry.
    if (worker && worker.threadId !== -1) await Reflect.apply(terminate, worker, []);
    await runtime.stop().catch(error => {
      assert.equal(error.message, 'CONTROLLED_WORKER_TERMINATION_FAILURE');
    });
    await NativeSessionHost.shutdownIdleWorkers();
  }
}

await runEngineGate('R16', 'r16-game-ui-audio/1', 'concurrent-retirement', baseline ? 'BASELINE' : 'CONCURRENT_NATIVE_RETIREMENT_NOT_RSS_QUALIFICATION', [
  { id: 'second-stop-waits-for-detached-native-host', run: () => race('stop') },
  { id: 'restart-waits-before-opening-next-native-host', run: () => race('restart') },
  { id: 'latest-start-wins-after-shared-retirement', run: () => race('supersede') },
  { id: 'failed-prior-retirement-waits-for-other-owners-and-propagates', run: failureDrain },
  { id: 'failed-ui-retirement-drains-sibling-owner', run: siblingFailureDrain },
  { id: 'failed-native-owner-retained-until-acknowledged-recovery', run: failedHostOwnership },
  { id: 'throwing-publication-cannot-bypass-native-retirement', run: () => race('publish') },
  { id: 'asynchronous-worker-termination-failure-retries-before-restart', run: () => workerTerminationRetry('asynchronous') },
  { id: 'synchronous-worker-termination-failure-retries-before-restart', run: () => workerTerminationRetry('synchronous') },
], [...Object.keys(source.metafile.inputs), 'docs/testing/R16-CONCURRENT-RETIREMENT.json', 'docs/testing/R16-FAILED-RETIREMENT-OWNERSHIP.json', 'docs/testing/R16-WORKER-RETIREMENT-RETRY.json', 'package-lock.json', rust.report, ...Object.keys(rust.binaries),
  ...readdirSync(project.root, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name)),
]);
