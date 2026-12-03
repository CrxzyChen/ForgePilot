import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { referenceMachine } from './reference-machine.ts';
import { measurementClient } from './r17-measurement-mcp-client.mjs';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const profilePath = 'docs/testing/R17-BUILD-REPLAY-BASELINE-v2.json', profile = readJson(profilePath);
const preparedPath = process.argv[2] ?? profile.preparedDelivery;
const fixture = readJson(profile.fixture), prepared = readJson(preparedPath), policy = readJson(profile.policy), contract = readJson(profile.contract);
assert.equal(policy.identity, 'engine-acceptance-policy/2'); assert.equal(fixture.version, 'r17-neutral-authoring-source/5');
assert.equal(profile.coldBuildDeadlineMs, contract.budget.coldProjectBuildDeadlineMs);
assert.equal(profile.hotP95TargetMs, contract.budget.warmSemanticOperationP95Ms);
assert.equal(profile.warmOperations, 8); assert.equal(profile.measuredOperations, 24);
const preparedBindings = { ...prepared.sources, ...prepared.copied, ...prepared.hashes };
for (const [p, h] of Object.entries(preparedBindings)) assert.equal(hashFile(p), h, p);
const oracleGate = readJson(profile.oracle), oraclePath = Object.keys(oracleGate.artifactHashes).find(p => p.endsWith('observations.json'));
assert.equal(hashFile(oraclePath), oracleGate.artifactHashes[oraclePath]);
const oracleRows = readJson(oraclePath);
const base = resolve('artifacts/engine-functional/r17-build-replay-baseline-v2'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), artifacts = [], samples = [], cells = [];
const put = (name, value) => { const p = join(out, name); writeFileSync(p, JSON.stringify(value, null, 2) + '\n'); if (!artifacts.includes(p)) artifacts.push(p); return p; };
const sources = [process.argv[1], profilePath, profile.policy, profile.contract, profile.fixture, preparedPath, profile.oracle, oraclePath,
  process.execPath, 'package-lock.json', 'target/debug/kernelctl.exe', 'target/debug/game-runtime.exe', 'target/debug/ai-game-player.exe',
  'third-party/ai-game-sans-sc/AIGameSansSC.ttf', ...Object.keys(preparedBindings)];
