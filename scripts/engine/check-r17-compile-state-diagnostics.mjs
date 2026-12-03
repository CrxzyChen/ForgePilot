import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { commandError } from '../../studio/commands/command-result.ts';
import { measurementClient } from './r17-measurement-mcp-client.mjs';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const profilePath = 'docs/testing/R17-COMPILE-STATE-DIAGNOSTICS-v1.json', profile = readJson(profilePath), sourceProfile = readJson(profile.sourceProfile), fixture = readJson(profile.fixture);
const preparedPath = process.argv[2] ?? profile.baselineDelivery, prepared = readJson(preparedPath), delivery = { ...prepared.sources, ...prepared.copied, ...prepared.hashes };
for (const [p, h] of Object.entries(delivery)) assert.equal(hashFile(p), h, p);
const base = resolve('artifacts/engine-functional/r17-compile-state-diagnostics'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), rows = [], artifacts = [];
const reference = ts.transpileModule(sourceProfile.source, { fileName: sourceProfile.path, reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, strict: true } });
const expected = (reference.diagnostics ?? []).filter(d => d.category === ts.DiagnosticCategory.Error).map(d => {
  assert(d.file && d.start !== undefined && d.length !== undefined);
  const from = d.file.getLineAndCharacterOfPosition(d.start), to = d.file.getLineAndCharacterOfPosition(d.start + d.length);
  return { path: sourceProfile.path, code: `TS${d.code}`, message: ts.flattenDiagnosticMessageText(d.messageText, '\n'), severity: 'error', source: 'typescript', location: { status: 'AVAILABLE', line: from.line + 1, column: from.character + 1, endLine: to.line + 1, endColumn: to.character + 1 } };
});
assert.equal(expected.length, 2);
const deps = await build({ entryPoints: [process.argv[1], 'studio/server/engine-mcp-server.ts', 'studio/workspace/runtime-session-worker.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const inputs = new Set([process.argv[1], profilePath, profile.contract, profile.sourceProfile, sourceProfile.contract, profile.fixture, preparedPath, process.execPath, 'node_modules/typescript/package.json', 'node_modules/typescript/lib/typescript.js', ...Object.keys(delivery), ...Object.keys(deps.metafile.inputs)]);
const jobs = fixture.presets.flatMap(seed => profile.entries.map(entry => {
  const root = join(out, seed.preset, entry); mkdirSync(root, { recursive: true });
  for (const [p, h] of Object.entries(seed.sourceHashes)) { const source = join(seed.root, p); assert.equal(hashFile(source), h); inputs.add(source); const target = join(root, p); mkdirSync(dirname(target), { recursive: true }); copyFileSync(source, target); inputs.add(target); }
  return { root, seed, entry };
}));
const preactor = join(out, 'preactor.json'); writeFileSync(preactor, JSON.stringify({ actorsStarted: 0, profile: profilePath, expected, typescriptVersion: ts.version, preparedDelivery: preparedPath, qualification: 'NOT_RUN' }, null, 2) + '\n'); inputs.add(preactor); artifacts.push(preactor);
const flush = () => { const path = join(out, 'observations.json'); writeFileSync(path, JSON.stringify(rows, null, 2) + '\n'); if (!artifacts.includes(path)) artifacts.push(path); };
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'compile-state-diagnostics', 'BASELINE', jobs.map(({ root, seed, entry }) => ({ id: `${seed.preset}/${entry}`, async run() {
  const row = { preset: seed.preset, entry, root, expected, requests: [] }; rows.push(row);
  const file = join(root, sourceProfile.path), original = readFileSync(file), wire = join(root, 'wire.jsonl');
  const registry = entry === 'human-service' ? new StudioCommandRegistry({ projectRoot: root, kernelCliPath: join(prepared.applicationRoot, 'bin/kernelctl.exe'), worldRuntimePath: join(prepared.applicationRoot, 'bin/game-runtime.exe'), playerExecutablePath: join(prepared.applicationRoot, 'bin/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') }) : null;
  const client = registry ? null : measurementClient(root, wire, entry, prepared, profile, join(root, 'compute'));
  if (client) artifacts.push(wire, wire + '-launch.json');
  async function call(command, args = {}) {
    let response;
    if (client) { const reply = (await client.call(command === 'runtime.start' ? 'runtime.run' : command, args)).reply.result; response = reply.isError ? { error: reply.structuredContent } : { value: reply.structuredContent }; }
    else { try { response = { value: (await registry.executeAsync(command, args)).data }; } catch (error) { response = { error: commandError(error) }; } }
    row.requests.push({ command, args, ...response }); return response;
  }
  try {
    writeFileSync(file, sourceProfile.source);
    row.failed = await call('runtime.start', { ticks: 1, continuous: false, recordInputs: false, seed: 1701 });
    row.failedState = await call('runtime.read_state');
    row.failedTrace = await call('runtime.read_trace', { components: [] });
    if (registry) {
      const exposed = row.failedState; row.failedState = structuredClone(exposed);
      exposed.value.diagnostics[0].file = 'consumer-mutation.ts';
      exposed.value.diagnostics[0].line = 999;
    }
    row.repeatedState = await call('runtime.read_state');
    writeFileSync(file, original);
    row.recovered = await call('runtime.start', { ticks: 1, continuous: false, recordInputs: false, seed: 1701 });
    assert(row.recovered.value, JSON.stringify(row.recovered));
    const state = row.recovered.value;
    row.advanced = await call('runtime.advance_ticks', { sessionId: state.sessionId, generation: state.generation, expectedTick: state.tick, ticks: 1 });
    row.stopped = await call('runtime.stop'); row.finalState = await call('runtime.read_state');
    row.sourceRestored = Object.entries(seed.sourceHashes).every(([p, h]) => hashFile(join(root, p)) === h); flush();
    assert.equal(row.failed.error?.code, 'NATIVE_COMPILE_FAILED'); assert.equal(row.failed.error.message, sourceProfile.path);
    assert.deepEqual(row.failed.error.details, { version: 'native-compile-diagnostics/1', path: sourceProfile.path, diagnosticsStatus: 'COMPLETE', maxReturnedBytes: 1048576, diagnostics: expected });
    const mapped = expected.map(d => ({ code: d.code, message: d.message, severity: 'error', tick: 0, phase: 'game-runtime', systemId: null, objectId: null, moduleId: null, file: d.path, line: d.location.line, column: d.location.column, endLine: d.location.endLine, endColumn: d.location.endColumn, locationStatus: 'AVAILABLE', diagnosticsStatus: 'COMPLETE' }));
    for (const state of [row.failedState, row.failedTrace, row.repeatedState]) assert.deepEqual(state.value.diagnostics, mapped);
    assert.deepEqual(row.recovered.value.diagnostics, []); assert.deepEqual(row.advanced.value.diagnostics, []); assert.deepEqual(row.finalState.value.diagnostics, []);
    assert.equal(row.failedState.value?.status, 'failed'); assert.equal(row.failedState.value.sessionId, undefined);
    assert.equal(row.recovered.value.status, 'paused'); assert.equal(row.recovered.value.tick, 1); assert.equal(row.advanced.value?.tick, 2);
    assert.equal(row.finalState.value?.status, 'stopped'); assert.equal(row.finalState.value.sessionId, undefined); assert(row.sourceRestored);
    row.status = 'PASS'; return { diagnostics: 2, failedOwnerNotActive: true, recoveredTicks: 2, sourceRestored: true, stopped: true };
  } catch (error) { row.status = 'FAIL'; row.assertion = String(error.stack ?? error); throw error; }
  finally {
    writeFileSync(file, original);
    try { if (registry) { await registry.executeAsync('runtime.stop'); registry.dispose(); await NativeSessionHost.shutdownIdleWorkers(); row.idleResidency = NativeSessionHost.poolResidency; } if (client) await client.close(); }
    finally { flush(); }
  }
} })), [...inputs], () => artifacts);
