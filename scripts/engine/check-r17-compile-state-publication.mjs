import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { commandError } from '../../studio/commands/command-result.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const profilePath = 'docs/testing/R17-COMPILE-STATE-DIAGNOSTICS-v1.json', profile = readJson(profilePath), source = readJson(profile.sourceProfile), fixture = readJson(profile.fixture);
const parent = resolve('artifacts/engine-functional/r17-compile-state-publication'); mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-')), artifacts = [], rows = [];
const expected = [{ line: 3, column: 52, endLine: 3, endColumn: 53 }, { line: 4, column: 23, endLine: 4, endColumn: 24 }].map(position => ({ code: 'TS1109', message: 'Expression expected.', severity: 'error', tick: 0, phase: 'game-runtime', systemId: null, objectId: null, moduleId: null, file: source.path, ...position, locationStatus: 'AVAILABLE', diagnosticsStatus: 'COMPLETE' }));
const deps = await build({ entryPoints: [process.argv[1], 'studio/workspace/runtime-session-worker.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const inputs = new Set([process.argv[1], profilePath, profile.contract, profile.sourceProfile, profile.fixture, ...Object.keys(deps.metafile.inputs), 'target/debug/kernelctl.exe', 'target/debug/game-runtime.exe', 'target/debug/ai-game-player.exe', 'third-party/ai-game-sans-sc/AIGameSansSC.ttf']);
const jobs = fixture.presets.map(seed => {
  const root = join(out, seed.preset); mkdirSync(root);
  for (const [p, h] of Object.entries(seed.sourceHashes)) { const original = join(seed.root, p), target = join(root, p); assert.equal(hashFile(original), h); mkdirSync(dirname(target), { recursive: true }); copyFileSync(original, target); inputs.add(original); inputs.add(target); }
  return { root, seed };
});
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'compile-state-publication', 'BASELINE', jobs.map(({ root, seed }) => ({ id: `${seed.preset}/publication-detachment-and-noncompiler-failure`, async run() {
  const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe'), worldRuntimePath: resolve('target/debug/game-runtime.exe'), playerExecutablePath: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') });
  const row = { preset: seed.preset, root, events: [] }; rows.push(row);
  const path = join(root, source.path), original = readFileSync(path), audioPath = join(root, 'assets/neutral-tone.wav'), audio = readFileSync(audioPath);
  const off = registry.onRuntimeUpdate(event => {
    row.events.push(structuredClone(event));
    if (event.status === 'failed' && event.diagnostics?.[0]) { event.diagnostics[0].file = 'observer-mutation.ts'; event.diagnostics[0].line = 999; }
  });
  const call = async (name, args = {}) => (await registry.executeAsync(name, args)).data;
  const start = { ticks: 1, continuous: false, recordInputs: false, seed: 1701 };
  try {
    writeFileSync(path, source.source);
    await assert.rejects(registry.executeAsync('runtime.start', start), { code: 'NATIVE_COMPILE_FAILED' });
    const events = row.events.filter(e => e.status === 'failed'); assert(events.length > 0);
    for (const event of events) assert.deepEqual(event.diagnostics, expected);
    row.failedSnapshot = registry.snapshot().runtime; row.failedQuery = await call('runtime.read_state');
    assert.deepEqual(row.failedSnapshot.diagnostics, expected); assert.deepEqual(row.failedQuery.diagnostics, expected);
    row.failedSnapshot.diagnostics[0].message = 'snapshot consumer mutation';
    row.repeatedSnapshot = registry.snapshot().runtime; assert.deepEqual(row.repeatedSnapshot.diagnostics, expected);
    writeFileSync(path, original);
    row.recovered = await call('runtime.start', start); assert.equal(row.recovered.tick, 1); assert.deepEqual(row.recovered.diagnostics, []);
    await call('runtime.stop');
    const changed = Buffer.from(audio); changed[44] ^= 1; writeFileSync(audioPath, changed);
    try { await call('runtime.start', start); assert.fail('Expected actual resource hash rejection'); }
    catch (error) { row.resourceError = commandError(error); assert.equal(row.resourceError.code, 'NATIVE_RESOURCE_HASH_MISMATCH'); }
    row.resourceState = await call('runtime.read_state');
    assert.deepEqual(row.resourceState.diagnostics, [{ code: row.resourceError.code, message: row.resourceError.message, severity: 'error', tick: 0, phase: 'game-runtime', systemId: null, objectId: null, moduleId: null, file: '', line: 0, column: 0 }]);
    assert.equal(row.resourceState.status, 'failed'); assert.equal(row.resourceState.sessionId, undefined);
    writeFileSync(audioPath, audio); row.final = await call('runtime.start', start); assert.equal(row.final.tick, 1); assert.deepEqual(row.final.diagnostics, []);
    row.stopped = await call('runtime.stop'); assert.equal(row.stopped.status, 'stopped'); assert.deepEqual(row.stopped.diagnostics, []);
    row.sourceRestored = Object.entries(seed.sourceHashes).every(([p, h]) => hashFile(join(root, p)) === h); assert(row.sourceRestored);
    row.status = 'PASS'; return { compileFailurePublications: events.length, detachedObserverAndSnapshot: true, resourceFailureUnchanged: true, recoveredTicks: 2, sourceRestored: true };
  } catch (error) { row.status = 'FAIL'; row.error = String(error.stack ?? error); throw error; }
  finally {
    writeFileSync(path, original); writeFileSync(audioPath, audio); off();
    try { await registry.executeAsync('runtime.stop'); } finally { registry.dispose(); await NativeSessionHost.shutdownIdleWorkers(); }
    row.idleResidency = NativeSessionHost.poolResidency;
    const file = join(out, 'observations.json'); writeFileSync(file, JSON.stringify(rows, null, 2) + '\n'); if (!artifacts.includes(file)) artifacts.push(file);
  }
} })), [...inputs], () => artifacts);