const deps = await build({ entryPoints: [process.argv[1], 'studio/server/engine-mcp-server.ts', 'studio/workspace/compute-service-host.ts'], bundle: true,
  platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
sources.push(...Object.keys(deps.metafile.inputs));
const stats = values => { const v = values.toSorted((a, b) => a - b); return { n: v.length, p50: v[Math.ceil(v.length * .5) - 1], p95: v[Math.ceil(v.length * .95) - 1], max: v.at(-1), exceedances: v.filter(ms => ms > profile.hotP95TargetMs).length }; };
function summaries() {
  return cells.flatMap(cell => ['warm', 'measured'].flatMap(phase => profile.hotCategories.map(category => {
    const rows = samples.filter(s => s.cell === cell.id && s.phase === phase && s.category === category);
    const timing = stats(rows.map(r => r.ms));
    return { cell: cell.id, phase, category, ...timing, completed: rows.filter(r => r.status === 'PASS').length,
      targetMs: profile.hotP95TargetMs, baselineBudget: rows.length ? (timing.p95 <= profile.hotP95TargetMs ? 'WITHIN_TARGET' : 'EXCEEDS_TARGET') : 'NOT_RUN', qualification: 'NOT_RUN' };
  })));
}
function flush() { put('samples.json', { samples, groups: summaries(), dimensions: profile.dimensions, qualification: 'NOT_RUN' }); }
function sourceHashes(root, seed) {
  const files = Object.keys(seed.sourceHashes);
  if (existsSync(join(root, 'replays/smoke.input.json')) && !files.includes('replays/smoke.input.json')) files.push('replays/smoke.input.json');
  return Object.fromEntries(files.map(p => [p, hashFile(join(root, p))]));
}
for (const mode of profile.entries) for (const preset of profile.presets) {
  const seed = fixture.presets.find(s => s.preset === preset), expected = oracleRows.find(r => r.preset === preset && r.first).first.hashes.map(h => h.sha256);
  assert.equal(expected.length, 24);
  for (const [p, h] of Object.entries(seed.sourceHashes)) { assert.equal(hashFile(join(seed.root, p)), h, p); sources.push(join(seed.root, p)); }
  const roots = {};
  for (const role of [...profile.coldBuildProfiles, 'hot']) {
    const root = join(out, mode, preset, role); mkdirSync(root, { recursive: true });
    for (const p of Object.keys(seed.sourceHashes)) { const target = join(root, p); mkdirSync(dirname(target), { recursive: true }); copyFileSync(join(seed.root, p), target); }
    if (role === 'hot') {
      const recipe = { version: 'native-project-replay/1', seed: 1701, ticks: 24,
        inputs: Array.from({ length: 24 }, (_, tick) => ({ tick, action: 'input:neutral', phase: 'value', value: tick % 5 })), expectedHashes: expected };
      mkdirSync(join(root, 'replays'), { recursive: true });
      writeFileSync(join(root, 'replays/smoke.input.json'), JSON.stringify(recipe, null, 2) + '\n');
      sources.push(join(root, 'replays/smoke.input.json'));
    }
    sources.push(...Object.keys(seed.sourceHashes).map(p => join(root, p)));
    roots[role] = { path: root, hashes: sourceHashes(root, seed) };
  }
  const scene = readJson(join(seed.root, 'scenes/main.game.json'));
  cells.push({ id: `${mode}/${preset}`, mode, preset, seed, expected, roots, expectedComponentTypes: [...new Set(scene.objects.flatMap(o => o.components.map(c => c.type)))].sort((a, b) => a < b ? -1 : a > b ? 1 : 0) });
}
const preactor = put('preactor.json', { identity: profile.identity, actorsStarted: 0, profile: profilePath, preparedDelivery: preparedPath, hardware: referenceMachine(),
  observerVersions: process.versions, packagedVersions: prepared.runtimeVersions,
  hashes: Object.fromEntries([...new Set(sources)].map(p => [p, hashFile(p)])), cells, dimensions: profile.dimensions, qualification: 'NOT_RUN' });
const cases = [];
function clientFor(cell, role) {
  const transcript = join(out, `${cell.mode}-${cell.preset}-${role}-wire.jsonl`);
  artifacts.push(transcript, transcript + '-launch.json');
  return measurementClient(cell.roots[role].path, transcript, cell.mode, prepared, profile, join(out, 'compute', cell.mode, cell.preset, role));
}
async function call(client, cell, phase, category, args, index) {
  const wire = await client.call(category, args);
  const row = { cell: cell.id, phase, category, index, requestId: wire.reply.id, startedAt: wire.startedAt, receivedAt: wire.receivedAt,
    ms: wire.ms, launchMs: wire.launchMs, bytes: wire.bytes, status: wire.reply.result.isError ? 'FAIL' : 'PASS', value: wire.reply.result.structuredContent };
  const { value, ...sample } = row;
  samples.push({ ...sample, valueSha256: createHash('sha256').update(JSON.stringify(value)).digest('hex') }); flush();
  assert.equal(Boolean(wire.reply.result.isError), false, JSON.stringify(row.value));
  return row;
}
for (const cell of cells) {
  for (const role of profile.coldBuildProfiles) cases.push({ id: `${cell.id}/cold-build-${role}`, async run() {
    const client = clientFor(cell, role), root = cell.roots[role].path;
    try {
      const row = await call(client, cell, 'cold', 'build.windows', { profile: role }, role), report = row.value;
      assert.equal(report.ok, true); assert.equal(report.profile, role); assert.equal(hashFile(report.zipPath), report.zipSha256);
      assert.deepEqual(readJson(join(root, '.aigame/local/builds', role + '.json')), report);
      for (const [p, h] of Object.entries(report.files)) { const file = join(report.outputDirectory, p); assert.equal(hashFile(file), h, p); artifacts.push(file); }
      artifacts.push(report.zipPath, join(report.outputDirectory, 'BUILD-MANIFEST.json'), join(root, '.aigame/local/builds', role + '.json'));
      assert.deepEqual(sourceHashes(root, cell.seed), cell.roots[role].hashes);
      console.log(JSON.stringify({ cell: cell.id, role, requestMs: row.ms, processColdMs: row.launchMs, functional: 'PASS' }));
      return { requestMs: row.ms, processColdMs: row.launchMs, deadlineMs: profile.coldBuildDeadlineMs,
        deadlineStatus: row.launchMs <= profile.coldBuildDeadlineMs ? 'WITHIN_TARGET' : 'EXCEEDS_TARGET', files: Object.keys(report.files).length, archiveHashVerified: true };
    } finally { await client.close(); }
  } });
  cases.push({ id: `${cell.id}/hot-query-and-replay`, async run() {
    const client = clientFor(cell, 'hot'), root = cell.roots.hot.path;
    try {
      await call(client, cell, 'cold', 'runtime.sdk.describe', {}, 0);
      let descriptor, components;
      for (const phase of ['warm', 'measured']) {
        const count = phase === 'warm' ? profile.warmOperations : profile.measuredOperations;
        for (let index = 0; index < count; index++) {
          const sdk = (await call(client, cell, phase, 'runtime.sdk.describe', {}, index)).value;
          assert.equal(sdk.sdkVersion, 'game-sdk/2'); assert.equal(sdk.state, 'selection-checked'); assert.equal(sdk.qualification, 'NOT_EVALUATED');
          descriptor ??= sdk; assert.deepEqual(sdk, descriptor);
          const types = (await call(client, cell, phase, 'component.types', {}, index)).value;
          assert(Array.isArray(types)); for (const type of cell.expectedComponentTypes) assert(types.some(t => t.type === type), `Missing descriptor ${type}`);
          components ??= types; assert.deepEqual(types, components);
          const replay = (await call(client, cell, phase, 'replay.run', { replay: 'replays/smoke.input.json' }, index)).value;
          assert.equal(replay.status, 'completed'); assert.equal(replay.passed, true); assert.equal(replay.tick, 24);
          assert.deepEqual(replay.hashes.map(h => h.sha256), cell.expected); assert(replay.hashes.every(h => h.matched === true));
          assert.equal(replay.fullHistoryRetained, 0);
          assert.deepEqual(sourceHashes(root, cell.seed), cell.roots.hot.hashes);
          if ((index + 1) % 8 === 0) console.log(JSON.stringify({ cell: cell.id, phase, cycles: index + 1, functional: 'PASS' }));
        }
      }
      return { warmCycles: 8, measuredCycles: 24, replayTicks: 768, warmReplayTicks: 192, selectedTypes: cell.expectedComponentTypes, sourceWrites: 0,
        observerEquivalence: 'NOT_RUN', memory: 'NOT_RUN', internalPhases: 'NOT_RUN', tailQualification: 'NOT_RUN' };
    } finally { await client.close(); flush(); }
  } });
}
const result = await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P89-02-build-replay-baseline-v2', 'BASELINE', cases,
  [...new Set([...sources, preactor])], () => { flush(); return [...new Set(artifacts)]; });
console.log(JSON.stringify({ raw: out, gate: result.output, functional: result.report.status, performance: 'BASELINE_ONLY_NOT_QUALIFICATION' }));
