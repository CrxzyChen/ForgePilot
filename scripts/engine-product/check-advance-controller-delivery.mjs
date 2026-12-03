import assert from 'node:assert/strict';
import {cpSync, readFileSync, writeFileSync, mkdtempSync} from 'node:fs';
import {resolve, join} from 'node:path';
import {build} from 'esbuild';
import {inflateRawSync, deflateRawSync} from 'node:zlib';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {PlayerSaveStore} from '../../studio/runtime-host/player-save-store.ts';
import {hashFile, runEngineGate} from '../engine/evidence.ts';

const contract = 'docs/development/contracts/N08-ADVANCE-CONTROLLER-DELIVERY.json';
const preparedPath = 'artifacts/engine-product/N08/studio-engine-profile-prepared-XapfnH/prepared.json';
const prepared = JSON.parse(readFileSync(preparedPath, 'utf8'));
for (const [path, hash] of Object.entries(prepared.projectHashes)) assert.equal(hashFile(path), hash);
const out = mkdtempSync(resolve('artifacts/engine-product/N08/advance-controller-delivery-'));
const root = join(out, 'fixture');
cpSync(resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-XapfnH/fixture/mixed'), root, {recursive: true});
const executable = resolve('target/debug/game-runtime.exe');
const deps = await build({entryPoints: [import.meta.filename, 'studio/workspace/runtime-session-worker.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', outdir: join(out, 'unused'), write: false, metafile: true, logLevel: 'silent'});
const options = {render: true, seed: 1801, componentObservation: 'presentation-audio2-components/1'};
function normalize(value) {
  const owned = structuredClone(value);
  function visit(row) {
    if (!row || typeof row !== 'object' || row instanceof ArrayBuffer || ArrayBuffer.isView(row)) return;
    for (const key of Object.keys(row)) {
      if (['session', 'sessionId'].includes(key)) row[key] = 'session:comparison';
      else visit(row[key]);
    }
  }
  visit(owned);
  return owned;
}
const files = [];
function comparePresentation(a, b, tick) {
  assert.deepEqual(normalize(a.renderSnapshot(1, tick)), normalize(b.renderSnapshot(1, tick)));
  assert.deepEqual(normalize(a.audioSnapshot()), normalize(b.audioSnapshot()));
  assert.deepEqual(normalize(a.uiCatalog), normalize(b.uiCatalog));
  for (const document of a.uiCatalog?.documents ?? []) assert.deepEqual(normalize(a.uiStateSnapshot(document.id)), normalize(b.uiStateSnapshot(document.id)));
}
await runEngineGate('N08', 'engine-product-development/1', 'advance-controller-delivery', 'ACTUAL_WORKER_AND_NATIVE_REQUEST_EQUIVALENCE_NOT_PERFORMANCE_QUALIFICATION', [
  {id: 'actual-worker-summary-versus-raw-advance-complete-32actor-world-render-audio-ui', async run() {
    const persistence = {root: join(out, 'saves'), gameId: 'fixture:advance-controller'};
    const combined = await NativeSessionHost.open(root, executable, {...options, persistence});
    let separate;
    try {
      separate = await NativeSessionHost.open(root, executable, {...options, persistence});
      comparePresentation(combined, separate, 0);
      for (let tick = 1; tick <= 64; tick++) {
        const a = await combined.advanceSummary([[]]);
        const b = await separate.advance([[]]);
        const {ticks, ...fields} = b;
        assert.deepEqual(normalize(a), normalize({...fields, receipt: 'native-advance-summary/1', committedTicks: ticks.length}));
        assert.equal(a.failure, null);
        comparePresentation(combined, separate, tick);
      }
      await combined.savePersistent('combined');
      await separate.savePersistent('separate');
      const store = new PlayerSaveStore(persistence.root, persistence.gameId);
      const saved = store.read('combined'), expected = store.read('separate');
      assert.equal(saved.dataVersion, 3);
      assert.deepEqual(saved, expected);
      files.push(join(persistence.root, 'combined.json'), join(persistence.root, 'separate.json'));
      return {ticks: 64, actors: 32, completePresentationEqualityEveryTick: true, completePhysicsSaveEqual: true};
    } finally {
      await combined.close('retire-compiler');
      await separate?.close('retire-compiler');
      await NativeSessionHost.shutdownIdleWorkers();
      assert(Object.values(combined.residency).every(v => v === 0));
      if (separate) assert(Object.values(separate.residency).every(v => v === 0));
    }
  }},
  {id: 'real-native-process-one-versus-two-requests-and-raw-frame-retained', async run() {
    const combined = await NativeProjectSession.open(root, executable, options);
    let separate;
    const rows = [];
    try {
      separate = await NativeProjectSession.open(root, executable, options);
      for (let tick = 1; tick <= 8; tick++) {
        const ca = combined.transportWork.dispatchedRequests, cb = separate.transportWork.dispatchedRequests;
        const a = await combined.advanceForHost([[]]);
        const b = await separate.advanceForHost([[]], true);
        assert.equal(a.nativeFrame, undefined);
        assert.equal(JSON.parse(b.nativeFrame).result.next_tick, tick);
        assert.deepEqual(normalize(a.summary), normalize(b.summary));
        const row = {tick, combined: combined.transportWork.dispatchedRequests - ca, separate: separate.transportWork.dispatchedRequests - cb};
        assert.deepEqual(row, {tick, combined: 1, separate: 2}); rows.push(row);
        comparePresentation(combined, separate, tick);
      }
      const path = join(out, 'requests.json'); writeFileSync(path, JSON.stringify(rows, null, 2)); files.push(path);
      return {rows, fullRawFrameStillAvailable: true};
    } finally {await combined.close(); await separate?.close();}
  }},
  {id: 'malformed-combined-receipts-reject-close-and-preserve-known-commit-frontier', async run() {
    const mutations = [
      ['version', r => r.version = 'wrong', false],
      ['extra-envelope-key', r => r.extra = true, false],
      ['advance-tick', r => r.advance.next_tick++, false],
      ['actor-source', r => r.actors[0].sourceHash = '0'.repeat(64), true],
      ['actor-world', r => r.actors[0].actorWorld[12]++, true],
      ['actor-order', r => r.actors.reverse(), true],
      ['pose-tick', r => r.pose.observation.tick++, true],
      ['pose-bytes', r => r.pose.rawBytes--, true],
      ['last-numeric-lane', r => {const values = inflateRawSync(Buffer.from(r.pose.valuesBase64, 'base64')); values.writeDoubleLE(NaN, values.length - 8); r.pose.valuesBase64 = deflateRawSync(values).toString('base64');}, true],
      ['mixed-presentation-failure', r => r.presentation_failure = {code: 'INJECTED_POSE_FAILURE', detail: 'fixture'}, true],
      ['postcommit-presentation-failure', r => {r.actors = null; r.pose = null; r.presentation_failure = {code: 'INJECTED_POSE_FAILURE', detail: 'fixture'};}, true],
    ];
    // Preserve the original method for explicit request.call(this, ...) below.
    // eslint-disable-next-line typescript/unbound-method
    const request = NativeRuntimeClient.prototype.request, rows = [];
    try {
      for (const [id, mutate, committed] of mutations) {
        const session = await NativeProjectSession.open(root, executable, {...options, collectCommitLedger: true});
        let injected = false;
        NativeRuntimeClient.prototype.request = async function(command, ...args) {
          const result = await request.call(this, command, ...args);
          if (command.op === 'advance_controller') {assert(!injected); injected = true; mutate(result);}
          return result;
        };
        try {
          await assert.rejects(session.advanceForHost([[]]));
          assert(injected);
          assert(Object.values(session.transportResidency).every(v => v === 0));
          assert.equal(session.commitLedger.commits.length, committed ? 1 : 0);
          assert.equal(session.commitLedger.status, 'INVALID');
          await assert.rejects(session.advanceForHost([[]]), error => error.code === 'NATIVE_LIFECYCLE_FAILED');
          rows.push({id, knownCommits: session.commitLedger.commits.length, invalid: true, disposed: true});
        } finally {NativeRuntimeClient.prototype.request = request; await session.close();}
      }
    } finally {NativeRuntimeClient.prototype.request = request;}
    const path = join(out, 'negative-receipts.json'); writeFileSync(path, JSON.stringify(rows, null, 2)); files.push(path);
    return {rejected: rows.length, rows};
  }},
], [...Object.keys(deps.metafile.inputs), contract, executable, preparedPath, ...Object.keys(prepared.projectHashes)], () => files);
