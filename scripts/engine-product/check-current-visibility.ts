import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { visibilitySourceEvidence } from '../fixtures/visibility-source-evidence.ts';
import { captureMaterialViewport } from '../fixtures/material-viewport-capture.ts';
import { readRgbaCapture } from '../fixtures/read-rgba-capture.ts';
import { hashFile } from '../engine/evidence.ts';

const rust = verifiedRustRegression();
mkdirSync('artifacts/engine-product/N05', { recursive: true });
const out = mkdtempSync(resolve('artifacts/engine-product/N05/current-visibility-'));
const files: string[] = [];
const graph = buildSync({ entryPoints: [import.meta.filename, 'studio/electron/renderer/EngineViewport.tsx', 'studio/model/model-import-preview-worker.ts'], outdir: 'unused-current-visibility', write: false, bundle: true, platform: 'node', format: 'esm', packages: 'external', metafile: true });
const failure = 'artifacts/engine-functional/R15/visibility-delivery/run-CxQ7dr/result.json';
const hashes = Object.fromEntries([...new Set([...Object.keys(graph.metafile!.inputs), rust.report, failure, ...Object.keys(rust.binaries), 'docs/development/contracts/N05-RENDERING-CAMERA-MATERIAL.md'])].map(p => [p, hashFile(p)]));
const raw = (name: string, value: unknown) => { const p = join(out, name + '.json'); writeFileSync(p, JSON.stringify(value, null, 2)); files.push(p); return p; };
const cases: Array<{ id: string; status: string; details?: unknown; error?: string }> = [];
try {
  const failed = JSON.parse(readFileSync(failure, 'utf8')); assert.equal(failed.status, 'FAIL');
  assert.equal(failed.failures.length, 1); assert.match(failed.failures[0].error, /Exact frozen visibility pixels differ: studio Tick1/);
  const { players, studio, snapshots, root } = await visibilitySourceEvidence(out, files, { mode: 'game' });
  const referenceOut = join(out, 'unculled'); mkdirSync(referenceOut);
  const reference = await captureMaterialViewport(referenceOut, { root }, snapshots, files, (name, value) => { const p = join(referenceOut, name + '.json'); writeFileSync(p, JSON.stringify(value, null, 2)); files.push(p); return p; }, 'game', false, false, true);
  assert.equal(studio.release.owned, 0); assert.equal(reference.release.owned, 0);
  assert.deepEqual(studio.stable.before, studio.stable.after); assert.deepEqual(reference.stable.before, reference.stable.after);
  const rows = [];
  for (let i = 0; i < 7; i++) {
    const tick = i + 1, normal = studio.samples[i].visibilityLastFrame, all = reference.samples[i].visibilityLastFrame, p = players[i].staticMeshResources;
    assert.equal(normal.mainCandidates, 512); assert.equal(all.mainCandidates, 512); assert.equal(all.mainSubmissions, 512); assert.equal(all.mainCulled, 0);
    assert.equal(normal.mainSubmissions, p.visibilityLastFrameWork.mainSubmissions);
    assert.equal(normal.shadowSubmissions, p.visibilityLastFrameWork.shadowSubmissions);
    assert.equal(p.meshInstanceOutputWork.cached.bufferAllocations, 512); assert.equal(p.meshInstanceOutputWork.cached.outputUploads, 512); assert.equal(p.meshInstanceOutputWork.main.bufferAllocations, 0);
    const a = readRgbaCapture(join(out, 'studio-' + tick + '.png')), b = readRgbaCapture(join(referenceOut, 'studio-' + tick + '.png')), player = readRgbaCapture(join(out, 'player-' + tick + '.png'));
    assert(a.pixels.equals(b.pixels), 'Current cull/full-submit pixels differ at ' + tick);
    let square = 0, large = 0, union = 0, intersection = 0, foreground = 0;
    for (let pixel = 0; pixel < a.width * a.height; pixel++) {
      let onA = false, onB = false, max = 0, local = 0;
      for (let c = 0; c < 3; c++) { const va = a.pixels[pixel * 4 + c]!, vb = player.pixels[pixel * 4 + c]!, d = Math.abs(va - vb); local += d*d; max = Math.max(max, d); onA ||= va > 16; onB ||= vb > 16; }
      square += local; if (max > 32) large++; if (onA || onB) { union++; foreground += local; } if (onA && onB) intersection++;
    }
    const parity = { rmse: Math.sqrt(square / (a.width*a.height*3)), foregroundRmse: Math.sqrt(foreground/(union*3)), largeFraction: large/(a.width*a.height), iou: intersection/union };
    assert(union > 1000); assert(parity.rmse <= 8 && parity.foregroundRmse <= 8 && parity.largeFraction <= 0.02 && parity.iou >= 0.98, JSON.stringify(parity));
    rows.push({ tick, normal, all, parity });
  }
  assert(rows[0]!.normal.mainSubmissions < 51 && rows[0]!.normal.mainSubmissions > 0);
  assert.equal(rows[1]!.normal.mainSubmissions, 512);
  for (const i of [2, 4, 6]) assert.equal(rows[i]!.normal.mainSubmissions, rows[0]!.normal.mainSubmissions);
  assert(rows[5]!.normal.mainSubmissions > rows[0]!.normal.mainSubmissions && rows[5]!.normal.mainSubmissions < 512);
  raw('details', { rows, studio, reference, historicalExactPixels: 'FAIL_PRESERVED_NOT_WEAKENED', historicalFailure: failure });
  cases.push({ id: 'current512-sdk-camera-cull-versus-full-submit-exact-gpu-pixels-two-host-parity-and-resource-reuse', status: 'PASS', details: { rows, currentReference: 'EXACT_PIXELS', originalFailurePreserved: failure } });
} catch (e) { cases.push({ id: 'current512-sdk-camera-cull-versus-full-submit-exact-gpu-pixels-two-host-parity-and-resource-reuse', status: 'FAIL', error: e instanceof Error ? e.stack : String(e) }); }
const changedInputs = Object.entries(hashes).filter(([p, h]) => hashFile(p) !== h), failures = cases.filter(c => c.status === 'FAIL'), status = failures.length || changedInputs.length ? 'FAIL' : 'PASS';
writeFileSync(join(out, 'result.json'), JSON.stringify({ identity: 'engine-current-visibility/1', task: 'current-visibility', status, cases, failures, skips: [], changedInputs, hashes, artifactHashes: Object.fromEntries([...new Set(files)].map(p => [p, hashFile(p)])), rust: rust.report }, null, 2));
console.log(status + ' current-visibility; ' + out);
if (status !== 'PASS') process.exitCode = 1;
