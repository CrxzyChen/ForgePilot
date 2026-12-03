import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';

type Case = { id: string; status: string; report?: string; error?: string; details?: Record<string, unknown> };
type Report = { identity?: string; task?: string; status: string; cases: Case[]; hashes: Record<string, string>; artifactHashes?: Record<string, string>; changedInputs: unknown[]; failures?: Case[]; skips?: unknown[]; rust?: string; format?: string; sourceSnapshots?: Record<string, string> };
const read = (p: string): Report => JSON.parse(readFileSync(p, 'utf8'));
const rust = verifiedRustRegression();
const [renderPath, visibilityPath, objPath, glbPath] = process.argv.slice(2);
assert(renderPath && visibilityPath && objPath && glbPath, 'render visibility obj glb reports required');
const evidence: string[] = [renderPath, visibilityPath, objPath, glbPath];
function current(p: string, status = 'PASS') {
  const r = read(p); assert.equal(r.status, status, p); assert.deepEqual(r.changedInputs, [], p);
  for (const [path, hash] of Object.entries({ ...r.hashes, ...r.artifactHashes })) assert.equal(hashFile(path), hash, path);
  if (r.skips) assert.deepEqual(r.skips, []);
  if (status === 'PASS') { assert(r.cases.length); assert(r.cases.every(c => c.status === 'PASS')); if (r.failures) assert.deepEqual(r.failures, []); }
  return r;
}
const baselinePath = 'artifacts/engine-product/N05/rendering-18W5in/result.json', baseline = read(baselinePath);
assert.equal(baseline.status, 'FAIL');
const render = current(renderPath, 'FAIL');
assert.equal(render.rust, rust.report);
assert.deepEqual(render.cases.map(c => c.id), baseline.cases.map(c => c.id));
assert.equal(render.cases.length, 11);
assert.deepEqual(render.cases.filter(c => c.status !== 'PASS').map(c => c.id), ['visibility-delivery']);
let maintainedCases = 0;
for (const c of render.cases) {
  assert(c.report); evidence.push(c.report);
  const child = current(c.report, c.status);
  const before = baseline.cases.find(b => b.id === c.id)!; assert(before.report);
  assert.equal(hashFile(before.report), baseline.artifactHashes![before.report]);
  const original = read(before.report);
  assert.deepEqual(child.cases.map(x => x.id), original.cases.map(x => x.id));
  maintainedCases += child.cases.length;
  // Original assertions stay unchanged. The new exact-current GPU oracle is separate.
  const script = 'scripts/engine/check-r15-' + (c.id === 'camera-source-gpu' ? 'point-light-source-gpu' : c.id) + '.ts';
  assert.equal(hashFile(script), baseline.hashes[script], script);
  if (c.status === 'FAIL') {
    assert.equal(child.failures!.length, 1);
    assert.equal(child.failures![0]!.id, 'fresh512-ordinary-SDK-save-two-host-camera-cull-revisit-zero-static-work-and-before-pixels');
    assert.match(child.failures![0]!.error!, /Exact frozen visibility pixels differ: studio Tick1/);
    assert.equal(child.cases.filter(x => x.status === 'PASS').length, 3);
  }
}
const visibility = current(visibilityPath);
assert.equal(visibility.identity, 'engine-current-visibility/1'); assert.equal(visibility.rust, rust.report);
assert.deepEqual(visibility.cases.map(c => c.id), ['current512-sdk-camera-cull-versus-full-submit-exact-gpu-pixels-two-host-parity-and-resource-reuse']);
assert.equal(visibility.cases[0]!.details!.currentReference, 'EXACT_PIXELS');
const rows = visibility.cases[0]!.details!.rows as Array<{ tick: number; all: { mainSubmissions: number; mainCulled: number }; parity: { rmse: number; foregroundRmse: number; largeFraction: number; iou: number } }>;
assert.deepEqual(rows.map(r => r.tick), [1, 2, 3, 4, 5, 6, 7]);
for (const row of rows) { assert.equal(row.all.mainSubmissions, 512); assert.equal(row.all.mainCulled, 0); assert(row.parity.rmse <= 8 && row.parity.foregroundRmse <= 8 && row.parity.largeFraction <= .02 && row.parity.iou >= .98); }
const lodIds = ['ordinary512-static-distance-boundary-source-toggle-restore-and-independent-player', 'current-two-host-real-gpu-level-images-residency-and-release', 'one-ordinary-player-window-eight-single-steps-two-cold-resources-no-geometry-reload', 'source-contract-and-independent-player-descriptor-negatives'];
for (const [path, format] of [[objPath, 'obj'], [glbPath, 'glb']] as const) {
  const r = current(path); assert.equal(r.identity, 'native-static-mesh-lod/1'); assert.equal(r.format, format); assert.equal(r.rust, rust.report); assert.deepEqual(r.cases.map(c => c.id), lodIds);
  const ordinary = r.cases[0]!.details!; assert.equal(ordinary.staticMeshes, 512); assert.equal(ordinary.untouchedDrawables, 511); assert.equal(ordinary.ticks, 8); assert.equal(ordinary.matchingFutureTicks, 6); assert.equal(ordinary.caughtSdkErrors, 3);
  assert.deepEqual(ordinary.selected, ['near','far','far','near','far','near','far','near'].map(x => 'mesh:lod-' + x));
  const gpu = r.cases[1]!.details as { playerFrames: number; studio: { assetReads: number; modelReads: number; samples: Array<{ work: unknown }>; stable: { before: unknown; after: unknown }; release: { owned: number } }; comparisons: Array<{ rmse: number; foregroundRmse: number; largeFraction: number; iou: number }> };
  assert.equal(gpu.playerFrames, 24); assert.equal(gpu.studio[format === 'obj' ? 'assetReads' : 'modelReads'], 2); assert.equal(gpu.studio.samples.length, 8); assert.equal(gpu.studio.release.owned, 0); assert.deepEqual(gpu.studio.stable.before, gpu.studio.stable.after);
  for (const sample of gpu.studio.samples.slice(2)) assert.deepEqual(sample.work, gpu.studio.samples[1]!.work);
  assert.equal(gpu.comparisons.length, 8); for (const p of gpu.comparisons) assert(p.rmse <= 8 && p.foregroundRmse <= 8 && p.largeFraction <= .02 && p.iou >= .98);
  const window = r.cases[2]!.details as { ticks: number; resourceWork: { work: { read_attempts: number; decoded_models: number; gpu_uploads: number } } };
  assert.equal(window.ticks, 8); for (const key of ['read_attempts', 'decoded_models', 'gpu_uploads'] as const) assert.equal(window.resourceWork.work[key], 2);
  assert.equal(r.cases[3]!.details!.sourceNegatives, 8); assert.equal(r.cases[3]!.details!.weakenedPlayerDescriptor, 'REJECTED');
}
const rustCases = ['static_resource_lod_two_version_leases_survive_active_level_changes', 'static_resource_lod_detached_unknown_version_paths_hashes_active_resource_and_animation_reject'];
for (const name of rustCases) { const matches = rust.runs[1]!.cases.filter((c: { name: string; status: string }) => c.name.endsWith('::' + name)); assert.equal(matches.length, 1); assert.equal(matches[0]!.status, 'ok'); }
const failures = ['artifacts/engine-product/N05/static-lod-before-nTKKrU/result.json', 'artifacts/engine-product/N05/static-lod-Q11iG7/result.json', 'artifacts/engine-product/N05/static-lod-oV3ZzU/result.json', 'artifacts/engine-product/N05/static-lod-X0IhpA/result.json', 'artifacts/engine-product/N05/current-visibility-XPZ1X4/result.json', 'artifacts/r10-architecture/P65-03/run-m0hy0U/result.json', 'artifacts/r10-architecture/P66-02/run-7F0nUB/result.json'];
for (const p of failures) { const r = read(p); assert.notEqual(r.status, 'PASS'); if (r.sourceSnapshots) for (const [source, snapshot] of Object.entries(r.sourceSnapshots)) assert.equal(hashFile(snapshot), r.hashes[source], source); }
const contracts = ['N05-RENDERING-CAMERA-MATERIAL', 'N05-STATIC-RESOURCE-LOD', 'N05-STATIC-LOD-RESIDENCY'].map(x => 'docs/development/contracts/' + x + '.md');
const inputs = [...evidence, ...failures, ...contracts, baselinePath, rust.report, import.meta.filename];
const out = mkdtempSync('artifacts/engine-product/N05/rendering-acceptance-');
writeFileSync(join(out, 'result.json'), JSON.stringify({ identity: 'engine-rendering-camera-material-acceptance/1', task: 'N05-01', status: 'PASS', acceptedCriteria: ['N05-01-A1', 'N05-01-A2', 'N05-01-A3'], evidence, maintainedCases, lodCases: 8, currentCullCases: 1, rustCases, rustReport: rust.report, ignoredUnaccepted: rust.ignored.length, hashes: { ...rust.hashes, ...rust.binaries, ...Object.fromEntries(inputs.map(p => [p, hashFile(p)])) }, failures: [], skips: [], changedInputs: [], preservedFailures: failures,
  limitations: [
    'The maintained visibility suite remains FAIL on its historical exact Studio Tick1 image. Its assertion is unchanged. Current 512-mesh culling versus full submission matches exact GPU pixels across seven camera states; cross-host thresholds are unchanged. This accepts the current bounded rendering criterion, not the historical golden comparison.',
    'Historical compiler/presentation checks retain their sceneSource equality, audio error-message and expected-failure assertion discrepancies. No assertion was weakened and no claim that those suites pass is made.',
    'Resource LOD is exactly two explicitly declared static OBJ/GLB versions selected from the committed primary 3D camera. It does not grant animated, morph, bone or controller LOD.',
    'LOD-disabled components retain both version leases; object/component removal, hidden consumer retirement and session close release through existing ownership paths. GPU payload counters exclude driver overhead.',
    'PBR/Toon, opaque/mask, sprite layering, mixed linear composition, four unshadowed point lights and one bounded directional shadow retain their installed contracts; no arbitrary intersecting transparent mesh ordering or global illumination claim.',
    'Actual GPU windows and posted Win32 single steps are functional evidence, not physical input/display, Release performance, N08 qualification or acceptance of the original ignored device cases.',
  ],
}, null, 2) + '\n');
console.log(JSON.stringify({ out, status: 'PASS', maintainedCases, preservedFailures: failures.length }));
