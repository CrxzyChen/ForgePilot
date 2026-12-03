import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';

const hash = (p: string) => createHash('sha256').update(readFileSync(p)).digest('hex');
const rust = verifiedRustRegression();
const windowPath = process.argv[2];
assert(windowPath);
const window = JSON.parse(readFileSync(windowPath, 'utf8'));
assert.equal(window.status, 'PASS');
assert.equal(window.checks.length, 6);
assert(window.checks.includes('ordinary-window-recovery-buffer-charge-and-release'));
assert(window.checks.includes('ordinary-window-host-delivery-byte-reservation-and-cancel-release'));
assert.equal(window.recoveryBudget.pendingBytes, 0);
assert(window.recoveryBudget.peakBytes > 0);
for (const [p, sha] of Object.entries({ ...window.hashes, ...window.fixtureHashes })) assert.equal(hash(p), sha, p);
const names = [
  'player_projection_bounds_apply_failure_retains_unapplied_tail_for_terminal_record',
  'player_projection_bounds_real_buffer_reports_charge_and_releases_on_success',
  'player_projection_bounds_late_response_rejects_before_mutation_and_keeps_applied_input',
  'player_projection_bounds_production_bytes_reject_before_count_and_keep_terminal_stream',
  'player_projection_bounds_exact_deadline_latches_and_late_response_cannot_revive',
  'player_projection_bounds_rejected_persistence_preserves_result_without_payload_copy',
];
const cases = names.map(name => {
  const matches = rust.runs[1].cases.filter((c: {name: string}) => c.name.endsWith('::' + name));
  assert.equal(matches.length, 1, name); assert.equal(matches[0].status, 'ok', name);
  return {name, status: 'PASS'};
});
const baselinePath = join(readFileSync('artifacts/engine-product/N02/recovery-bounds-before-path.txt', 'utf8').trim(), 'result.json');
const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
assert.equal(baseline.status, 'EXPECTED_FAILURE_BASELINE'); assert.equal(baseline.failed, 2);
for (const [p, sha] of Object.entries(baseline.hashes)) assert.equal(hash(p), sha, p);
const own = ['scripts/engine-product/check-player-recovery-bounds.ts', 'scripts/engine-product/check-player-window.py',
  'scripts/engine-product/prepare-schedule-window.ts', 'scripts/engine/runtime-window-fixture.ts',
  'docs/development/contracts/N02-PLAYER-RECOVERY-BOUNDS.md'];
const out = mkdtempSync('artifacts/engine-product/N02/recovery-bounds-progress-');
const report = {identity: 'engine-product-player-recovery-bounds-progress/1', task: 'N02-02',
  status: 'PARTIAL_IMPLEMENTATION_VERIFIED', acceptedTask: false, cases,
  receipts: {baseline: baselinePath, rust: rust.report, window: windowPath},
  receiptHashes: Object.fromEntries([baselinePath, rust.report, windowPath].map(p => [p, hash(p)])),
  hashes: {...rust.hashes, ...rust.binaries, ...Object.fromEntries(own.map(p => [p, hash(p)]))},
  ignored: rust.ignored, qualification: 'NOT_RUN',
  limits: {pendingBytes: 33554432, pendingCount: 8, responseBytes: 8388608, ageMs: 5000},
  limitations: ['Logical owner charge is not process memory qualification.',
    'Production capacity tests inject synthetic large detached payloads after entering real worker/host recovery; they are not an admitted-content performance workload.',
    'The actual window proves ordinary recovery accounting/release. Timeout is exercised in PlayerApp with a real response held for 5.1 seconds and an injected exact deadline; no OS real-time preemption claim.',
    'Original ignored device cases remain unaccepted. N02-02 latest-picture coalescing, GPU generations and diagnostic bridge coverage remain required.']};
writeFileSync(join(out, 'result.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({out, status: report.status, cases: cases.length, acceptedTask: false}));
