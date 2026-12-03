import assert from 'node:assert/strict';
import {cpSync, readFileSync, mkdtempSync, writeFileSync} from 'node:fs';
import {resolve, join} from 'node:path';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {PlayerSaveStore} from '../../studio/runtime-host/player-save-store.ts';
import {hashFile, runEngineGate} from '../engine/evidence.ts';

const contract = 'docs/development/contracts/N08-COMMITTED-PRESENTATION-BORROW.json';
const beforePath = JSON.parse(readFileSync(contract, 'utf8')).before;
const before = JSON.parse(readFileSync(beforePath, 'utf8'));
for (const row of before.sources) assert.equal(hashFile(row.snapshot), row.sha256);
const original = resolve(before.sources.find(row => row.source === 'target/debug/game-runtime.exe').snapshot);
const executable = resolve('target/debug/game-runtime.exe');
const preparedPath = 'artifacts/engine-product/N08/studio-engine-profile-prepared-MmMZIP/prepared.json';
const prepared = JSON.parse(readFileSync(preparedPath, 'utf8'));
for (const [path, hash] of Object.entries(prepared.projectHashes)) assert.equal(hashFile(path), hash);
const out = mkdtempSync(resolve('artifacts/engine-product/N08/committed-presentation-borrow-check-'));
const root = join(out, 'fixture');
cpSync(resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-MmMZIP/fixture/mixed'), root, {recursive: true});
const deps = await build({entryPoints: [import.meta.filename], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent'});
const options = {render: true, seed: 1801, componentObservation: 'presentation-audio2-components/1', collectCommitLedger: true};
function normalize(value) {
  const owned = structuredClone(value);
  function visit(row) {
    if (!row || typeof row !== 'object' || row instanceof ArrayBuffer || ArrayBuffer.isView(row)) return;
    for (const key of Object.keys(row)) {
      if (['session', 'sessionId'].includes(key)) row[key] = 'session:comparison';
      else visit(row[key]);
    }
  }
  visit(owned); return owned;
}
const files = [];
await runEngineGate('N08', 'engine-product-development/1', 'committed-presentation-borrow', 'FROZEN_PROCESS_EQUIVALENCE_NOT_PERFORMANCE_QUALIFICATION', [
  {id: 'frozen-owned-versus-current-borrowed-600ticks32actors-complete-physical-state', async run() {
    const sessions = [], rows = [];
    const store = new PlayerSaveStore(join(out, 'saves'), 'fixture:committed-presentation-borrow');
    try {
      sessions.push(await NativeProjectSession.open(root, original, options));
      sessions.push(await NativeProjectSession.open(root, executable, options));
      const [a, b] = sessions;
      for (let tick = 0; tick <= 600; tick++) {
        if (tick > 0) {
          const x = await a.advanceForHost([[]]), y = await b.advanceForHost([[]]);
          const {timing: tx, ...xs} = x.summary, {timing: ty, ...ys} = y.summary;
          assert.equal(tx.records.length, 1); assert.equal(ty.records.length, 1);
          assert.equal(xs.failure, null); assert.equal(ys.failure, null);
          assert.deepEqual(normalize(xs), normalize(ys));
          rows.push({tick, originalSimulationMs: tx.records[0].elapsed_ms, currentSimulationMs: ty.records[0].elapsed_ms});
        }
        assert.deepEqual(normalize(a.renderSnapshot(1, tick)), normalize(b.renderSnapshot(1, tick)));
        assert.deepEqual(normalize(a.audioSnapshot()), normalize(b.audioSnapshot()));
        assert.deepEqual(normalize(a.uiCatalog), normalize(b.uiCatalog));
        for (const doc of a.uiCatalog?.documents ?? []) assert.deepEqual(normalize(a.uiStateSnapshot(doc.id)), normalize(b.uiStateSnapshot(doc.id)));
        if (tick === 300 || tick === 600) {
          await a.savePersistent(store, `original-${tick}`); await b.savePersistent(store, `current-${tick}`);
          assert.equal(store.read(`original-${tick}`).dataVersion, 3);
          assert.deepEqual(store.read(`original-${tick}`), store.read(`current-${tick}`));
          files.push(join(out, `saves/original-${tick}.json`), join(out, `saves/current-${tick}.json`));
        }
      }
    } finally {for (const session of sessions) await session.close();}
    assert(sessions.every(session => Object.values(session.transportResidency).every(v => v === 0)));
    const rowsPath = join(out, 'simulation-rows.json');
    writeFileSync(rowsPath, JSON.stringify(rows, null, 2)); files.push(rowsPath);
    return {ticks: 600, actors: 32, comparedPresentationFrames: 601, physicalSaveTicks: [300, 600],
      completeSummaryRenderAudioUiEqual: true, numericalBuffersAndSignedZeroPreservedByComparison: true,
      timingQualification: 'NOT_RUN_DEBUG_SEMANTIC_COMPARISON'};
  }},
], [...Object.keys(deps.metafile.inputs), executable, original, contract, beforePath, preparedPath, ...Object.keys(prepared.projectHashes),
  'crates/engine-world/src/native_components/observation.rs', 'crates/engine-runtime/src/native_execution/animation_clock/presentation.rs',
  'crates/engine-runtime/src/native_execution/animation_clock/actions.rs', 'crates/engine-runtime/src/native_execution/animation_clock/deformations.rs'], () => files);
