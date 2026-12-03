import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { createAudio2PublicFixture } from './audio2-public-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import { referenceMachine } from './reference-machine.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import type { NativeAdvance } from '../../studio/contracts/session-data.ts';
import contract from '../../docs/design/R16-MEASUREMENT-CONTRACT.json' with { type: 'json' };

const buildPath = process.argv[2];
assert(buildPath, 'Pass current successful Release runtime build receipt');
const buildReceipt = JSON.parse(readFileSync(buildPath, 'utf8'));
assert.equal(buildReceipt.status, 'PASS');
assert.deepEqual(buildReceipt.changedInputs, []);
assert.equal(buildReceipt.cases.length, 1);
const bound = { ...buildReceipt.hashes, ...buildReceipt.artifactHashes } as Record<string, string>;
for (const [p, h] of Object.entries(bound)) assert.equal(hashFile(p), h, p);
const base = 'artifacts/engine-functional/r16-runtime-process';
mkdirSync(base, { recursive: true });
const out = mkdtempSync(resolve(base, 'run-'));
const artifacts: string[] = [];
function save(name: string, value: unknown) {
  const p = join(out, name + '.json');
  writeFileSync(p, JSON.stringify(value, null, 2)); artifacts.push(p); return p;
}
const fixture = createAudio2PublicFixture(join(out, 'fixture'), 'mixed');
assert.equal(fixture.manifest.version, 'game-project/10');
assert.equal(fixture.document.nodes.filter(n => n.parent === 'list').length, 200);
assert.equal(fixture.audio.voices.length, 32);
for (const r of contract.fixture.resources) assert.equal(hashFile(join(fixture.root, r.projectPath)), r.sourceHash);
const hardware = referenceMachine();
save('hardware', hardware);
assert.equal(hardware.id, contract.reference.id, 'Reference identity changed; retain identity and do not qualify another machine');
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node',
  format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
type ProcessRow = { pid: number; birthFileTime100ns: string; status: string; cpuMs: number;
  rssBytes: number; peakRssBytes: number; privateBytes: number };
