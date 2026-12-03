import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { build } from 'esbuild';
import profile from '../../docs/testing/R18-COMBINED-RESTORE-BASELINE-v1.json' with { type: 'json' };
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

type Seed = { root: string; sourceHashes: Record<string, string> };
type NativeBuild = { status: string; sourceHashes: Record<string, string>; executables: Array<{ path: string; sha256: string }> };
type Save = Extract<ReturnType<PlayerSaveStore['read']>, { status: 'loaded' }>;
type Advance = Awaited<ReturnType<NativeProjectSession['advance']>>;
type SessionRow = { role: string; pid: number | undefined; closed: boolean; processRetired?: boolean; receipts: Advance[]; negatives: Array<{ id: string; code?: string; statePreserved?: boolean }>; saved?: Record<string, Save>; load?: unknown };
const profilePath = 'docs/testing/R18-COMBINED-RESTORE-BASELINE-v1.json';
for (const ref of [profile.contract, profile.nativeBuild, profile.observerEvidence]) assert.equal(hashFile(ref.path), ref.sha256);
const native = readJson<NativeBuild>(profile.nativeBuild.path); assert.equal(native.status, 'PASS');
for (const [path, hash] of Object.entries(native.sourceHashes)) assert.equal(hashFile(path), hash);
for (const executable of native.executables) assert.equal(hashFile(executable.path), executable.sha256);
const base = resolve('artifacts/engine-functional/r18-combined-restore-baseline'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), artifacts: string[] = [], sources: string[] = [];
const put = (name: string, value: unknown) => { const path = join(out, name); writeFileSync(path, JSON.stringify(value, null, 2) + '\n'); artifacts.push(path); return path; };
const seeds = profile.seeds.map(seed => {
  assert.equal(hashFile(seed.observations.path), seed.observations.sha256);
  const original = readJson<Seed>(seed.observations.path), root = join(out, seed.preset, 'source'); mkdirSync(root, { recursive: true });
  for (const [path, hash] of Object.entries(original.sourceHashes)) {
    assert.equal(hashFile(path), hash); const target = resolve(root, relative(original.root, path)); assert(target.startsWith(root + sep));
    mkdirSync(dirname(target), { recursive: true }); copyFileSync(path, target); sources.push(path, target);
  }
  return { ...seed, root, original };
});
const frames = Array.from({ length: profile.finalTick }, (_, tick) => [{ action: 'input:neutral', phase: 'value' as const, value: tick % 5 }]);
const preactor = put('preactor.json', { profile, frames, actorsStarted: 0, sourceHashes: Object.fromEntries(sources.map(path => [path, hashFile(path)])) });
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
const errorCode = (error: unknown) => error && typeof error === 'object' && 'code' in error ? String(error.code) : null;

