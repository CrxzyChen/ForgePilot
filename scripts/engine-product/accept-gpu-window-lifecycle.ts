import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';

const rust = verifiedRustRegression(), input = process.argv[2]!;
const paths = JSON.parse(readFileSync(input, 'utf8')) as Record<string, string>;
assert.deepEqual(Object.keys(paths).sort(), ['attachment', 'build', 'fence', 'frame', 'gpu', 'player', 'pool', 'retirement', 'studioCandidates', 'viewport'].sort());
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const proof = Object.fromEntries(Object.entries(paths).map(([name, path]) => {
  const r = read(path); assert.equal(r.status, 'PASS', name);
  for (const field of ['failures', 'skips', 'changedInputs']) if (r[field]) assert.deepEqual(r[field], [], name + ':' + field);
  for (const [p, h] of Object.entries({ ...r.hashes, ...r.artifactHashes, ...r.binaries })) assert.equal(hashFile(p), h, p);
  if (name !== 'build') { assert(r.cases.length); assert(r.cases.every((c: { status: string }) => c.status === 'PASS')); }
  return [name, r];
}));
assert.equal(proof.build.identity, 'engine-current-player-functional-build/1');
assert.equal(proof.build.rustReport, rust.report); assert.equal(hashFile(proof.build.log), proof.build.logHash);
for (const name of ['attachment', 'frame']) {
  const binary = Object.entries(proof[name].hashes).find(([p]) => resolve(p) === resolve('target/release/ai-game-player.exe'));
  assert(binary); assert.equal(binary[1], hashFile('target/release/ai-game-player.exe'));
}
const expected = {
  attachment: ['ordinary-thirtytwo-followers-real-studio-resize-context-loss-and-independent-player-device-destroy', 'ordinary-reopen-explicit-local-matrix-revision-invalidates-full-save-and-stale-source-hash-rejects', 'detached-studio-projection-late-affine-failure-preserves-entire-previous-publication'],
  frame: ['default-off-and-observed-complete-frame-path-preserve-exact-settled-parent-png', 'actual-device-loss-complete-ledger-boundary-and-recreated-parent-png-preserve-default-output'],
  player: ['normal14-complete-480physical-checkpoint120tick-continuation-equality-and-sdk-full-basic-full-same-device-cold-version-main-shadow'],
  retirement: ['pending-geometry-survives-resize-without-tick-replay', 'load-retires-unconsumed-old-candidate-before-new-world', 'basic-scene-does-not-inherit-old-candidate-timeout', 'new-scene-presents-and-close-drops-pending-owner'],
  studioCandidates: ['allocated-owned-candidates-original-gpu-results-no-redundant-round-trips-late-failures-old-lease-isolation'],
  fence: ['actualGPU-zero-timeout-fence-and-late-failure-isolation'],
  pool: ['actual128parts-full-validation-pending-cancellation-and-late-GPU-fault'],
  viewport: ['actual-source7-default-worker-paused-completion-retains-whole-composed-frame-before-full-validation'],
  gpu: ['static_resource_tests::device_recovery_recreates_gpu_and_rejects_old_generation', 'device_recovery::tests::device_recovery_close_prunes_pending_creation', 'renderer_gpu_diagnostics::tests::actual_gpu_readback_unsupported_cancellation_and_device_loss', 'sprite_resource_budget_tests::sprite_explicit_retirement_is_immediate_idempotent_and_rebuildable', 'sprite_resource_budget_tests::sprite_scene_boundary_retires_before_next_frame_and_preserves_live_slots'],
};
for (const [name, ids] of Object.entries(expected)) assert.deepEqual(proof[name].cases.map((c: { id: string }) => c.id), ids);
const a = proof.attachment.cases[0].details;
assert.equal(a.sourceTicks, 600); assert.equal(a.followers, 32); assert.equal(a.studioDeviceRebuild, 'ACTUAL_EXACT_PNG'); assert.equal(a.playerDeviceRebuild, 'ACTUAL_EXACT_PNG'); assert.deepEqual(a.resize, [640, 360, 1280, 720]);
const studio = read(a.raw); assert.equal(studio.release.owned, 0); assert.deepEqual(studio.lifecycle.beforeCalls, studio.lifecycle.afterCalls); assert(studio.lifecycle.device.actualDeviceLost && studio.lifecycle.device.actualDeviceRestored);
assert.equal(a.reports.length, 2);
for (const row of a.reports) { const process = read(row.processReport); assert.equal(process.exit, 0); const window = JSON.parse(process.stdout); assert.equal(window.ticksExecuted, 600); assert.equal(window.drawableCount, 672); assert.equal(window.deviceRecoveryAttempts, Number(row.recovery)); assert.equal(window.controllerWindowConstruction.residentOutputsAfterClose, 0); }
assert.equal(proof.attachment.cases[2].details.priorWholePublication, 'PRESERVED');
assert.equal(proof.attachment.cases[2].details.foreignSession, 'UNAVAILABLE');
for (const c of proof.frame.cases) assert.equal(c.details.actualPngBytesEqual, true);
const frame = proof.frame.cases[1].details.complete; assert.equal(frame.pendingCallbacks, 0); assert.equal(frame.pendingCpuMs, 0); assert.equal(frame.boundaries['device-lost'], 1); assert.equal(frame.boundaries.close, 1);
assert(frame.rows.some((r: { deviceGeneration: number }) => r.deviceGeneration === 1)); assert(frame.rows.some((r: { deviceGeneration: number }) => r.deviceGeneration === 2));
const player = proof.player.cases[0].details; assert.equal(player.fullCheckpointEqual, true); assert.equal(player.actualRestoredPngBytesEqual, true); assert.equal(player.sceneReplacements, 2); assert.equal(player.physicalSaveTick, 480); assert.equal(player.continuationTicks, 120);
const retirementRaw = join(dirname(paths.retirement!), 'gpu.json'), retirementProcess = join(dirname(paths.retirement!), 'process.json');
assert.deepEqual(read(retirementRaw).cases, proof.retirement.cases); assert.equal(read(retirementProcess).exit, 0);
assert.equal(proof.retirement.cases[1].detail.outputs, 0); assert.equal(proof.retirement.cases[1].detail.hasDeadline, false);
assert.equal(proof.retirement.cases[2].detail.pending, false); assert.equal(proof.retirement.cases[2].detail.hasDeadline, false);
const candidates = proof.studioCandidates.cases[0].details, fence = proof.fence.cases[0].details, pool = proof.pool.cases[0].details;
assert.equal(candidates.cases.length, 16); assert.equal(candidates.actualFieldsCompared, 128); assert.equal(candidates.ownedAfterClose, 0);
assert.equal(fence.cases.length, 11); assert.equal(fence.ownedAfterClose, 0); assert.equal(fence.syncsAfterClose, 0);
assert(fence.waits.every((w: { flags: number; timeout: number }) => w.flags === 0 && w.timeout === 0));
assert.equal(pool.cases.length, 10); assert.equal(pool.actualFieldsCompared, 3145728); assert.equal(pool.multichunkFieldsCompared, 6291456); assert.equal(pool.blockingWaits, 0); assert.equal(pool.ownedAfterClose, 0); assert.equal(pool.fullOutputValidation, true);
const viewport = proof.viewport.cases[0].details; assert.equal(viewport.sourceTicks, 600); assert.equal(viewport.actualNormalFrames, 20); assert.equal(viewport.trackedAfterClose, 0); assert.equal(viewport.reports.length, 2);
for (const row of viewport.reports) {
  const r = read(row.raw), p = r.asyncProbe;
  assert.equal(r.samples.length, 10); assert.equal(r.release.owned, 0); assert.equal(p.blockingWaits, 0); assert.equal(p.readbacksBeforeReady, 0); assert.equal(p.ownedSyncs, 0); assert(p.unchangedComposedFrames >= 9); assert(p.inputDispatches >= 10);
  for (const sample of r.samples) assert.equal(sample.selected.context.preserveDrawingBuffer, !row.existingNonPreservedContext);
}
assert.equal(proof.gpu.rust, rust.report); assert.equal(proof.gpu.details.device.generations.length, 4); assert.equal(proof.gpu.details.pool.active, 0); assert.equal(proof.gpu.details.pool.queued, 0);
for (const name of expected.gpu) { const original = rust.runs[1].cases.find((c: { name: string }) => c.name === name); assert(original.status.startsWith('ignored')); }
const beforePath = 'artifacts/engine-product/N05/lifecycle-before-C8U0Qv/result.json', before = read(beforePath);
assert.equal(hashFile(before.snapshot), before.sourceHash);
assert.equal(readFileSync(before.snapshot, 'utf8').replace("player=resolve('target/debug/ai-game-player.exe')", "player=resolve(process.argv[2]??'target/debug/ai-game-player.exe')"), readFileSync(before.source, 'utf8'));
const failedPath = 'artifacts/engine-functional/N05/current-gpu-viewport/run-yLFqkn/result.json', failedSnapshot = 'artifacts/engine-functional/N05/current-gpu-viewport/run-yLFqkn/check-current-gpu-viewport.ts', failed = read(failedPath);
assert.equal(failed.status, 'FAIL'); assert.equal(failed.failures.length, 1); assert.match(failed.failures[0].error, /true !== false/);
const frozenHash = Object.entries(failed.hashes).find(([p]) => p.replaceAll('\\', '/').endsWith('scripts/engine-product/check-current-gpu-viewport.ts'))?.[1]; assert.equal(hashFile(failedSnapshot), frozenHash);
const files = [input, ...Object.values(paths), retirementRaw, retirementProcess, beforePath, before.snapshot, failedPath, failedSnapshot, rust.report, import.meta.filename, 'docs/development/contracts/N05-GPU-WINDOW-LIFECYCLE.md'];
const out = mkdtempSync('artifacts/engine-product/N05/lifecycle-acceptance-');
writeFileSync(join(out, 'result.json'), JSON.stringify({ identity: 'engine-gpu-window-lifecycle-acceptance/1', task: 'N05-02', status: 'PASS', acceptedCriteria: ['N05-02-A1', 'N05-02-A2', 'N05-02-A3'], evidence: paths, actualCases: Object.values(expected).reduce((n, ids) => n + ids.length, 0), caseCoverage: expected, explicitGpuCases: expected.gpu, rustReport: rust.report, originalIgnored: rust.ignored.length, otherIgnoredNotAccepted: rust.ignored.length - expected.gpu.length, hashes: { ...rust.hashes, ...rust.binaries, ...Object.fromEntries(files.map(p => [p, hashFile(p)])) }, failures: [], skips: [], changedInputs: [], preservedFailedProbe: failedPath,
  limitations: [
    'Actual WebGL context loss and wgpu device.destroy on this GPU; not physical GPU removal, driver-crash recovery or administrator tracing qualification.',
    'The 600-Tick ordinary windows use current-source Release Player with original assertions and deadlines. Prior Debug timeout is not claimed fixed.',
    'Candidate cancellation/failure injection is explicit. Real window rendering, offscreen PlayerApp scene/load transitions, private GPU pool faults and Rust device cancellation remain separate evidence scopes.',
    'A new diagnostic incorrectly assumed the default controller context was non-preserved. Its failure and exact source are retained; the unchanged maintained test passes both actual preserved and explicitly non-preserved contexts.',
    'Only five named ignored GPU tests were explicitly executed. Other ignored tests remain unaccepted; functional resource payload accounting is not driver total-memory or long-duration performance qualification.',
    'No solver or external-I/O rollback is inferred from detached candidate preservation. Physical DPI, audio device, presentation latency and N08 performance qualification remain separate.',
  ],
}, null, 2) + '\n');
console.log(JSON.stringify({ out, status: 'PASS', actualCases: Object.values(expected).reduce((n, ids) => n + ids.length, 0) }));
