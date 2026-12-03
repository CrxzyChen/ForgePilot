import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {cpSync, readFileSync, writeFileSync, mkdtempSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {PlayerSaveStore} from '../../studio/runtime-host/player-save-store.ts';
import {hashFile, runEngineGate} from '../engine/evidence.ts';
const preparedPath = 'artifacts/engine-product/N08/studio-engine-profile-prepared-MmMZIP/prepared.json';
const prepared = JSON.parse(readFileSync(preparedPath, 'utf8'));
for (const [path, hash] of Object.entries(prepared.projectHashes)) assert.equal(hashFile(path), hash);
const out = mkdtempSync(resolve('artifacts/engine-product/N08/native-compound-cost-check-')), root = join(out, 'fixture');
cpSync(resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-MmMZIP/fixture/mixed'), root, {recursive: true});
const executable = resolve('target/debug/game-runtime.exe');
const deps = await build({entryPoints: [import.meta.filename], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent'});
const files = [];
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
await runEngineGate('N08', 'engine-product-development/1', 'native-compound-cost', 'TRACE_BEHAVIOR_EQUIVALENCE_NOT_PERFORMANCE_QUALIFICATION', [
  {id: 'trace-disabled-quiet-enabled64cap-complete66tick32actor-values-and-physics-equal', async run() {
    const sessions = [], diagnostics = [], byteRows = [];
    const store = new PlayerSaveStore(join(out, 'saves'), 'fixture:native-compound-cost');
    try {
      for (const enabled of [false, true]) {
        const child = spawn(executable, enabled ? ['--trace-compound-cost'] : [], {cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']});
        const diagnostic = {enabled, bytes: 0, text: ''}; diagnostics.push(diagnostic);
        child.stderr.on('data', chunk => {diagnostic.bytes += chunk.byteLength; if (diagnostic.bytes <= 65536) diagnostic.text += chunk.toString('utf8');});
        const client = new NativeRuntimeClient({executable, projectRoot: root, transport: child});
        try {sessions.push(await NativeProjectSession.open(root, executable, {client, render: true, seed: 1801, componentObservation: 'presentation-audio2-components/1', collectCommitLedger: true}));}
        catch (error) {await client.dispose(); throw error;}
      }
      const [plain, observed] = sessions;
      for (let tick = 1; tick <= 66; tick++) {
        const a = await plain.advanceForHost([[]]);
        const before = observed.transportWork;
        const b = await observed.advanceForHost([[]]);
        byteRows.push({tick, bytes: observed.transportWork.receivedBytes - before.receivedBytes});
        assert.equal(observed.transportWork.dispatchedRequests - before.dispatchedRequests, 1);
        const {timing: ta, ...av} = a.summary, {timing: tb, ...bv} = b.summary;
        assert.equal(ta.records.length, 1); assert.equal(tb.records.length, 1);
        assert.deepEqual(normalize(av), normalize(bv));
        assert.deepEqual(normalize(plain.renderSnapshot(1, tick)), normalize(observed.renderSnapshot(1, tick)));
        assert.deepEqual(normalize(plain.audioSnapshot()), normalize(observed.audioSnapshot()));
        for (const doc of plain.uiCatalog?.documents ?? []) assert.deepEqual(normalize(plain.uiStateSnapshot(doc.id)), normalize(observed.uiStateSnapshot(doc.id)));
      }
      await plain.savePersistent(store, 'plain'); await observed.savePersistent(store, 'observed');
      assert.equal(store.read('plain').dataVersion, 3);
      assert.deepEqual(store.read('plain'), store.read('observed'));
    } finally {for (const session of sessions) await session.close();}
    assert.equal(diagnostics[0].bytes, 0);
    assert(diagnostics[1].bytes > 0 && diagnostics[1].bytes <= 65536);
    const lines = diagnostics[1].text.trim().split('\n').map(line => JSON.parse(line));
    assert.equal(lines.length, 128);
    const handlers = lines.filter(row => row.phase === 'compound'), frames = lines.filter(row => row.phase === 'frame');
    assert.equal(handlers.length, 64); assert.equal(frames.length, 64);
    for (let sequence = 0; sequence < 64; sequence++) {
      const handler = handlers[sequence], frame = frames[sequence];
      for (const row of [handler, frame]) {
        assert.equal(row.version, 'native-compound-cost-trace/1'); assert.equal(row.sequence, sequence); assert.equal(row.tick, sequence + 1);
      }
      assert.equal(handler.committed_ticks, 1); assert.equal(handler.presentation_failed, false); assert.equal(handler.gameplay_failed, false);
      for (const field of ['handler_wall_ms', 'advance_pose_wall_ms', 'step_wall_ms', 'encode_wall_ms']) assert(Number.isFinite(handler[field]) && handler[field] >= 0);
      assert(handler.handler_wall_ms >= handler.advance_pose_wall_ms + handler.encode_wall_ms);
      assert(handler.advance_pose_wall_ms >= handler.step_wall_ms);
      assert.equal(frame.cost.response_ok, true); assert.equal(frame.cost.stdout_bytes, byteRows[sequence].bytes);
      for (const field of ['frame_prepare_wall_ms', 'pipe_flush_wall_ms', 'frame_release_wall_ms']) assert(Number.isFinite(frame.cost[field]) && frame.cost[field] >= 0);
    }
    assert(sessions.every(session => Object.values(session.transportResidency).every(value => value === 0)));
    const tracePath = join(out, 'native-compound-cost.jsonl'), rowsPath = join(out, 'stdout-bytes.json');
    writeFileSync(tracePath, diagnostics[1].text); writeFileSync(rowsPath, JSON.stringify(byteRows, null, 2));
    files.push(tracePath, rowsPath, join(out, 'saves/plain.json'), join(out, 'saves/observed.json'));
    return {ticks: 66, actors: 32, quietDefaultStderrBytes: diagnostics[0].bytes, traceStderrBytes: diagnostics[1].bytes, handlers: 64, frames: 64,
      completePresentationAndPhysicsEqual: true, numericalBuffersAndSignedZeroPreservedByComparison: true, exactStdoutByteCounts: true};
  }},
], [...Object.keys(deps.metafile.inputs), executable, preparedPath, ...Object.keys(prepared.projectHashes), 'docs/development/contracts/N08-NATIVE-COMPOUND-COST.json'], () => files);
