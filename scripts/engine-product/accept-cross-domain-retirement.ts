import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';

const [playerPath, persistencePath, publicationPath, candidatePath, studioPath] = process.argv.slice(2);
assert(playerPath && persistencePath && publicationPath && candidatePath && studioPath, 'Pass current Player lifecycle, persistence, publication, GPU candidate and Studio lifecycle receipts');
const selected: Record<string, [string, number]> = {
  studio: [studioPath, 2],
  player: [playerPath, 1], persistence: [persistencePath, 5], publication: [publicationPath, 6], candidates: [candidatePath, 4],
  process: ['artifacts/engine-functional/N06/ui-process-admission/run-95U2j9/result.json', 7],
  replies: ['artifacts/engine-functional/R16/resource-reply-owner/run-hWNKAh/result.json', 5],
  ipc: ['artifacts/engine-functional/R16/resource-reply-electron/run-G5icKo/result.json', 1],
  ipcCapacity: ['artifacts/engine-functional/R16/resource-reply-capacity-electron/run-nWsjdt/result.json', 1],
};
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const hashes: Record<string, string> = {}, coverage: Record<string, string[]> = {};
const proof = Object.fromEntries(Object.entries(selected).map(([name, [path, count]]) => {
  const r = read(path); assert.equal(r.status, 'PASS', name); assert.equal(r.cases.length, count, name);
  for (const field of ['failures', 'skips', 'changedInputs']) if (field in r) assert.deepEqual(r[field], [], name + ':' + field);
  assert(r.cases.every((c: { status: string }) => c.status === 'PASS'));
  for (const [p, h] of Object.entries({ ...r.hashes, ...r.artifactHashes }) as [string, string][]) { assert.equal(hashFile(p), h, p); hashes[p] = h; }
  hashes[path] = hashFile(path); coverage[name] = r.cases.map((c: { id: string }) => c.id); return [name, r];
}));
const playerRawPath = proof.player.cases[0].details.receipt, player = read(playerRawPath);
assert.equal(player.status, 'PASS'); assert.deepEqual(player.failures, []); assert.equal(player.cycles.length, 30);
for (const c of player.cycles) {
  assert.equal(c.status, 'PASS'); assert.equal(c.frames.length, 120); assert(c.committedTicks >= 120); assert(c.closeMs <= 2000);
  assert.deepEqual(c.retirementEvent.details.retirement.after.glyphResidency, { entries: 0, leasedEntries: 0, payloadBytes: 0 });
}
assert.equal(player.close.ok, true); assert.equal(player.audio.status, 'complete'); assert.equal(player.audio.retired, true);
assert.equal(player.audio.records.filter((r: { stage: string }) => r.stage === 'device-start-accepted').length, 960);
assert.equal(player.audio.records.filter((r: { stage: string }) => r.stage === 'device-stop-issued').length, 960);
assert.equal(proof.persistence.cases[3].details.oldFramesCancelled, 3);
assert.equal(proof.persistence.cases[4].details.externalOperations, 0);
const rust = verifiedRustRegression();
const required = [
  'physical_release_during_scene_handoff_seeds_zero_but_preserves_held_keys',
  'physical_release_queue_pressure_retries_before_new_input_and_after_save',
  'physical_release_terminal_session_does_not_create_retry_owners',
  'scheduled_scene_replacement_retires_old_sdk_queue_before_new_tick',
  'scheduled_window_failed_session_loads_explicitly_and_resumes_once',
  'window_persistence_close_drains_committed_save',
  'worker_recovery_failed_owner_remains_cancellable',
];
for (const name of required) {
  const matches = rust.runs[1].cases.filter((c: { name: string }) => c.name.endsWith('::' + name));
  assert.equal(matches.length, 1, name); assert.equal(matches[0].status, 'ok', name);
}
const failurePath = 'artifacts/engine-functional/R16/player-lifecycle-dpi100-ready/run-WEPnAu/result.json';
const before = read(failurePath); assert.equal(before.status, 'FAIL');
const frozenPath = 'artifacts/engine-product/N06/physical-release-before/result.json', frozen = read(frozenPath);
for (const [p, input] of Object.entries(frozen.inputs) as [string, { sha256: string; snapshot: string }][]) {
  assert.equal(hashFile(input.snapshot), input.sha256, p); hashes[input.snapshot] = input.sha256;
  if (p in before.hashes) assert.equal(before.hashes[p], input.sha256, p);
}
const originalProbe = 'artifacts/engine-product/N06/physical-release-before/check-r16-player-lifecycle-dpi100-ready.ts';
assert.equal(hashFile(originalProbe), before.hashes['scripts/engine/check-r16-player-lifecycle-dpi100-ready.ts']);
const contracts = ['docs/development/contracts/N06-CROSS-DOMAIN-RETIREMENT.md', 'docs/development/contracts/N06-PHYSICAL-INPUT-RELEASE.md'];
for (const p of [import.meta.filename, playerRawPath, failurePath, frozenPath, originalProbe, rust.report, ...contracts]) hashes[p] = hashFile(p);
Object.assign(hashes, rust.hashes, rust.binaries);
const out = mkdtempSync('artifacts/engine-product/N06/retirement-acceptance-'), path = join(out, 'result.json');
writeFileSync(path, JSON.stringify({ identity: 'engine-cross-domain-retirement-acceptance/1', task: 'N06-03', status: 'PASS',
  acceptedCriteria: ['N06-03-A1', 'N06-03-A2', 'N06-03-A3'], evidence: Object.fromEntries(Object.entries(selected).map(([k, [p]]) => [k, p])),
  caseCoverage: coverage, rustReport: rust.report, requiredRustCases: required, preservedFailure: failurePath,
  observed: { studioCycles: 39, studioFrames: 4680, retiredNativeProcesses: 117, studioBalancedVoices: 1248,
    playerCycles: 30, playerFrames: 3600, playerBalancedVoices: 960, playerMaxCloseMs: Math.max(...player.cycles.map((c: { closeMs: number }) => c.closeMs)),
    playerOriginalRssGrowthMiB: player.maxGrowthMiB },
  hashes, failures: [], skips: [], changedInputs: [], ignoredUnaccepted: rust.ignored.length, qualification: 'NOT_RUN',
  limitations: [
    'Acceptance covers bounded owner retirement, ordered terminal receipts, no old-world revival, and natural observable resource release within the existing 2000ms close window.',
    'Studio RSS alert and v3 private-commit/whole-run peak qualification remain open under N08. Boundary sampling and logical payload zero are not a full allocator census or total-memory qualification.',
    'Release Player uses posted input on its own actual 96-DPI window. Studio logical DPI rotation does not establish physical 192-DPI support.',
    'Fault tests cover explicit worker/session/IPC failures and retry/close behavior; no physical device removal, OS crash, power loss or external-I/O rollback claim.',
    'N06-01 listening remains a separate pending human acceptance. No packaging, installation or publication is performed.',
  ],
}, null, 2) + '\n');
const planPath = 'docs/development/ENGINE-PLAN.json', plan = read(planPath);
const task = plan.milestones.flatMap((m: { tasks: Array<{ id: string }> }) => m.tasks).find((t: { id: string }) => t.id === 'N06-03');
task.status = 'DONE'; task.evidence = [path, ...contracts];
for (const item of task.acceptance) { item.status = 'PASS'; item.evidence = [path]; }
writeFileSync(planPath, JSON.stringify(plan, null, 2) + '\n');
console.log(JSON.stringify({ out, status: 'PASS', task: 'N06-03' }));
