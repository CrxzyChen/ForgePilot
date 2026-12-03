import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';

const hash = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
const rust = verifiedRustRegression();
const windowPath = process.argv[2];
assert(windowPath, 'Supply the actual Player window receipt');
const window = JSON.parse(readFileSync(windowPath, 'utf8'));
assert.equal(window.status, 'PASS');
assert.equal(window.projectionRefreshProbe, true);
assert.equal(window.checks.length, 5);
assert(window.checks.includes('ordinary-window-host-delivery-byte-reservation-and-cancel-release'));
for (const [path, sha] of Object.entries({ ...window.hashes, ...window.fixtureHashes }))
  assert.equal(hash(path), sha, path);
const names = [
  'player_delivery_budget_reports_bounded_reservation_before_dispatch',
  'player_delivery_paused_consumer_expires_without_polling_or_losing_commit',
  'player_delivery_rejected_output_keeps_real_tick_input_applied_and_requires_reopen',
  'player_delivery_input_action_bytes_reject_before_queue_ownership',
  'player_delivery_charge_counts_reserved_value_capacity_and_exact_boundary',
  'player_delivery_reservation_prevents_overcommit_and_keeps_terminal_space',
  'player_delivery_error_bound_preserves_large_commit_receipt',
  'player_delivery_production_byte_pressure_stops_host_and_preserves_fifo_on_close',
];
const cases = names.map(name => {
  const matches = rust.runs[1].cases.filter((c: {name: string}) => c.name.endsWith('::' + name));
  assert.equal(matches.length, 1, name);
  assert.equal(matches[0].status, 'ok', name);
  return { name, status: 'PASS', receipt: rust.report };
});
const baselinePath = 'artifacts/engine-product/N02/player-bounds-before-afb844eb/result.json';
const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
assert.equal(baseline.status, 'EXPECTED_FAILURE_BASELINE');
assert.equal(baseline.failed, 2);
assert.equal(baseline.cases.length, 2);
assert(baseline.cases.every((c: {status: string}) => c.status === 'FAIL'));
for (const [path, sha] of Object.entries(baseline.hashes)) assert.equal(hash(path), sha, path);
const own = [
  'scripts/engine-product/check-player-delivery-bounds.ts',
  'scripts/engine-product/check-player-window.py',
  'scripts/engine-product/prepare-schedule-window.ts',
  'scripts/engine/runtime-window-fixture.ts',
  'docs/development/contracts/N02-PLAYER-DELIVERY-BOUNDS.md',
];
mkdirSync('artifacts/engine-product/N02', {recursive: true});
const out = mkdtempSync('artifacts/engine-product/N02/player-bounds-progress-');
const report = {
  identity: 'engine-product-player-delivery-bounds-progress/1', task: 'N02-02',
  status: 'PARTIAL_IMPLEMENTATION_VERIFIED', acceptedTask: false, cases,
  receipts: { baseline: baselinePath, rust: rust.report, window: windowPath },
  receiptHashes: Object.fromEntries([baselinePath, rust.report, windowPath].map(p => [p, hash(p)])),
  hashes: {...rust.hashes, ...rust.binaries, ...Object.fromEntries(own.map(p => [p, hash(p)]))},
  rustSummaries: rust.runs.map((r: { summaries: unknown }) => r.summaries),
  ignored: rust.ignored, qualification: 'NOT_RUN',
  limits: { outputBytes: 8388608, queueBytes: 33554432, inputBytes: 262144, oldestMs: 5000 },
  limitations: [
    'Logical retained transport charge, not RSS or process memory qualification.',
    'A real Tick uses a stricter test-only output limit to force committed-output rejection; the capacity/FIFO test uses production limits and synthetic large detached DTOs.',
    'Native window check retains 512 objects and 16 systems. Posted Win32 messages are not physical input latency qualification.',
    '131 existing ignored tests remain unaccepted; source/binary binding does not turn them into passes.',
    'Window recovery buffer, latest-state coalescing, GPU generations and diagnostic bridge still require N02-02 implementation and joint acceptance.',
  ],
};
writeFileSync(join(out, 'result.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({out, status: report.status, cases: cases.length, acceptedTask: false}));
