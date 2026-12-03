import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { build } from 'esbuild';
import profile from '../../docs/testing/R18-COMBINED-OBSERVER-BASELINE-v3.json' with { type: 'json' };
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

type Seed = { root: string; sourceHashes: Record<string, string> };
type NativeBuild = { status: string; sourceHashes: Record<string, string>; executables: Array<{ path: string; sha256: string }> };
type Receipt = Awaited<ReturnType<NativeProjectSession['advance']>>;
type Row = { mode: typeof profile.modes[number]; pid: number | undefined; closed: boolean; receipts: Receipt[]; checkpoint?: unknown; saveReceipt?: unknown; sourceWork: NativeProjectSession['sourceWork']; observationWork?: NativeProjectSession['observationWork'] };
const profilePath = 'docs/testing/R18-COMBINED-OBSERVER-BASELINE-v3.json';
assert.equal(hashFile(profile.contract.path), profile.contract.sha256);
for (const ref of profile.counterInterpretation.basis) assert.equal(hashFile(ref.path), ref.sha256);
assert.equal(hashFile(profile.nativeBuild.path), profile.nativeBuild.sha256);
const native = readJson<NativeBuild>(profile.nativeBuild.path); assert.equal(native.status, 'PASS');
for (const [path, hash] of Object.entries(native.sourceHashes)) assert.equal(hashFile(path), hash);
for (const executable of native.executables) assert.equal(hashFile(executable.path), executable.sha256);
const base = resolve('artifacts/engine-functional/r18-combined-observer-baseline'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), artifacts: string[] = [], sources: string[] = [];
const put = (name: string, value: unknown) => { const path = join(out, name); writeFileSync(path, JSON.stringify(value, null, 2) + '\n'); artifacts.push(path); return path; };
const seeds = profile.seeds.map(seed => {
  assert.equal(hashFile(seed.observations.path), seed.observations.sha256);
  const original = readJson<Seed>(seed.observations.path), root = join(out, seed.preset); mkdirSync(root);
  for (const [path, hash] of Object.entries(original.sourceHashes)) {
    assert.equal(hashFile(path), hash); const target = resolve(root, relative(original.root, path)); assert(target.startsWith(root + sep));
    mkdirSync(dirname(target), { recursive: true }); copyFileSync(path, target); sources.push(path, target);
  }
  return { ...seed, root, original };
});
const frames = Array.from({ length: profile.ticks }, (_, tick) => [{ action: 'input:neutral', phase: 'value' as const, value: tick % 5 }]);
const preactor = put('preactor.json', { profile, frames, actorsStarted: 0, sourceHashes: Object.fromEntries(sources.map(path => [path, hashFile(path)])) });
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R18', 'r18-engine-qualification/1', 'P90-02-observer-baseline', 'FULL_COMBINED_OBSERVER_STATE_AND_WORK_BASELINE_NOT_NUMERIC_OVERHEAD_QUALIFICATION', seeds.map(seed => ({
  id: `P90-02-C3/${seed.preset}-default-observed-checkpoint-and-work`, async run() {
    const rows: Row[] = [];
    try {
      for (const mode of profile.modes) {
        const session = await NativeProjectSession.open(seed.root, resolve('target/debug/game-runtime.exe'), { ...mode, render: profile.render, seed: profile.seed, compilerBackend: { imageInspectorExecutable: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') } });
        const row: Row = { mode, pid: session.pid, closed: false, receipts: [], sourceWork: session.sourceWork }; rows.push(row);
        try {
          for (let start = 0; start < profile.ticks; start += profile.batchSize) {
            const receipt = await session.advance(frames.slice(start, start + profile.batchSize)); row.receipts.push(receipt);
            assert.equal(receipt.failure, null); assert.equal(receipt.start_tick, start); assert.equal(receipt.next_tick, start + profile.batchSize); assert.equal(receipt.sequence, start / profile.batchSize);
            assert.deepEqual(session.sourceWork, row.sourceWork);
            assert.equal(receipt.work.module_compilations, readJson<{ modules: unknown[] }>(join(seed.root, 'scripts/runtime.json')).modules.length);
            if (mode.observeSdkAccess) assert.equal(receipt.world_work!.full_world_snapshots, profile.counterInterpretation.expectedColdSnapshots);
            if (!mode.observe) assert.equal(session.observationWork, null);
          }
          row.observationWork = session.observationWork;
          if (mode.observe) assert(row.observationWork);
          const store = new PlayerSaveStore(join(out, 'saves', seed.preset), 'fixture:r18-observer');
          const slot = mode.observe ? 'observed' : 'default';
          row.saveReceipt = await session.savePersistent(store, slot);
          const saved = store.read(slot);
          assert.equal(saved.status, 'loaded');
          if (saved.status !== 'loaded') throw Error('Missing complete physics save');
          assert.equal(saved.dataVersion, 3);
          row.checkpoint = saved;
          artifacts.push(join(out, 'saves', seed.preset, slot + '.json'));
          assert.equal(session.tick, profile.ticks);
        } finally { await session.close(); row.closed = true; }
      }
      assert.deepEqual(rows[1]!.checkpoint, rows[0]!.checkpoint);
      for (const [path, hash] of Object.entries(seed.original.sourceHashes)) { assert.equal(hashFile(path), hash); assert.equal(hashFile(join(seed.root, relative(seed.original.root, path))), hash); }
      return { ticks: profile.ticks * 2, modes: 2, completePhysicsSaveParity: true, sourceWorkPerBatchDelta: 0, moduleRecompilations: 0, coldValidationSnapshots: profile.counterInterpretation.expectedColdSnapshots, additionalFullWorldSnapshots: 0, normalSessionCloses: 2, numericOverhead: 'NOT_RUN' };
    } finally { put(seed.preset + '-observations.json', { preset: seed.preset, root: seed.root, counts: seed.counts, rows, qualification: 'NOT_RUN', formalAdmission: false }); }
  },
})), [profilePath, profile.contract.path, profile.nativeBuild.path, preactor, ...Object.keys(deps.metafile!.inputs), ...Object.keys(native.sourceHashes), ...native.executables.map(entry => entry.path), ...sources, ...profile.seeds.map(seed => seed.observations.path)], () => artifacts);
