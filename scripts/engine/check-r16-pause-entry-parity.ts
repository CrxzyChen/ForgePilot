import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { buildSync } from 'esbuild';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { NativeSessionHost } from '../../studio/runtime-host/native-session-host.ts';
import { executeWorkspaceCommand } from '../../studio/electron/workspace-command-bridge.ts';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { runEngineGate } from './evidence.ts';

const rust = verifiedRustRegression();
const base = resolve('artifacts/engine-functional/r16-pause-entry-parity');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const manager = new ProjectManager({ templateRoot: resolve('templates'), storageDirectory: join(out, 'studio'), engineVersion: 'test' });
const project = manager.createProject({ parentDirectory: out, directoryName: 'project', name: 'Pause entry parity', preset: 'empty-2d', initializeGit: false });
cpSync(resolve('fixtures/r10/native-project'), project.root, { recursive: true });
const source = buildSync({ entryPoints: [import.meta.filename, 'studio/server/engine-mcp-server.ts', 'studio/workspace/runtime-session-worker.ts', 'scripts/engine/r16-pause-entry-hook.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: 'unused', metafile: true, logLevel: 'silent' });
type State = { status: string; sessionId: string; generation: number; tick: number };

async function mcp(failure: boolean) {
  const directory = mkdtempSync(join(out, 'mcp-'));
  const client = nativeMcpClient(project.root, undefined, process.execPath, {
    command: process.execPath,
    args: ['--import', pathToFileURL(resolve('scripts/engine/r16-pause-entry-hook.ts')).href, resolve('studio/server/engine-mcp-server.ts'), '--project', project.root],
    env: { R16_PAUSE_TEST_DIRECTORY: directory, R16_PAUSE_TEST_FAILURE: failure ? '1' : '0' },
  });
  const operations: Promise<unknown>[] = [];
  try {
    await client.call('runtime.run', { continuous: false });
    const before = await client.call<State>('runtime.read_state', {});
    const advancing = client.call('runtime.advance_ticks', { sessionId: before.sessionId, generation: before.generation, expectedTick: before.tick, ticks: 3 }, failure);
    operations.push(advancing.catch(error => ({ error: String(error) })));
    for (let i = 0; !existsSync(join(directory, 'entered.json')); i++) {
      assert(i < 1500, 'Controlled MCP advance was not entered');
      await delay(10);
    }
    let settled = false;
    const pausing = client.call<State>('runtime.pause', {}, failure).finally(() => { settled = true; });
    operations.push(pausing.catch(error => ({ error: String(error) })));
    // Requests are written in order. This reply proves the earlier pause call
    // has been dispatched; no arbitrary sleep establishes pending completion.
    const during = await client.call<State>('runtime.read_state', {});
    const early = settled;
    writeFileSync(join(directory, 'release.json'), '{}');
    const result = await pausing;
    await advancing;
    const after = await client.call<State>('runtime.read_state', {});
    assert.equal(early, false, 'MCP pause acknowledged before native completion');
    assert.equal(during.tick, before.tick);
    assert.equal(during.status, 'paused');
    if (failure) {
      assert.match(JSON.stringify(result), /CONTROLLED_MCP_ADVANCE_FAILURE/);
      assert.equal(after.status, 'failed');
    } else {
      assert.equal(result.tick, before.tick + 3);
      assert.equal(after.tick, result.tick);
      assert.equal(after.status, 'paused');
    }
    return { failure, early, before, during, result, after };
  } finally {
    writeFileSync(join(directory, 'release.json'), '{}');
    await Promise.allSettled(operations);
    try { await client.call('runtime.stop', {}); }
    finally { await client.close(); }
  }
}

async function local(kind: 'workbench' | 'live') {
  const owner = new StudioCommandRegistry({ projectRoot: project.root, kernelCliPath: resolve('target/debug/kernelctl.exe'), worldRuntimePath: resolve('target/debug/game-runtime.exe') });
  // Retain original method only for receiver-preserving delegation/restoration.
  // oxlint-disable-next-line typescript/unbound-method
  const open = NativeSessionHost.open;
  let host: NativeSessionHost | undefined;
  NativeSessionHost.open = async (...args) => (host = await Reflect.apply(open, NativeSessionHost, args));
  let release!: () => void;
  const gate = new Promise<void>(yes => { release = yes; });
  let entered!: () => void;
  const entry = new Promise<void>(yes => { entered = yes; });
  const operations: Promise<unknown>[] = [];
  try {
    await owner.executeAsync('runtime.start', { continuous: false });
    const before = owner.snapshot().runtime;
    const advance = host!.advanceSummary.bind(host);
    host!.advanceSummary = async (...args) => { entered(); await gate; return advance(...args); };
    const advancing = owner.executeAsync('runtime.advance_ticks', { sessionId: before.sessionId, generation: before.generation, expectedTick: before.tick, ticks: 3 });
    operations.push(advancing);
    await Promise.race([entry, advancing.then(() => { throw Error('Advance did not reach controlled boundary'); })]);
    let settled = false;
    const pausing = (kind === 'workbench'
      ? executeWorkspaceCommand(owner, 'runtime.pause', {}, () => true).then(result => result.runtime!)
      : owner.executeNativeLive('runtime.pause', {})).finally(() => { settled = true; });
    operations.push(pausing);
    await owner.executeNativeLive('runtime.read_state', {});
    const early = settled;
    release();
    const paused = await pausing as State;
    await advancing;
    assert.equal(early, false);
    assert.equal(paused.tick, before.tick + 3);
    assert.equal(paused.status, 'paused');
    return { kind, early, beforeTick: before.tick, pausedTick: paused.tick };
  } finally {
    release();
    await Promise.allSettled(operations);
    NativeSessionHost.open = open;
    await owner.executeAsync('runtime.stop');
    owner.dispose();
    await NativeSessionHost.shutdownIdleWorkers();
  }
}

await runEngineGate('R16', 'r16-game-ui-audio/1', 'pause-entry-parity', process.argv.includes('--baseline') ? 'BASELINE' : 'WORKBENCH_LIVE_AND_STANDALONE_MCP_PAUSE', [
  { id: 'standalone-mcp-pause-awaits-real-native-advance', run: () => mcp(false) },
  { id: 'standalone-mcp-pause-propagates-native-failure', run: () => mcp(true) },
  { id: 'workbench-command-pause-awaits-real-native-advance', run: () => local('workbench') },
  { id: 'studio-live-pause-awaits-real-native-advance', run: () => local('live') },
], [...Object.keys(source.metafile.inputs), 'docs/testing/R16-PAUSE-ENTRY-PARITY.json', 'package-lock.json', rust.report, ...Object.keys(rust.binaries),
  ...readdirSync(project.root, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name)),
]);
