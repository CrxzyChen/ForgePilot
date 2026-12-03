import assert from 'node:assert/strict';
import { cpSync, readFileSync, readdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { build } from 'esbuild';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { RuntimePublicationEncoder, applyRuntimePublication, createRuntimeRenderPayloadOwner } from '../../studio/workspace/native-runtime-publication.ts';
import { packRuntimeControllerPublication } from '../../studio/workspace/native-runtime-controller-transport.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';
const contract = 'docs/development/contracts/N08-STABLE-ANIMATION-DELIVERY.json';
const preparedPath = 'artifacts/engine-product/N08/studio-engine-profile-prepared-XapfnH/prepared.json';
const prepared = JSON.parse(readFileSync(preparedPath, 'utf8'));
for (const [path, hash] of Object.entries(prepared.projectHashes)) assert.equal(hashFile(path), hash);
const out = mkdtempSync(resolve('artifacts/engine-product/N08/stable-animation-delivery-')), root = join(out, 'fixture');
cpSync(resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-XapfnH/fixture/mixed'), root, {recursive: true});
const executable = resolve('target/debug/game-runtime.exe');
const deps = await build({entryPoints: [import.meta.filename, 'studio/workspace/runtime-session-worker.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', outdir: join(out, 'unused'), write: false, metafile: true, logLevel: 'silent'});
const files = [], rows = [];
await runEngineGate('N08', 'engine-product-development/1', 'stable-animation-delivery', 'REAL_WORKER_AND_PRIVATE_RECEIVER_EXACT_WORK_NOT_WINDOW_QUALIFICATION', [
  {id: 'actual-worker32ticks-private-publication-full-values-and-static-array-identity', async run() {
    const host = await NativeSessionHost.open(root, executable, {render: true, seed: 1801, componentObservation: 'presentation-audio2-components/1'});
    const encoder = new RuntimePublicationEncoder('immutable-transport'), own = createRuntimeRenderPayloadOwner('message-port-transfer/1');
    let decoded, previousHost;
    try {
      for (let tick = 0; tick <= 32; tick++) {
        if (tick) assert.equal((await host.advanceSummary([[]])).failure, null);
        assert.equal(host.tick, tick);
        const identity = host.identity, renderSnapshot = host.renderSnapshot(1, tick);
        const expected = {status: 'running', sessionId: identity.session, executionRevision: identity.revision, generation: 1, sequence: tick, tick, seed: 1801, durationMs: null, stateHash: null, renderSnapshot};
        const publication = encoder.encode(expected), kind = publication.render.kind;
        const changed = kind === 'delta' ? publication.render.patch.drawables.changed.length : renderSnapshot.payload.drawables.length;
        const sameHostArray = previousHost === renderSnapshot.payload.drawables;
        const priorArray = decoded?.renderSnapshot.payload.drawables;
        const delivery = structuredClone(packRuntimeControllerPublication(publication));
        decoded = applyRuntimePublication(decoded, delivery, 'message-port-transfer/1');
        const payload = own(decoded.renderSnapshot.payload);
        decoded = {...decoded, renderSnapshot: {...decoded.renderSnapshot, payload}};
        assert.deepEqual(structuredClone(decoded), structuredClone(expected));
        const row = {tick, kind, changed, sameHostArray, sameReceiverArray: priorArray === payload.drawables, work: host.renderWork}; rows.push(row);
        writeFileSync(join(out, 'rows.json'), JSON.stringify(rows, null, 2));
        assert.equal(changed, tick ? 0 : 1153);
        if (tick) { assert(sameHostArray); assert(row.sameReceiverArray); }
        assert.equal(payload.controller.observation.tick, tick);
        previousHost = renderSnapshot.payload.drawables;
      }
    } finally { await host.close('retire-compiler'); await NativeSessionHost.shutdownIdleWorkers(); }
    assert.equal(rows.at(-1).work.convertedObjects, rows[0].work.convertedObjects);
    assert(Object.values(host.residency).every(value => value === 0));
    files.push(join(out, 'rows.json'));
    return {nativeTicks: 32, controllerPackets: 33, drawables: 1153, unchangedArrayAtHostAndReceiver: true, rows: join(out, 'rows.json'), residency: host.residency};
  }},
], [...Object.keys(deps.metafile.inputs), contract, preparedPath, executable, ...Object.keys(prepared.projectHashes), ...readdirSync(root, {recursive: true, withFileTypes: true}).filter(row => row.isFile()).map(row => join(row.parentPath, row.name))], () => files);
