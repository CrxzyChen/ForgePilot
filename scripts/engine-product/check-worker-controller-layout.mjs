import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { build } from 'esbuild';
import { NativeRenderEncoder, NativeRenderDecoder } from '../../studio/presentation/native-render-bridge.ts';
import { packNativeControllerRenderPatch } from '../../studio/presentation/native-controller-render-transport.ts';
import { NativeWorkerControllerLayoutEncoder, NativeWorkerControllerLayoutDecoder, nativeWorkerRenderBuffer } from '../../studio/presentation/native-worker-controller-layout.ts';
import { runEngineGate } from '../engine/evidence.ts';
const fixture = 'artifacts/engine-product/N08/studio-engine-profile-prepared-e1L459/capture-JzmXBs/result.json';
const raw = JSON.parse(readFileSync(fixture, 'utf8'));
const frames = [raw.initial, raw.finalPaused].map(v => v.renderSnapshot.payload);
const encode = p => packNativeControllerRenderPatch(new NativeRenderEncoder().encode(p));
const identity = p => p.controller.observation;
const seed = () => {
  const encoder = new NativeWorkerControllerLayoutEncoder(), decoder = new NativeRenderDecoder('native-worker-transfer/1');
  decoder.apply(structuredClone(encoder.encode(encode(frames[0]))), identity(frames[0]));
  return { encoder, decoder };
};
const out = mkdtempSync(resolve('artifacts/engine-product/N08/worker-layout-check-')), artifacts = [];
const deps = await build({ entryPoints: [import.meta.filename], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('N08', 'engine-product-development/1', 'worker-controller-layout', 'PRIVATE_WORKER_LAYOUT_NOT_PERFORMANCE_QUALIFICATION', [
  { id: 'actual-node-worker-transfer-current32actor-layout-full-then-reuse-complete-original-values', async run() {
    const entry = join(out, 'worker.ts'), script = join(out, 'worker.mjs');
    const path = p => JSON.stringify(resolve(p).replaceAll('\\', '/'));
    writeFileSync(entry, `import {parentPort,workerData} from 'node:worker_threads';
import {NativeRenderEncoder} from ${path('studio/presentation/native-render-bridge.ts')};
import {packNativeControllerRenderPatch} from ${path('studio/presentation/native-controller-render-transport.ts')};
import {NativeWorkerControllerLayoutEncoder,nativeWorkerRenderBuffer} from ${path('studio/presentation/native-worker-controller-layout.ts')};
const layouts=new NativeWorkerControllerLayoutEncoder(),render=new NativeRenderEncoder();
for(const payload of workerData){const original=JSON.stringify(payload),delivery=layouts.encode(packNativeControllerRenderPatch(render.encode(payload))),buffer=nativeWorkerRenderBuffer(delivery);
parentPort.postMessage({kind:'frame',delivery},[buffer]);parentPort.postMessage({kind:'receipt',detached:buffer.byteLength,sourceUnchanged:JSON.stringify(payload)===original,work:layouts.work});}`);
    await build({ entryPoints: [entry], outfile: script, bundle: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'silent' }); artifacts.push(entry, script);
    const worker = new Worker(script, { workerData: frames }), rows = []; let timer;
    try { await new Promise((done, reject) => { timer = setTimeout(() => reject(Error('WORKER_LAYOUT_TIMEOUT')), 30000); worker.on('message', row => rows.push(row)); worker.on('error', reject); worker.on('exit', code => code ? reject(Error('WORKER_LAYOUT_EXIT ' + code)) : done()); }); }
    finally { clearTimeout(timer); await worker.terminate(); }
    const packets = rows.filter(r => r.kind === 'frame'), receipts = rows.filter(r => r.kind === 'receipt');
    assert.equal(packets.length, 2); assert.equal(receipts.length, 2);
    assert(receipts.every(r => r.detached === 0 && r.sourceUnchanged && r.work.layouts === 1 && r.work.logicalBytes <= r.work.capacityBytes));
    assert.equal(packets[0].delivery.version, 'native-worker-controller-layout/1'); assert.equal(packets[1].delivery.version, 'native-worker-controller-layout-reuse/1');
    const decoder = new NativeRenderDecoder('native-worker-transfer/1');
    for (const [i, row] of packets.entries()) { const buffer = nativeWorkerRenderBuffer(row.delivery); decoder.apply(row.delivery, identity(frames[i])); assert.equal(buffer.byteLength, 0); assert.deepEqual(decoder.payload, frames[i]); }
    const full = encode(frames[1]), reuse = packets[1].delivery;
    const fullBytes = Buffer.byteLength(JSON.stringify({ ...full, controller: { ...full.controller, values: undefined } }));
    const reuseBytes = Buffer.byteLength(JSON.stringify({ ...reuse, values: undefined }));
    // Delta render content differs in this comparison; count controller metadata alone too.
    const metadataBytes = Buffer.byteLength(JSON.stringify({ catalog: full.controller.catalog, observation: full.controller.observation }));
    assert(!('controller' in reuse) && !('catalog' in reuse)); assert(metadataBytes > 10000);
    return { actualWorker: true, actors: 32, actualTicks: frames.map(p => identity(p).tick), transferredBuffers: 2, fullValuesEqual: true, omittedRepeatedControllerMetadataBytes: metadataBytes, fullEnvelopeBytes: fullBytes, reuseEnvelopeBytes: reuseBytes, layout: receipts[1].work };
  } },
  { id: 'numeric-late-patch-identity-reference-and-replay-rejections-are-atomic', run() {
    let rejected = 0;
    const mutations = [
      p => p.serial = 1, p => p.layoutSerial++, p => p.extra = true, p => p.version = 'wrong',
      p => p.session = 'session:wrong', p => p.revision = 'wrong', p => p.patch.activeSceneId = 'scene:wrong',
      p => p.patch.controller = {}, p => p.tick++, p => p.values = p.values.slice(0, -1),
      p => p.values = new SharedArrayBuffer(p.values.byteLength),
      p => new DataView(p.values).setFloat64(p.values.byteLength - 8, NaN, true),
      p => p.patch.cameras.order = ['camera:missing'],
    ];
    for (const mutate of mutations) {
      const { encoder, decoder } = seed(), valid = encoder.encode(encode(frames[1])), previous = decoder.payload, bad = structuredClone(valid); mutate(bad);
      assert.throws(() => decoder.apply(bad, identity(frames[1]))); assert.equal(decoder.payload, previous);
      decoder.apply(structuredClone(valid), identity(frames[1])); assert.deepEqual(decoder.payload, frames[1]);
      assert.throws(() => decoder.apply(structuredClone(valid), identity(frames[1]))); rejected += 2;
    }
    const { encoder } = seed(), reuse = encoder.encode(encode(frames[1]));
    assert.throws(() => new NativeRenderDecoder('native-worker-transfer/1').apply(structuredClone(reuse), identity(frames[1])));
    assert.throws(() => new NativeRenderDecoder().apply(structuredClone(reuse), identity(frames[1])));
    assert.throws(() => new NativeRenderDecoder().apply(new NativeWorkerControllerLayoutEncoder().encode(encode(frames[0])), identity(frames[0])));
    return { rejected: rejected + 3, everyNumericPacketValidated: true, previousPayloadAndSerialSurviveFailure: true };
  } },
  { id: 'catalog-session-revision-scene-change-refresh-and-clear-lifetime', run() {
    for (const change of [p => p.controller.catalog.controllerPath = 'animations/changed.controller.json', p => p.controller.observation.session = 'session:changed', p => p.controller.observation.revision = 'changed', p => p.activeSceneId = 'scene:changed']) {
      const { encoder, decoder } = seed(), payload = structuredClone(frames[1]); change(payload);
      const full = encoder.encode(encode(payload)); assert.equal(full.version, 'native-worker-controller-layout/1'); decoder.apply(structuredClone(full), identity(payload)); assert.deepEqual(decoder.payload, payload);
      const reuse = encoder.encode(encode(payload)); assert.equal(reuse.version, 'native-worker-controller-layout-reuse/1'); decoder.apply(structuredClone(reuse), identity(payload));
    }
    const { encoder, decoder } = seed(), reuse = encoder.encode(encode(frames[1])); decoder.apply(undefined); assert(decoder.payload); decoder.apply(null); encoder.encode(null);
    assert.equal(encoder.work.layouts, 0); assert.equal(decoder.payload, undefined); assert.throws(() => decoder.apply(structuredClone(reuse), identity(frames[1])));
    const full = encoder.encode(encode(frames[0])); assert.equal(full.serial, 1); decoder.apply(structuredClone(full), identity(frames[0]));
    const plain = { ...structuredClone(frames[0]), activeSceneId: 'scene:empty' }; delete plain.controller;
    decoder.apply(encoder.encode(encode(plain))); assert.equal(encoder.work.layouts, 0); assert(!decoder.payload.controller);
    return { invalidationCases: 4, undefinedPreserves: true, nullAndControllerFreeClear: true, reopenedSerial: full.serial };
  } },
  { id: 'over-capacity-valid-label-layout-stays-full-and-no-number-history-retained', run() {
    const payload = structuredClone(frames[0]);
    for (const actor of payload.controller.observation.actors) for (const key of ['boneWorlds', 'nodeWorlds', 'poses'])
      actor[key] = Object.fromEntries(Object.entries(actor[key]).map(([id, value]) => [id.padEnd(160, 'x'), value]));
    const encoder = new NativeWorkerControllerLayoutEncoder(), decoder = new NativeRenderDecoder('native-worker-transfer/1');
    for (let i = 0; i < 2; i++) { const full = encoder.encode(encode(payload)); assert.equal(full.version, 'native-worker-controller-layout/1'); assert.equal(encoder.work.layouts, 0); decoder.apply(structuredClone(full), identity(payload)); assert.deepEqual(decoder.payload, payload); }
    const layoutDecoder = new NativeWorkerControllerLayoutDecoder(), delivery = new NativeWorkerControllerLayoutEncoder().encode(encode(payload));
    layoutDecoder.expand(delivery); layoutDecoder.commit(delivery, decoder.payload); assert.equal(layoutDecoder.work.layouts, 0);
    return { capacityBytes: encoder.work.capacityBytes, retainedLayouts: 0, fullFallbackValidated: true };
  } },
], [...Object.keys(deps.metafile.inputs), fixture, 'studio/workspace/runtime-session-worker.ts', 'docs/development/contracts/N08-WORKER-CONTROLLER-LAYOUT.json', 'artifacts/engine-product/N08/worker-layout-before-q0358dt3/result.json'], () => artifacts);
