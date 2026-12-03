/** Actual ordinary controller + native scheduler, explicitly without Electron presentation. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { NativeStudioRuntime } from '../../studio/workspace/runtime-control-service.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { createAudio2PublicFixture } from '../engine/audio2-public-fixture.ts';
import { referenceMachine } from '../engine/reference-machine.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const buildPath = resolve(process.argv[2]), receipt = JSON.parse(readFileSync(buildPath, 'utf8'));
assert.equal(receipt.identity, 'n08-studio-commit-clock-build/1'); assert.equal(receipt.status, 'PASS');
assert.deepEqual(receipt.changedInputs, []); assert.equal(receipt.runs.length, 3);
const bindings = { ...receipt.hashes, ...receipt.binaries };
for (const run of receipt.runs) { assert.equal(run.status, 'PASS'); assert.equal(hashFile(run.log), run.logHash); bindings[run.log] = run.logHash; }
for (const [p, h] of Object.entries(bindings)) assert.equal(hashFile(p), h, p);
const binary = Object.keys(receipt.binaries).find(p => p.endsWith('game-runtime.exe')); assert(binary);
const out = mkdtempSync(resolve('artifacts/engine-product/N08/studio-commit-clock-continuous-'));
const fixture = createAudio2PublicFixture(join(out, 'fixture'), 'mixed');
assert.equal(fixture.document.nodes.filter(n => n.parent === 'list').length, 200); assert.equal(fixture.audio.voices.length, 32);
const budgetsPath = 'docs/design/R16-MEASUREMENT-CONTRACT.json', budgets = JSON.parse(readFileSync(budgetsPath, 'utf8'));
for (const resource of budgets.fixture.resources) assert.equal(hashFile(join(fixture.root, resource.projectPath)), resource.sourceHash);
const hardware = referenceMachine(); assert.equal(hardware.id, budgets.reference.id);
const artifacts = [], save = (name, value) => { const p = join(out, name + '.json'); writeFileSync(p, JSON.stringify(value, null, 2)); artifacts.push(p); return p; };
save('hardware', hardware);
const deps = await build({ entryPoints: [process.argv[1], 'studio/workspace/runtime-session-worker.ts'], bundle: true, platform: 'node', format: 'esm',
  packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const p95 = values => [...values].sort((a, b) => a - b)[Math.ceil(values.length * .95) - 1];
const processProbe = resolve('scripts/engine/r18-owned-process-snapshot.py');
const observeProcesses = (operation, argument) => JSON.parse(execFileSync('python', [processProbe, operation, argument], { encoding: 'utf8', windowsHide: true, timeout: 15000 }));
function measure(report) {
  assert.equal(report.version, 'studio-native-commit-ledger/1'); assert.equal(report.status, 'COMPLETE');
  assert.equal(report.closed, true); assert.equal(report.omitted, 0); assert.equal(report.failure, null);
  assert.equal(report.beforeTick, 0); assert(report.afterTick >= 1320 && report.afterTick <= 1323);
  const clock = report.completionClock; assert.equal(clock.version, 'studio-native-commit-clock/1');
  assert.equal(clock.sourceVersion, 'native-session-timing-clock/1'); assert.equal(clock.origin, 'NATIVE_SESSION_TIMING_ENABLED');
  assert.equal(clock.status, 'COMPLETE'); assert.equal(clock.failure, null); assert.equal(clock.received, true);
  assert.equal(clock.capacity, 43200); assert.equal(clock.omitted, 0); assert.equal(clock.commits.length, report.afterTick);
  assert.equal(clock.commits.length, report.commits.length);
  let previous = BigInt(0); const times = new Map();
  for (const [i, row] of clock.commits.entries()) {
    assert.equal(row.tick, i + 1); assert.equal(row.tick, report.commits[i].tick); assert.match(row.completedAtNs, /^(0|[1-9]\d*)$/u);
    assert(Number.isFinite(report.commits[i].simulationMs) && report.commits[i].simulationMs >= 0);
    const at = BigInt(row.completedAtNs); assert(at >= previous && at <= BigInt('18446744073709551615')); previous = at; times.set(row.tick, at);
  }
  const interval = (first, last) => {
    const elapsed = times.get(last) - times.get(first); assert(elapsed > BigInt(0));
    const gaps = Array.from({ length: last - first }, (_, i) => Number(times.get(first + i + 1) - times.get(first + i)) / 1e6);
    return { firstTick: first, lastTick: last, intervals: last - first, elapsedNs: String(elapsed), commitsPerSecond: (last - first) * 1e9 / Number(elapsed),
      gapP95Ms: p95(gaps), gapMaxMs: Math.max(...gaps), schedulerDeviationNs: String(elapsed - BigInt(last - first) * BigInt(16666667)) };
  };
  return { status: 'MEASURED', qualification: 'NOT_RUN', fixedWindow: interval(120, 720),
    segments: [120, 240, 360, 480, 600].map(t => interval(t, t + 120)), commits: report.afterTick,
    simulationP95Ms: p95(report.commits.slice(120, 720).map(c => c.simulationMs)), serializedClockBytes: Buffer.byteLength(JSON.stringify(clock)) };
}

try {
  await runEngineGate('N08', 'engine-product-development/1', 'studio-commit-clock-continuous', 'ORDINARY_CONTROL_NATIVE_SCHEDULER_NOT_ELECTRON_PRESENTATION_QUALIFICATION',
    [0, 1, 2].map(repetition => ({ id: 'ordinary-neutral-controller-continuous-' + repetition, async run() {
      const finals = [], events = [], uiDeliveries = []; let notify;
      const reached = new Promise(resolve => { notify = resolve; });
      let overflow = false, timer;
      const raw = { repetition, launchUnixMs: Date.now(), scope: 'NativeStudioRuntime ordinary continuous controller and native UI state/layout; no Electron draw, composed visibility or audio endpoint.' };
      const started = performance.now();
      const runtime = new NativeStudioRuntime(fixture.root, binary, summary => {
        if (events.length < 2000) events.push({ tick: summary.tick, status: summary.status, frontier: summary.renderSnapshot?.commitObservation?.committedThrough }); else overflow = true;
        if (summary.tick >= 1320 || summary.status === 'failed') notify();
      }, undefined, undefined, update => { if (uiDeliveries.length < 2000) uiDeliveries.push({ kind: update.kind }); else overflow = true; },
      { version: 'studio-commit-collection/1', retired: report => finals.push(report) });
      try {
        await runtime.execute('runtime.start', { ticks: 1, continuous: false });
        const catalog = runtime.uiDocuments(); assert.equal(catalog.version, 'native-ui-catalog/5'); assert.equal(catalog.documents.length, 1);
        raw.openedUi = await runtime.openUiDocument(catalog.documents[0].id, [1280, 720]);
        raw.pausedProcesses = observeProcesses('snapshot', String(process.pid));
        const owned = raw.pausedProcesses.processes.filter(p => p.status === 'MEASURED' && ['game-runtime.exe', 'ui-runtime-v2.exe'].includes(p.name.toLowerCase()));
        assert(owned.some(p => p.name.toLowerCase() === 'game-runtime.exe')); assert(owned.some(p => p.name.toLowerCase() === 'ui-runtime-v2.exe'));
        const ownersPath = save('owned-' + repetition, owned);
        await runtime.execute('runtime.resume', { continuous: true });
        await Promise.race([reached, new Promise((_, reject) => { timer = setTimeout(() => reject(Error('CONTINUOUS_COMMIT_TIMEOUT')), 60000); })]);
        raw.beforeStop = runtime.summary();
        await runtime.stop();
        raw.finalSummary = runtime.summary(); raw.retirement = observeProcesses('retirement', ownersPath); raw.elapsedMs = performance.now() - started;
        const rawPath = save('raw-' + repetition, { ...raw, events, uiDeliveries, finals, overflow });
        assert.equal(overflow, false); assert.equal(runtime.commitCollectionError, undefined); assert.equal(finals.length, 1);
        assert.equal(raw.beforeStop.status, 'running'); assert(raw.beforeStop.tick >= 1320);
        assert.equal(raw.finalSummary.status, 'stopped'); assert.deepEqual(raw.retirement.alive, []);
        assert(uiDeliveries.length > 0); assert.equal(runtime.uiCurrent(), null);
        const measured = measure(finals[0]);
        const details = { ...measured, repetition, raw: rawPath, uiDeliveries: uiDeliveries.length, publicationEvents: events.length, scope: raw.scope };
        save('measurement-' + repetition, details); console.log(JSON.stringify({ repetition, fixedWindow: measured.fixedWindow, commits: measured.commits }));
        return details;
      } catch (error) {
        raw.error = String(error.stack ?? error); throw error;
      } finally {
        clearTimeout(timer); await runtime.stop(); raw.elapsedMs = performance.now() - started;
        save('retired-' + repetition, { ...raw, events, uiDeliveries, finals, overflow, collectionError: runtime.commitCollectionError });
      }
    } })), [process.argv[1], buildPath, budgetsPath, 'docs/development/contracts/N08-STUDIO-COMMIT-CLOCK.json',
      processProbe, ...Object.keys(bindings), ...Object.keys(deps.metafile.inputs), ...fixture.files], () => artifacts);
} finally { await NativeSessionHost.shutdownIdleWorkers(); }