await runEngineGate('R18', 'r18-engine-qualification/1', 'P91-01-restore-baseline', 'FULL_SCALE_COMPLETE_PHYSICS_SAVE_RESTORE_CONTINUATION_BASELINE_NOT_FULL_CASE_OR_QUALIFICATION', seeds.map(seed => ({
  id: `P91-01-C1-C2-C3/${seed.preset}-complete-save-reopen-continue-and-reject`, async run() {
    const rows: SessionRow[] = [];
    const slots = join(out, seed.preset, 'saves'), store = new PlayerSaveStore(slots, 'fixture:r18-restore');
    const open = () => NativeProjectSession.open(seed.root, resolve('target/debug/game-runtime.exe'), { observe: profile.observe, render: profile.render, seed: profile.seed, compilerBackend: { imageInspectorExecutable: resolve('target/debug/ai-game-player.exe'), uiFontPath: resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf') } });
    const save = async (session: NativeProjectSession, slot: string): Promise<Save> => {
      const receipt = await session.savePersistent(store, slot); assert.equal(receipt.status, 'saved');
      const saved = store.read(slot); assert.equal(saved.status, 'loaded');
      if (saved.status !== 'loaded') throw Error('Expected complete save');
      assert.equal(saved.dataVersion, 3); assert.equal(receipt.sha256, saved.sha256);
      artifacts.push(join(slots, slot + '.json')); return saved;
    };
    const advance = async (session: NativeProjectSession, row: SessionRow, from: number, to: number) => {
      assert.equal(session.tick, from);
      for (let start = from; start < to; start += profile.batchSize) {
        const receipt = await session.advance(frames.slice(start, start + profile.batchSize)); row.receipts.push(receipt);
        assert.equal(receipt.failure, null); assert.equal(receipt.start_tick, start); assert.equal(receipt.next_tick, start + profile.batchSize);
      }
      assert.equal(session.tick, to);
    };
    const close = async (session: NativeProjectSession, row: SessionRow) => {
      await session.close(); row.closed = true; assert(row.pid !== undefined);
      assert.throws(() => process.kill(row.pid!, 0)); row.processRetired = true;
    };
    try {
      const reference = await open(); const refRow: SessionRow = { role: 'uninterrupted', pid: reference.pid, closed: false, receipts: [], negatives: [], saved: {} }; rows.push(refRow);
      let middle: Save, final: Save;
      try {
        await advance(reference, refRow, 0, profile.saveTick); middle = await save(reference, 'middle'); refRow.saved!.middle = middle;
        await advance(reference, refRow, profile.saveTick, profile.finalTick); final = await save(reference, 'reference-final'); refRow.saved!.final = final;
      } finally { await close(reference, refRow); }
      const restored = await open(); const row: SessionRow = { role: 'reopened', pid: restored.pid, closed: false, receipts: [], negatives: [], saved: {} }; rows.push(row);
      assert.notEqual(row.pid, refRow.pid);
      try {
        const initial = await save(restored, 'initial'); row.saved!.initial = initial;
        const preserve = async (id: string) => { assert.equal(restored.tick, 0); const after = await save(restored, 'after-' + id); assert.deepEqual(after, initial); row.saved![id] = after; };
        assert.equal((await restored.loadPersistent(store, 'absent')).status, 'missing'); await preserve('missing-slot'); row.negatives.push({ id: 'missing-slot', statePreserved: true });
        const outer = readJson<{ payload: string }>(join(slots, 'middle.json')); outer.payload += ' ';
        writeFileSync(join(slots, 'corrupt-outer.json'), JSON.stringify(outer)); artifacts.push(join(slots, 'corrupt-outer.json'));
        await assert.rejects(restored.loadPersistent(store, 'corrupt-outer'), error => errorCode(error) === 'SAVE_CORRUPT'); await preserve('outer'); row.negatives.push({ id: 'corrupt-outer-envelope', code: 'SAVE_CORRUPT', statePreserved: true });
        store.write('wrong-version', 1, middle!.data); artifacts.push(join(slots, 'wrong-version.json'));
        await assert.rejects(restored.loadPersistent(store, 'wrong-version'), error => errorCode(error) === 'NATIVE_SAVE_FORMAT'); await preserve('version'); row.negatives.push({ id: 'wrong-data-version', code: 'NATIVE_SAVE_FORMAT', statePreserved: true });
        const source = join(seed.root, 'scripts/combined.ts'), before = readFileSync(source);
        writeFileSync(source, Buffer.concat([before, Buffer.from('\n// Deliberate source revision conflict in owned fixture.\n')]));
        try { await assert.rejects(restored.loadPersistent(store, 'middle'), error => errorCode(error) === 'NATIVE_SAVE_REVISION_CONFLICT'); }
        finally { writeFileSync(source, before); }
        await preserve('revision'); row.negatives.push({ id: 'changed-source-revision', code: 'NATIVE_SAVE_REVISION_CONFLICT', statePreserved: true });
        const inner = structuredClone(middle!.data) as { checkpoint: { base64: string } };
        const bytes = Buffer.from(inner.checkpoint.base64, 'base64'); bytes[bytes.length - 1]! ^= 1; inner.checkpoint.base64 = bytes.toString('base64');
        store.write('corrupt-inner', 3, inner); artifacts.push(join(slots, 'corrupt-inner.json'));
        await assert.rejects(restored.loadPersistent(store, 'corrupt-inner'), error => errorCode(error) === 'SDK_PHYSICS_SAVE_INVALID'); await preserve('inner'); row.negatives.push({ id: 'corrupt-inner-solver-envelope', code: 'SDK_PHYSICS_SAVE_INVALID', statePreserved: true });
        row.load = await restored.loadPersistent(store, 'middle'); assert.equal(restored.tick, profile.saveTick);
        row.saved!.restoredMiddle = await save(restored, 'restored-middle'); assert.deepEqual(row.saved!.restoredMiddle, middle!);
        await advance(restored, row, profile.saveTick, profile.finalTick);
        row.saved!.final = await save(restored, 'restored-final'); assert.deepEqual(row.saved!.final, final!);
      } finally { await close(restored, row); }
      await assert.rejects(restored.loadPersistent(store, 'middle'), error => errorCode(error) === 'NATIVE_LIFECYCLE_CLOSED');
      await assert.rejects(restored.advance([frames[0]!]), error => errorCode(error) === 'NATIVE_LIFECYCLE_CLOSED');
      row.negatives.push({ id: 'closed-session', code: 'NATIVE_LIFECYCLE_CLOSED' });
      for (const [path, hash] of Object.entries(seed.original.sourceHashes)) { assert.equal(hashFile(path), hash); assert.equal(hashFile(join(seed.root, relative(seed.original.root, path))), hash); }
      return { ...seed.counts, uninterruptedTicks: 288, restoredContinuationTicks: 144, completeMidpointAndFinalSaveParity: true, negativeScenarios: row.negatives.length, preservedPreflightStates: 5, processRetirements: 2, guiAndLongRunQualification: 'NOT_RUN' };
    } finally { put(seed.preset + '-observations.json', { preset: seed.preset, root: seed.root, counts: seed.counts, rows, qualification: 'NOT_RUN', formalAdmission: false }); }
  },
})), [profilePath, profile.contract.path, profile.nativeBuild.path, profile.observerEvidence.path, preactor, ...Object.keys(deps.metafile!.inputs), ...Object.keys(native.sourceHashes), ...native.executables.map(entry => entry.path), ...sources, ...profile.seeds.map(seed => seed.observations.path)], () => artifacts);
