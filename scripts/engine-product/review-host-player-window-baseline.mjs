/** Review archived current-schema samples; never repeat the measured window. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { transformSync } from 'esbuild';
import { hashFile, runEngineGate } from '../engine/evidence.ts';
import { observeWindowProcesses } from '../engine/window-process-observation.ts';

const read = p => JSON.parse(readFileSync(p, 'utf8'));
const contractPath = resolve('docs/development/contracts/N08-HOST-FRAME-IDENTITY.json');
const spec = read(contractPath), failedPath = resolve(spec.failure), failed = read(failedPath);
assert.equal(failed.status, 'FAIL'); assert.equal(failed.cases.length, 3);
assert(failed.cases.every(c => c.status === 'FAIL' && c.error.includes('assert(gpu.every')));
assert.deepEqual(failed.changedInputs, []); assert.deepEqual(failed.skips, []);
const bindings = { ...failed.hashes, ...failed.artifactHashes };
for (const [p, h] of Object.entries(bindings)) assert.equal(hashFile(p), h, p);
const rawPaths = [0, 1, 2].map(i => resolve(spec.rawDirectory, `raw-${i}.json`));
const out = mkdtempSync(resolve('artifacts/engine-product/N08/host-player-frame-review-'));
const artifacts = [];
const save = (name, value) => { const p = join(out, name + '.json'); writeFileSync(p, JSON.stringify(value, null, 2)); artifacts.push(p); };

function compatibleOutput(raw) {
  const output = raw.stdout.trim().split('\n').map(line => JSON.parse(line));
  const reports = output.filter(r => r.kind === 'ai-game-player/window-smoke');
  assert.equal(reports.length, 1); const r = reports[0], cpu = r.completeFrameTimings, gpu = r.gpuFrameTimings;
  assert.equal(cpu.version, 'player-complete-frame-profile/1'); assert.equal(cpu.status, 'MEASURED');
  assert.equal(gpu.version, 'player-gpu-frame-profile/2'); assert.equal(gpu.status, 'MEASURED');
  assert.equal(gpu.readback, 'AFTER_WINDOW_LOOP'); assert.equal(gpu.omittedSubmissions, 0);
  assert.deepEqual(gpu.scopeErrors, []); assert.equal(gpu.reason, null);
  assert.equal(cpu.rows.length, 1320); assert.equal(gpu.samples.length, 1320);
  assert.equal(gpu.queryPairs, 1320); assert.equal(gpu.capacity, 1320);
  assert(Number.isFinite(gpu.timestampPeriodNs) && gpu.timestampPeriodNs > 0);
  const byId = new Map(), presentations = new Set();
  for (const row of cpu.rows) {
    const o = row.observation;
    assert(o && typeof o.id === 'string' && o.id.length > 0);
    assert(!byId.has(o.id)); assert(!presentations.has(row.presentation));
    assert(Number.isSafeInteger(row.presentation) && row.presentation >= 1 && row.presentation <= 1320);
    assert.equal(o.projectId, r.projectId); assert.equal(o.deviceGeneration, row.deviceGeneration);
    assert.equal(o.scopeEpoch, row.scopeEpoch); assert.equal(o.tick, row.tick);
    assert.deepEqual(o.source, row.source);
    assert(Number.isSafeInteger(o.committedThrough) && o.committedThrough >= o.tick);
    byId.set(o.id, row); presentations.add(row.presentation);
  }
  const seen = new Set();
  for (const row of gpu.samples) {
    assert(row.observation && !seen.has(row.observation.id)); seen.add(row.observation.id);
    const match = byId.get(row.observation.id); assert(match);
    assert.deepEqual(row.observation, match.observation);
    assert.equal(row.deviceGeneration, match.deviceGeneration); assert.equal(row.presentSubmitted, true);
    assert.match(row.rawStart, /^\d+$/u); assert.match(row.rawEnd, /^\d+$/u);
    const start = BigInt(row.rawStart), end = BigInt(row.rawEnd); assert(end >= start);
    const elapsed = Number(end - start) * gpu.timestampPeriodNs / 1e6;
    assert(Number.isFinite(row.renderPassMs) && row.renderPassMs >= 0);
    assert(Math.abs(elapsed - row.renderPassMs) <= 1e-9);
    assert.equal(Object.hasOwn(row, 'frame'), false);
    row.frame = match.presentation;
  }
  assert.equal(seen.size, byId.size);
  return output.map(row => JSON.stringify(row)).join('\n');
}

const originalPath = resolve('scripts/engine/check-r16-player-window-performance.ts');
const original = readFileSync(originalPath, 'utf8');
const begin = '        assert.equal(end.code, 0, stderr);', finish = '        return measurement;';
assert.equal(original.split(begin).length, 2); assert.equal(original.split(finish).length, 2);
const body = original.slice(original.indexOf(begin), original.indexOf(finish) + finish.length);
const clockField = 'firstSubmittedUnixMsUpper: Number(BigInt(submitted[0].clockBridge.unixAfterNs)) / 1e6 - startedUnixMs,';
assert.equal(body.split(clockField).length, 2);
const adaptedBody = body.replace(clockField, "firstSubmittedUnixMsUpper: null, coldReadyStatus: 'NOT_AVAILABLE_RAW_LAUNCH_CLOCK_NOT_RECORDED',");
const assertions = source => source.split('\n').filter(line => line.trim().startsWith('assert'));
assert.deepEqual(assertions(adaptedBody), assertions(body));
const code = `export async function replay(raw,repetition,stdout,save,assert,contract,observeWindowProcesses){
const {end,stderr,traces,observations,identity}=raw;
const frame=traces.filter(t=>t.stage==='present-submitted').length;
const percentile=values=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1];
${adaptedBody}
}`;
const entry = join(out, 'original-verifier.mjs');
writeFileSync(entry, transformSync(code, { loader: 'ts', format: 'esm', target: 'node22' }).code); artifacts.push(entry);
save('method', { identity: 'host-frame-identity-review-method/1', original: originalPath, originalSha256: hashFile(originalPath), body, adaptedBody,
  sourceAssertionsUnchanged: true, rawMutation: false, playerReruns: 0, afterExitObservation: 'LATER_REVIEW_READ_ONLY_PID_BIRTH_CHECK', qualification: 'NOT_RUN' });
const { replay } = await import(pathToFileURL(entry).href);
const budgetsPath = resolve('docs/design/R16-MEASUREMENT-CONTRACT.json'), budgets = read(budgetsPath);
const mutations = [
  ['duplicate-gpu-id', r => { r.gpuFrameTimings.samples[1].observation = structuredClone(r.gpuFrameTimings.samples[0].observation); }],
  ['missing-gpu-id', r => { delete r.gpuFrameTimings.samples[0].observation; }],
  ['duplicate-cpu-id', r => { r.completeFrameTimings.rows[1].observation.id = r.completeFrameTimings.rows[0].observation.id; }],
  ['unknown-version', r => { r.gpuFrameTimings.version = 'player-gpu-frame-profile/99'; }],
  ['wrong-device', r => { r.gpuFrameTimings.samples[0].observation.deviceGeneration++; }],
  ['wrong-tick', r => { r.gpuFrameTimings.samples[0].observation.tick++; }],
  ['wrong-scope', r => { r.gpuFrameTimings.samples[0].observation.scopeEpoch++; }],
  ['wrong-frontier', r => { r.gpuFrameTimings.samples[0].observation.committedThrough++; }],
  ['not-presented', r => { r.gpuFrameTimings.samples[0].presentSubmitted = false; }],
  ['reversed-timestamp', r => { r.gpuFrameTimings.samples[0].rawEnd = '0'; }],
  ['fabricated-ms', r => { r.gpuFrameTimings.samples[0].renderPassMs += 1; }],
];
await runEngineGate('N08', 'engine-product-development/1', 'host-player-frame-identity-review', 'ARCHIVED_CURRENT_CALLBACK_GPU_PROCESS_BASELINE_NOT_QUALIFICATION', [
  ...rawPaths.map((p, repetition) => ({ id: 'original-post-capture-assertions-v2-identities-' + repetition, async run() {
    const raw = read(p), stdout = compatibleOutput(raw);
    const result = await replay(raw, repetition, stdout, save, assert, budgets, observeWindowProcesses);
    return { ...result, raw: p, schemaAdapter: 'exact-full-observation-identity/1', afterExitObservation: 'LATER_REVIEW', originalFailure: failedPath };
  } })),
  { id: 'identity-and-clock-negative-controls', run() {
    for (const [name, mutate] of mutations) {
      const raw = read(rawPaths[0]), output = raw.stdout.trim().split('\n').map(line => JSON.parse(line));
      mutate(output.find(r => r.kind === 'ai-game-player/window-smoke'));
      raw.stdout = output.map(r => JSON.stringify(r)).join('\n');
      assert.throws(() => compatibleOutput(raw), undefined, name);
    }
    return { rejected: mutations.map(([name]) => name), originalRawUnchanged: rawPaths.every(p => hashFile(p) === bindings[p]) };
  } },
], [process.argv[1], contractPath, failedPath, originalPath, budgetsPath, entry, ...Object.keys(bindings), ...rawPaths,
  'scripts/engine/window-process-observation.ts'], () => artifacts);
