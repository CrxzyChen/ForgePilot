import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setImmediate as immediate } from 'node:timers/promises';
import { buildSync } from 'esbuild';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { NativeStudioRuntime } from '../../studio/workspace/runtime-control-service.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { runEngineGate } from './evidence.ts';

const rust = verifiedRustRegression();
const base = resolve('artifacts/engine-functional/r16-pause-completion');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const manager = new ProjectManager({ templateRoot: resolve('templates'), storageDirectory: join(out, 'studio'), engineVersion: 'test' });
const project = manager.createProject({ parentDirectory: out, directoryName: 'project', name: 'Pause completion', preset: 'empty-2d', initializeGit: false });
cpSync(resolve('fixtures/r10/native-project'), project.root, { recursive: true });
const source = buildSync({ entryPoints: [import.meta.filename, 'studio/workspace/runtime-session-worker.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: 'unused', metafile: true, logLevel: 'silent' });
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(yes => { resolve = yes; });
  return { promise, resolve };
}

async function check(mode: 'complete' | 'concurrent' | 'failure' | 'stop') {
  const runtime = new NativeStudioRuntime(project.root, resolve('target/debug/game-runtime.exe'), () => {});
  // Save only for receiver-preserving delegation and restoration.
  // oxlint-disable-next-line typescript/unbound-method
  const open = NativeSessionHost.open;
  let host: NativeSessionHost | undefined;
  NativeSessionHost.open = async (...args) => (host = await Reflect.apply(open, NativeSessionHost, args));
  const entered = deferred(), release = deferred();
  const operations: Promise<unknown>[] = [];
  try {
    await runtime.execute('runtime.start', { continuous: false });
    const advance = host!.advanceSummary.bind(host);
    host!.advanceSummary = async (...args) => {
      entered.resolve();
      await release.promise;
      if (mode === 'failure') throw Error('CONTROLLED_ADVANCE_FAILURE');
      return advance(...args);
    };
    const before = runtime.summary();
    const beforeTick = before.tick;
    const advancing = runtime.execute('runtime.advance_ticks', { ticks: 3, sessionId: before.sessionId, generation: before.generation, expectedTick: before.tick }).then(() => 'complete', error => error.code ?? error.message);
    operations.push(advancing);
    await Promise.race([entered.promise, advancing.then(result => { throw Error(`Advance never reached controlled boundary: ${result}`); })]);
    let settled = 0;
    const pause = () => runtime.execute('runtime.pause', {}).then(
      value => ({ status: 'resolved', tick: (value as { tick: number }).tick }),
      error => ({ status: 'rejected', error: error.code ?? error.message }),
    ).finally(() => { settled++; });
    const paused = pause();
    operations.push(paused);
    const second = mode === 'concurrent' ? pause() : undefined;
    if (second) operations.push(second);
    for (let i = 0; i < 20; i++) await immediate();
    const early = settled;
    const stopping = mode === 'stop' ? runtime.stop() : undefined;
    if (stopping) operations.push(stopping);
    release.resolve();
    const result = await paused;
    const secondResult = await second;
    const advanceResult = await advancing;
    await stopping;
    const after = runtime.summary();
    assert.equal(early, 0, 'Async pause acknowledged an in-flight native advance');
    if (mode === 'failure') {
      assert.deepEqual(result, { status: 'rejected', error: 'CONTROLLED_ADVANCE_FAILURE' });
      assert.equal(after.status, 'failed');
    } else if (mode === 'stop') {
      assert.equal(result.status, 'rejected');
      assert.equal(after.status, 'stopped');
    } else {
      assert.deepEqual(result, { status: 'resolved', tick: beforeTick + 3 });
      if (second) assert.deepEqual(secondResult, result);
      assert.equal(after.tick, beforeTick + 3);
      assert.equal(after.status, 'paused');
      await new Promise(yes => setTimeout(yes, 70));
      assert.equal(runtime.summary().tick, after.tick);
    }
    return { mode, early, beforeTick, result, secondResult, advanceResult, after: { status: after.status, tick: after.tick } };
  } finally {
    release.resolve();
    await Promise.allSettled(operations);
    NativeSessionHost.open = open;
    await runtime.stop();
    await NativeSessionHost.shutdownIdleWorkers();
  }
}

await runEngineGate('R16', 'r16-game-ui-audio/1', 'pause-completion', process.argv.includes('--baseline') ? 'BASELINE' : 'ADMITTED_ADVANCE_PAUSE_COMPLETION', [
  { id: 'pause-awaits-all-three-admitted-ticks', run: () => check('complete') },
  { id: 'concurrent-pauses-await-same-advance', run: () => check('concurrent') },
  { id: 'pause-propagates-admitted-advance-failure', run: () => check('failure') },
  { id: 'stop-supersedes-pending-pause', run: () => check('stop') },
], [...Object.keys(source.metafile.inputs), 'docs/testing/R16-PAUSE-COMPLETION.json', 'package-lock.json', rust.report, ...Object.keys(rust.binaries),
  ...readdirSync(project.root, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name)),
]);
