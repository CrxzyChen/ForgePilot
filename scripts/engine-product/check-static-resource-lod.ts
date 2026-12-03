import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { createStaticResourceLodFixture } from './static-resource-lod-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { captureMaterialViewport } from '../fixtures/material-viewport-capture.ts';
import { readRgbaCapture } from '../fixtures/read-rgba-capture.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { hashFile } from '../engine/evidence.ts';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';

const rust = verifiedRustRegression();
const format = process.argv.includes('--glb') ? 'glb' : 'obj';
mkdirSync('artifacts/engine-product/N05', { recursive: true });
const out = mkdtempSync(resolve('artifacts/engine-product/N05/static-lod-'));
const files: string[] = [], cases: Array<{ id: string; status: string; details?: unknown; error?: string }> = [];
const graph = buildSync({ entryPoints: [import.meta.filename, 'studio/electron/renderer/EngineViewport.tsx', 'studio/model/model-import-preview-worker.ts'], outdir: 'unused-static-lod', write: false, bundle: true, platform: 'node', format: 'esm', packages: 'external', metafile: true });
const inputs = [...new Set([...Object.keys(graph.metafile!.inputs), rust.report, ...Object.keys(rust.binaries), 'scripts/engine-product/check-static-lod-window.py', 'docs/development/contracts/N05-STATIC-RESOURCE-LOD.md', 'docs/development/contracts/N05-STATIC-LOD-RESIDENCY.md'])];
const hashes = Object.fromEntries(inputs.map(p => [p, hashFile(p)]));
mkdirSync(join(out, 'inputs'));
const sourceSnapshots = Object.fromEntries(inputs.map((p, i) => { const target = join(out, 'inputs', String(i)); copyFileSync(p, target); return [p, target]; }));
const raw = (name: string, value: unknown) => { const p = join(out, name + '.json'); writeFileSync(p, JSON.stringify(value, null, 2)); files.push(p); return p; };
async function check(id: string, run: () => Promise<unknown>) {
  console.log('N05 static LOD', id);
  try { cases.push({ id, status: 'PASS', details: await run() }); } catch (e) { cases.push({ id, status: 'FAIL', error: e instanceof Error ? e.stack : String(e) }); }
}
const fixture = createStaticResourceLodFixture(out, format);
files.push(...fixture.files);
const pkg = prepareNativePlayerPackage(fixture.root, { id: 'fixture:static-lod', name: 'Static resource LOD', version: '1' }, fixture.manifest.scene, '0.4.0-preview.1').payload;
const packagePath = join(fixture.root, 'player.json'); writeFileSync(packagePath, JSON.stringify(pkg)); files.push(packagePath);
function player(path: string, ticks: number, name: string) {
  const destination = join(out, name + '.observation.json'), request = raw(name + '-request', { ticks, inputs: [] });
  const child = spawnSync(resolve('target/debug/ai-game-player.exe'), ['--package', path, '--observe-runtime', destination, '--request', request], { encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
  raw(name + '-process', { exit: child.status, error: child.error?.message, stdout: child.stdout, stderr: child.stderr });
  assert.equal(child.status, 0, child.stdout + child.stderr); files.push(destination);
  return JSON.parse(readFileSync(destination, 'utf8'));
}
const snapshots: RuntimeRenderSnapshot[] = [];
await check('ordinary512-static-distance-boundary-source-toggle-restore-and-independent-player', async () => {
  const host = await NativeProjectSession.open(fixture.root, resolve('target/debug/game-runtime.exe'), { render: true });
  let restored: NativeProjectSession | undefined;
  const selected: string[] = [], expected = ['near', 'far', 'far', 'near', 'far', 'near', 'far', 'near'];
  try {
    const initial = host.renderSnapshot(1, 0)!;
    assert.equal(initial.payload.drawables.length, 512);
    const unaffected = initial.payload.drawables.filter(d => d.objectId !== 'fixture:mesh');
    for (let tick = 1; tick <= 8; tick++) {
      assert.equal((await host.advance([[]])).failure, null);
      const snapshot = host.renderSnapshot(1, tick)!; snapshots.push(snapshot);
      const draw = snapshot.payload.drawables.find(d => d.objectId === 'fixture:mesh')!;
      assert.equal(draw.asset?.id, 'mesh:lod-' + expected[tick - 1]); selected.push(draw.asset!.id);
      snapshot.payload.drawables.filter(d => d.objectId !== 'fixture:mesh').forEach((d, i) => assert.equal(d, unaffected[i], 'unrelated source was rebuilt'));
      if (tick === 2) {
        assert.equal(snapshot.payload.cameras.find(c => c.primary && c.space === '3d')!.worldMatrix![14], 10);
        restored = await NativeProjectSession.open(fixture.root, resolve('target/debug/game-runtime.exe'), { render: true });
        await restored.restore(await host.checkpoint());
        assert.deepEqual(restored.renderSnapshot(1, tick)!.payload, snapshot.payload);
      } else if (tick > 2 && restored) {
        assert.equal((await restored.advance([[]])).failure, null);
        assert.deepEqual(restored.renderSnapshot(1, tick)!.payload, snapshot.payload);
        assert.deepEqual(await restored.checkpoint(), await host.checkpoint());
      }
      const observed = player(packagePath, tick, 'tick-' + tick);
      assert.equal(observed.status, 'completed');
      assert.deepEqual(observed.renderSnapshot.payload, snapshot.payload);
    }
    raw('snapshots', snapshots);
    return { staticMeshes: 512, untouchedDrawables: 511, selected, ticks: 8, restoreTick: 2, matchingFutureTicks: 6, exactBoundary: 10, caughtSdkErrors: 3 };
  } finally { await restored?.close(); await host.close(); }
});
await check('current-two-host-real-gpu-level-images-residency-and-release', async () => {
  assert.equal(snapshots.length, 8);
  const studio = await captureMaterialViewport(out, fixture, snapshots, files, raw, 'game', false, true);
  assert.equal(studio.release.owned, 0);
  assert.deepEqual(studio.stable.before, studio.stable.after);
  const players = [], comparisons = [];
  for (const snapshot of snapshots) {
    const capture = join(out, 'player-' + snapshot.tick + '.png');
    const child = spawnSync(resolve('target/debug/ai-game-player.exe'), ['--package', packagePath, '--smoke', '3', '--smoke-tick', String(snapshot.tick), '--smoke-capture', capture], { encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 16 * 1024 * 1024 });
    raw('window-' + snapshot.tick, { exit: child.status, error: child.error?.message, stdout: child.stdout, stderr: child.stderr });
    assert.equal(child.status, 0, child.stdout + child.stderr);
    const p = JSON.parse(child.stdout); assert.equal(p.ok, true); assert.equal(p.framesPresented, 3); assert.equal(p.capturedGpuFrame, true); players.push(p); files.push(capture);
    const a = readRgbaCapture(capture), b = readRgbaCapture(join(out, 'studio-' + snapshot.tick + '.png'));
    let square = 0, large = 0, union = 0, intersection = 0, foreground = 0;
    for (let i = 0; i < a.width * a.height; i++) {
      let onA = false, onB = false, max = 0, local = 0;
      for (let c = 0; c < 3; c++) { const va = a.pixels[i * 4 + c]!, vb = b.pixels[i * 4 + c]!, d = Math.abs(va - vb); local += d * d; max = Math.max(max, d); onA ||= va > 16; onB ||= vb > 16; }
      square += local; if (max > 32) large++; if (onA || onB) { union++; foreground += local; } if (onA && onB) intersection++;
    }
    const row = { tick: snapshot.tick, rmse: Math.sqrt(square / (a.width * a.height * 3)), foregroundRmse: Math.sqrt(foreground / (union * 3)), largeFraction: large / (a.width * a.height), iou: intersection / union };
    comparisons.push(row); assert(union > 10000); assert(row.rmse <= 8 && row.foregroundRmse <= 8 && row.largeFraction <= 0.02 && row.iou >= 0.98, JSON.stringify(row));
  }
  assert(!readRgbaCapture(join(out, 'studio-1.png')).pixels.equals(readRgbaCapture(join(out, 'studio-2.png')).pixels), 'LOD geometry did not change');
  assert(readRgbaCapture(join(out, 'studio-1.png')).pixels.equals(readRgbaCapture(join(out, 'studio-4.png')).pixels), 'Near revisit changed pixels');
  raw('gpu-details', { studio, players, comparisons });
  assert.equal(format === 'obj' ? studio.assetReads : studio.modelReads, 2, 'LOD revisits must reuse the two admitted resource versions');
  for (const sample of studio.samples.slice(2)) assert.deepEqual(sample.work, studio.samples[1].work, 'Warm LOD source geometry allocated/uploaded again');
  return { studio, comparisons, playerFrames: 24 };
});
await check('one-ordinary-player-window-eight-single-steps-two-cold-resources-no-geometry-reload', async () => {
  const directory = join(out, 'player-lifecycle');
  const child = spawnSync('python', ['scripts/engine-product/check-static-lod-window.py', resolve('target/debug/ai-game-player.exe'), packagePath, directory], { encoding: 'utf8', windowsHide: true, timeout: 180000 });
  raw('player-lifecycle-process', { exit: child.status, error: child.error?.message, stdout: child.stdout, stderr: child.stderr });
  const p = join(directory, 'result.json'); files.push(p, join(directory, 'stdout.txt'), join(directory, 'stderr.txt'));
  const result = JSON.parse(readFileSync(p, 'utf8')); assert.equal(child.status, 0, JSON.stringify(result.failures)); assert.equal(result.status, 'PASS');
  assert.deepEqual(result.publications.map((r: { tick: number }) => r.tick), [0,1,2,3,4,5,6,7,8]);
  return { report: p, ticks: 8, resourceWork: result.resourceWork, physicalInputQualification: 'NOT_RUN' };
});
await check('source-contract-and-independent-player-descriptor-negatives', async () => {
  const original = structuredClone(fixture.scene), target = (scene: typeof original) => scene.objects.find(o => o.id === 'fixture:mesh')!;
  const changes = [
    (s: typeof original) => { target(s).components.at(-1)!.data.version = 'native-static-mesh-lod/0'; },
    (s: typeof original) => { target(s).components.at(-1)!.data.distance = 0; },
    (s: typeof original) => { target(s).components.at(-1)!.data.distance = 100001; },
    (s: typeof original) => { target(s).components.at(-1)!.data.extra = true; },
    (s: typeof original) => { target(s).components.at(-1)!.data.farMesh = 'mesh:missing'; },
    (s: typeof original) => { target(s).components.at(-1)!.data.farMesh = 'mesh:lod-near'; },
    (s: typeof original) => { target(s).components.push({ ...structuredClone(target(s).components.at(-1)!), id: 'instance:duplicate-lod' }); },
    (s: typeof original) => { target(s).components.find(c => c.type === 'render:mesh3d')!.enabled = false; },
  ];
  for (const change of changes) { const s = structuredClone(original); change(s); fixture.put(fixture.manifest.scene, s); assert.throws(() => prepareNativeProjectDefinition(fixture.root), { code: 'NATIVE_MESH_LOD_INVALID' }); }
  fixture.put(fixture.manifest.scene, original);
  const bad = structuredClone(pkg);
  const native = bad.runtime.native as unknown as { program: { registry: { components: Array<{ type: string; fields: Array<{ name: string; constraints?: unknown }> }> } } };
  delete native.program.registry.components.find(c => c.type === 'render:mesh-lod')!.fields.find(f => f.name === 'distance')!.constraints;
  const path = join(fixture.root, 'weak-lod.json'); writeFileSync(path, JSON.stringify(bad)); files.push(path);
  const child = spawnSync(resolve('target/debug/ai-game-player.exe'), ['--package', path, '--observe-runtime', join(out, 'bad.json'), '--request', raw('bad-request', { ticks: 1, inputs: [] })], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  raw('weak-descriptor', { exit: child.status, stdout: child.stdout, stderr: child.stderr }); assert.equal(child.status, 1); assert.match(child.stdout + child.stderr, /NATIVE_MESH_LOD_INVALID/);
  return { sourceNegatives: changes.length, weakenedPlayerDescriptor: 'REJECTED' };
});
const changedInputs = Object.entries(hashes).filter(([p, h]) => hashFile(p) !== h), status = cases.every(c => c.status === 'PASS') && !changedInputs.length ? 'PASS' : 'FAIL';
writeFileSync(join(out, 'result.json'), JSON.stringify({ identity: 'native-static-mesh-lod/1', format, status, cases, hashes, sourceSnapshots, changedInputs, rust: rust.report, artifactHashes: Object.fromEntries([...new Set(files)].map(p => [p, hashFile(p)])), performanceQualification: 'NOT_RUN' }, null, 2));
console.log(JSON.stringify({ out, status, cases: cases.map(({ id, status, error }) => ({ id, status, error })) }));
assert.equal(status, 'PASS');