type Tree = { status: string; rootBirth: string | null; processes: ProcessRow[]; observerMs: number };
function observe(pid: number, birth?: string) {
  const r = spawnSync('python', ['scripts/engine/owned-process-tree.py', String(pid), ...(birth ? [birth] : [])],
    { encoding: 'utf8', windowsHide: true, timeout: 15000 });
  assert(!r.error, r.error?.message);
  const tree = JSON.parse(r.stdout) as Tree;
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(tree.status, 'MEASURED');
  const row = tree.processes.find(p => p.pid === pid)!;
  assert(row && row.status === 'MEASURED');
  if (birth) assert.equal(row.birthFileTime100ns, birth);
  return { tree, row };
}
function absent(pid: number, birth: string) {
  const r = spawnSync('python', ['-X', 'utf8', 'scripts/engine/probe-r16-process-absence.py', String(pid), birth],
    { encoding: 'utf8', windowsHide: true, timeout: 15000 });
  save(`process-exit-${pid}-${birth}`, { exit: r.status, stdout: r.stdout, stderr: r.stderr, error: r.error?.message });
  assert(!r.error, r.error?.message);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const tree = JSON.parse(r.stdout) as Tree;
  assert.equal(tree.status, 'ABSENT');
  assert(!tree.processes.some(p => p.pid === pid), 'Runtime PID still present after awaited close');
  assert.equal(tree.rootBirth, null);
  return tree;
}
const percentile = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.ceil(a.length * p) - 1]!;
let expected: { checkpoint: unknown; audio: unknown; ui: unknown } | undefined;
const measurements: Array<Record<string, unknown>> = [];
await runEngineGate('R16', 'r16-game-ui-audio/1', 'runtime-process',
  'ACTUAL_RELEASE_RUNTIME_CHILD_CPU_TIMING_RESIDENCY_NOT_WINDOW_OR_ROUND_QUALIFICATION',
  [1, 4, 8].flatMap(batch => [0, 1, 2].flatMap(repetition => [false, true].map(observed => ({
    id: `batch-${batch}-repetition-${repetition}-observed-${observed}`,
    async run() {
      const name = `batch-${batch}-rep-${repetition}-observed-${observed}`;
      const replyPath = join(out, name + '.jsonl');
      writeFileSync(replyPath, ''); artifacts.push(replyPath);
      const start = performance.now();
      const host = await NativeProjectSession.open(fixture.root, resolve('target/release/game-runtime.exe'), {
        render: true, observeTiming: observed, observeSdkAccess: observed, seed: 1601,
        compilerBackend: { imageInspectorExecutable: resolve('target/debug/ai-game-player.exe'),
          uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') },
      });
      const coldReadyMs = performance.now() - start;
      assert(host.pid); const pid = host.pid;
      const initial = observe(pid), birth = initial.row.birthFileTime100ns;
      const memory = [{ tick: 0, ...initial }];
      const timings: number[] = [];
      const sourceBefore = host.sourceWork;
      let firstSnapshots: number | undefined, last: NativeAdvance | undefined;
      let closeMs = 0, state: typeof expected;
      try {
        for (let tick = 0; tick < 720; tick += batch) {
          const reply = await host.advance(Array.from({ length: batch }, () => []));
          appendFileSync(replyPath, JSON.stringify(reply) + '\n');
          assert.equal(reply.failure, null); assert.equal(reply.next_tick, tick + batch);
          assert.equal(reply.ticks.length, batch); assert.equal(reply.work.module_compilations, 1);
          if (observed) {
            assert(reply.world_work && !reply.world_work.overflowed);
            firstSnapshots ??= reply.world_work.full_world_snapshots;
            assert.equal(reply.world_work.full_world_snapshots, firstSnapshots, 'Hot full-world snapshot');
            assert.equal(reply.timing?.records.length, batch);
            assert(reply.timing!.records.every(t => t.committed && Number.isFinite(t.elapsed_ms) && t.elapsed_ms >= 0));
            if (tick >= 120) timings.push(...reply.timing!.records.map(t => t.elapsed_ms));
          } else {
            assert.equal(reply.timing, undefined); assert.equal(reply.world_work, undefined);
          }
          // Drain the ordinary bound-state journal; no native UI layout or paint is claimed.
          host.takeUiStateChanges();
          if ((tick + batch) % 120 === 0) memory.push({ tick: tick + batch, ...observe(pid, birth) });
          last = reply;
        }
        const sourceAfter = host.sourceWork;
        assert.deepEqual(sourceAfter, sourceBefore);
        assert.equal(host.tick, 720); assert.equal(timings.length, observed ? 600 : 0);
        const audio = host.audioSnapshot()!.payload;
        assert.equal(audio.voices.length, 32);
        assert(audio.voices.every(v => v.active && (v.state as { playing: boolean }).playing));
        const ui = host.uiStateSnapshot('ui:main')!;
        assert.equal(ui.length, 200);
        assert.equal(ui.find(v => v.node === 'row-000')!.fields.text, '当前 Tick 660');
        const store = new PlayerSaveStore(join(out, name + '-save'), 'r16-runtime-process');
        assert.equal((await host.savePersistent(store, 'final')).status, 'saved');
        const path = join(out, name + '-save/final.json'); artifacts.push(path);
        const envelope = JSON.parse(readFileSync(path, 'utf8'));
        assert.equal(envelope.formatVersion, 1); assert.equal(envelope.dataVersion, 1);
        assert.equal(createHash('sha256').update(JSON.stringify([1, envelope.gameId, envelope.dataVersion, envelope.payload])).digest('hex'), envelope.sha256);
        const payload = JSON.parse(envelope.payload);
        assert.equal(payload.version, 'native-persistent-save/1');
        const checkpoint = JSON.parse(payload.checkpointJson);
        assert.equal(checkpoint.tick, 720); assert.equal(checkpoint.state.random, 1601);
        state = { checkpoint, audio, ui };
        save(name + '-final-state', { ...state, sourceBefore, sourceAfter, sourceAfterPersistence: host.sourceWork,
          audioWork: host.audioWork, uiStateWork: host.uiStateWork, work: last!.work, worldWork: last!.world_work });
        if (!expected) expected = structuredClone(state);
        else assert.deepEqual(state, expected, 'Complete checkpoint/audio/UI state differs across batch/repetition/observation');
      } finally {
        const startClose = performance.now(); await host.close(); closeMs = performance.now() - startClose;
        save(name + '-close', { pid, birth, closeMs, observation: host.observationWork,
          transport: host.transportResidency, processAfterClose: absent(pid, birth) });
        save(name + '-raw-metrics', { coldReadyMs, closeMs, memory, timings });
      }
      const warm = memory.find(m => m.tick === 120)!.row;
      const end = memory.find(m => m.tick === 720)!.row;
      const meanCpu = (end.cpuMs - warm.cpuMs) / 600;
      const peak = Math.max(...memory.map(m => m.row.peakRssBytes)) / 1048576;
      const growth = Math.max(...memory.filter(m => m.tick >= 120).map(m => m.row.rssBytes - warm.rssBytes)) / 1048576;
      const p95 = observed ? percentile(timings, .95) : null, p99 = observed ? percentile(timings, .99) : null;
      const values = { coldReadyMs, closeMs, meanProcessCpuMsPerTick: meanCpu,
        runtimePeakRssMiB: peak, warmRssGrowthMiB: growth, simulationP95Ms: p95, simulationP99Ms: p99 };
      const limits = { coldReadyMs: contract.budgets.coldReadyMaxMs, closeMs: contract.budgets.closeMaxMs,
        meanProcessCpuMsPerTick: contract.budgets.meanProcessCpuMsPerTick, runtimePeakRssMiB: contract.budgets.runtimePeakRssMiB,
        warmRssGrowthMiB: contract.budgets.warmRssGrowthMiB, simulationP95Ms: contract.budgets.simulationP95Ms,
        simulationP99Ms: contract.budgets.simulationP99Ms };
      const failures = Object.entries(values).filter(([k, v]) => v !== null && (!Number.isFinite(v) || v > limits[k as keyof typeof limits]));
      const row = { name, batch, repetition, observed, pid, birth, ticks: 720, warmTicks: 120, measuredTicks: 600,
        ...values, limits, failures, stateEquality: 'COMPLETE_CHECKPOINT_AUDIO_UI', normalization: 'NONE',
        scope: 'Runtime child only; ordinary off versus timing+SDK-counter observed on. Sampled warm RSS, process lifetime peak RSS. No native UI/window/audio endpoint qualification.' };
      save(name + '-measurement', row); measurements.push(row); save('measurements', measurements);
      console.log(JSON.stringify({ name, ...values, failures }));
      assert.deepEqual(failures, [], 'Raw budget failures retained');
      return row;
    },
  })))), [process.argv[1]!, buildPath, ...Object.keys(bound), ...Object.keys(deps.metafile!.inputs),
    ...nativeRuntimeEvidenceSources(), ...fixture.files, 'target/debug/ai-game-player.exe',
    'third-party/ai-game-sans-sc/AIGameSansSC.ttf', 'scripts/engine/owned-process-tree.py',
    'scripts/engine/probe-r16-process-absence.py',
    'docs/design/R16-MEASUREMENT-CONTRACT.json', 'docs/testing/R16-RUNTIME-PROCESS-MEASUREMENT.json'], () => artifacts);
