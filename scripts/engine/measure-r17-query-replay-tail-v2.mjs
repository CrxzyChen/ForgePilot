import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { referenceMachine } from './reference-machine.ts';
import { measurementClient } from './r17-measurement-mcp-client.mjs';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const profilePath = 'docs/testing/R17-QUERY-REPLAY-TAIL-v2.json', profile = readJson(profilePath);
const [mode, preset, repetitionText] = process.argv.slice(2), repetition = Number(repetitionText);
assert(profile.entries.includes(mode)); assert(profile.presets.includes(preset)); assert(profile.repetitions.includes(repetition));
assert.equal(profile.warmOperations, 8); assert.equal(profile.measuredOperations, 100);
const policy = readJson(profile.policy), contract = readJson(profile.contract), fixture = readJson(profile.fixture), prepared = readJson(profile.preparedDelivery);
assert.equal(policy.identity, 'engine-acceptance-policy/2'); assert.equal(fixture.version, 'r17-neutral-authoring-source/5');
assert.equal(profile.hotP95TargetMs, contract.budget.warmSemanticOperationP95Ms);
const base = resolve('artifacts/engine-functional/r17-query-replay-tail-v2'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'); mkdirSync(root);
const bindings = { ...prepared.sources, ...prepared.copied, ...prepared.hashes };
for (const [p, h] of Object.entries(bindings)) assert.equal(hashFile(p), h, p);
const seed = fixture.presets.find(s => s.preset === preset);
for (const [p, h] of Object.entries(seed.sourceHashes)) {
  assert.equal(hashFile(join(seed.root, p)), h, p);
  const target = join(root, p); mkdirSync(dirname(target), { recursive: true }); copyFileSync(join(seed.root, p), target);
}
const oracleGate = readJson(profile.oracle), oraclePath = Object.keys(oracleGate.artifactHashes).find(p => p.endsWith('observations.json'));
assert.equal(hashFile(oraclePath), oracleGate.artifactHashes[oraclePath]);
const expected = readJson(oraclePath).find(r => r.preset === preset && r.first).first.hashes.map(h => h.sha256);
assert.equal(expected.length, 24);
const recipe = { version: 'native-project-replay/1', seed: 1701, ticks: 24,
  inputs: Array.from({ length: 24 }, (_, tick) => ({ tick, action: 'input:neutral', phase: 'value', value: tick % 5 })), expectedHashes: expected };
const recipePath = join(root, 'replays/smoke.input.json'); mkdirSync(dirname(recipePath), { recursive: true });
writeFileSync(recipePath, JSON.stringify(recipe, null, 2) + '\n');
const sourceFiles = [...new Set([...Object.keys(seed.sourceHashes), 'replays/smoke.input.json'])];
const sourceHashes = () => Object.fromEntries(sourceFiles.map(p => [p, hashFile(join(root, p))]));
const before = sourceHashes();
const selectedTypes = [...new Set(readJson(join(root, 'scenes/main.game.json')).objects.flatMap(o => o.components.map(c => c.type)))].sort((a,b) => a < b ? -1 : a > b ? 1 : 0);
const deps = await build({ entryPoints: [process.argv[1], 'studio/server/engine-mcp-server.ts', 'studio/workspace/compute-service-host.ts'], bundle: true,
  platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const inputs = [...new Set([process.argv[1], profilePath, profile.policy, profile.contract, profile.fixture, profile.preparedDelivery, profile.baseline, profile.oracle,
  oraclePath, process.execPath, 'package-lock.json', 'target/debug/kernelctl.exe', 'target/debug/game-runtime.exe', 'target/debug/ai-game-player.exe',
  'third-party/ai-game-sans-sc/AIGameSansSC.ttf', ...Object.keys(bindings), ...Object.keys(deps.metafile.inputs), ...sourceFiles.map(p => join(root,p))])];
const artifacts = [], samples = [], sessions = new Set();
const put = (name, value) => { const path = join(out, name); writeFileSync(path, JSON.stringify(value, null, 2) + '\n'); if (!artifacts.includes(path)) artifacts.push(path); return path; };
const preactor = put('preactor.json', { identity: profile.identity, actorsStarted: 0, mode, preset, repetition, observerPid: process.pid, root,
  hardware: referenceMachine(), observerVersions: process.versions, packagedVersions: prepared.runtimeVersions,
  profile: profilePath, preparedDelivery: profile.preparedDelivery, before, expected, selectedTypes,
  hashes: Object.fromEntries(inputs.map(p => [p, hashFile(p)])), dimensions: profile.dimensions, qualification: 'NOT_RUN' });
function groups() {
  return ['warm', 'measured'].flatMap(phase => profile.categories.map(category => {
    const found = samples.filter(s => s.phase === phase && s.category === category), values = found.map(s => s.ms).toSorted((a,b) => a-b);
    const n = values.length, p95 = values[Math.ceil(n*.95)-1];
    return { mode, preset, repetition, phase, category, n, p50: values[Math.ceil(n*.5)-1], p95, max: values.at(-1), exceedances: values.filter(v => v > 1000).length,
      completeReplies: found.filter(s => s.wireStatus === 'PASS').length, targetMs: 1000,
      timingStatus: n !== (phase === 'warm' ? 8 : 100) ? 'INCOMPLETE' : p95 <= 1000 ? 'WITHIN_TARGET' : 'EXCEEDS_TARGET' };
  }));
}
const flush = () => put('samples.json', { samples, groups: groups(), distinctReplaySessions: [...sessions], qualification: 'NOT_RUN' });
const transcript = join(out, 'wire.jsonl');
const result = await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P89-02-query-replay-tail-v2', 'SELECTED_TAIL_SAMPLING_NOT_FULL_ROUND_QUALIFICATION', [{
  id: `${mode}/${preset}/repetition-${repetition}`, async run() {
    artifacts.push(transcript, transcript + '-launch.json');
    const client = measurementClient(root, transcript, mode, prepared, profile, join(out, 'compute'));
    async function call(phase, category, index) {
      const args = category === 'replay.run' ? { replay: 'replays/smoke.input.json' } : {};
      const wire = await client.call(category, args), value = wire.reply.result.structuredContent;
      samples.push({ phase, category, index, requestId: wire.reply.id, startedAt: wire.startedAt, receivedAt: wire.receivedAt,
        ms: wire.ms, launchMs: wire.launchMs, bytes: wire.bytes, wireStatus: wire.reply.result.isError ? 'FAIL' : 'PASS',
        valueSha256: createHash('sha256').update(JSON.stringify(value)).digest('hex') });
      flush(); assert.equal(Boolean(wire.reply.result.isError), false, JSON.stringify(value)); return value;
    }
    try {
      await call('cold', 'runtime.sdk.describe', 0);
      let descriptor, components;
      for (const phase of ['warm', 'measured']) {
        const count = phase === 'warm' ? 8 : 100;
        for (let index = 0; index < count; index++) {
          const sdk = await call(phase, 'runtime.sdk.describe', index);
          assert.equal(sdk.sdkVersion, 'game-sdk/2'); assert.equal(sdk.state, 'selection-checked'); assert.equal(sdk.qualification, 'NOT_EVALUATED');
          descriptor ??= sdk; assert.deepEqual(sdk, descriptor);
          const types = await call(phase, 'component.types', index);
          assert(Array.isArray(types)); for (const type of selectedTypes) assert(types.some(t => t.type === type), type);
          components ??= types; assert.deepEqual(types, components);
          const replay = await call(phase, 'replay.run', index);
          assert.equal(replay.status, 'completed'); assert.equal(replay.passed, true); assert.equal(replay.comparison, 'CHECKED'); assert.equal(replay.tick, 24);
          assert.deepEqual(replay.hashes.map(h => h.sha256), expected); assert(replay.hashes.every(h => h.matched === true)); assert.equal(replay.fullHistoryRetained, 0);
          assert(!sessions.has(replay.sessionId), 'A new authoritative replay session is required'); sessions.add(replay.sessionId);
          assert.deepEqual(sourceHashes(), before);
          if (phase === 'warm' && index === 7 || phase === 'measured' && (index + 1) % 25 === 0)
            console.log(JSON.stringify({ mode, preset, repetition, phase, completed: index + 1 }));
        }
      }
      assert.equal(samples.length, 325); assert.equal(sessions.size, 108);
      assert(groups().every(g => g.n === (g.phase === 'warm' ? 8 : 100)));
      return { functional: 'PASS', groups: groups(), completeReplies: 325, independentReplays: 108, checkedTicks: 2592,
        sourceWrites: 0, internalStages: 'NOT_RUN', observerEquivalence: 'NOT_RUN', memoryQualification: 'NOT_RUN', qualification: 'NOT_RUN' };
    } finally { await client.close(); flush(); }
  },
}], [...inputs, preactor], () => artifacts);
console.log(JSON.stringify({ gate: join(result.output, 'result.json'), raw: out, mode, preset, repetition, status: result.report.status,
  timingGroups: groups().filter(g => g.phase === 'measured'), qualification: 'NOT_RUN' }));
