/** Fixed commit windows; measurement validity is separate from qualification. */
import assert from 'node:assert/strict';

const ns = value => {
  assert.equal(typeof value, 'string'); assert.match(value, /^(0|[1-9]\d*)$/u);
  const n = BigInt(value); assert(n <= ((1n << 64n) - 1n) * 1000000000n + 999999999n); return n;
};
export function measureCommitClock(window, elapsedMs) {
  const ledger = window.commitLedger;
  assert.equal(window.commitLedgerWorkerClosed, true);
  assert.equal(ledger.version, 'native-player-commit-ledger/1');
  assert.equal(ledger.status, 'MEASURED'); assert.equal(ledger.failure, null); assert.equal(ledger.omitted, 0);
  assert.equal(ledger.capacity, 43200); assert(ledger.session && ledger.revision);
  assert.equal(ledger.clock.version, 'native-player-commit-clock/1'); assert.equal(ledger.clock.origin, 'LEDGER_CREATION');
  assert.equal(ledger.beforeTick, 0); assert(Number.isSafeInteger(ledger.afterTick) && ledger.afterTick >= 720);
  assert.equal(ledger.commits.length, ledger.afterTick); assert(ledger.commits.length <= ledger.capacity);
  assert(Number.isFinite(elapsedMs) && elapsedMs > 0);
  const processBound = BigInt(Math.ceil(elapsedMs * 1000000));
  let previous = ns(ledger.clock.boundAtNs);
  const clocks = new Map();
  for (const [i, row] of ledger.commits.entries()) {
    assert.equal(row.tick, i + 1); assert(Number.isFinite(row.simulationMs) && row.simulationMs >= 0);
    const at = ns(row.completedAtNs); assert(at >= previous && at <= processBound); previous = at;
    clocks.set(row.tick, at);
  }
  const interval = (first, last) => {
    const elapsed = clocks.get(last) - clocks.get(first); assert(elapsed > 0n);
    const count = last - first;
    const gaps = Array.from({ length: count }, (_, i) => Number(clocks.get(first + i + 1) - clocks.get(first + i)) / 1e6);
    const sorted = [...gaps].sort((a, b) => a - b);
    return { firstTick: first, lastTick: last, intervals: count, elapsedNs: String(elapsed),
      commitsPerSecond: count * 1e9 / Number(elapsed), gapP95Ms: sorted[Math.ceil(count * .95) - 1], gapMaxMs: Math.max(...gaps),
      schedulerDurationNs: String(BigInt(count) * 16666667n), deviationNs: String(elapsed - BigInt(count) * 16666667n) };
  };
  return { identity: 'n08-player-commit-clock-measurement/1', status: 'MEASURED', qualification: 'NOT_RUN',
    fixedWindow: interval(120, 720), segments: [120, 240, 360, 480, 600].map(t => interval(t, t + 120)),
    firstToLast: interval(1, ledger.afterTick), totalCommits: ledger.commits.length,
    rowStorageBytes: ledger.rowStorageBytes, dpi: window.nativeUi.dpi,
    scope: 'Successful-step hook monotonic time; not simulation duration, presentation cadence, GPU completion or visible frames.' };
}

export function rejectCorruptClocks(window, elapsedMs) {
  const mutations = [
    ['missing-time', r => { delete r.commitLedger.commits[150].completedAtNs; }],
    ['nondecimal-time', r => { r.commitLedger.commits[150].completedAtNs = '1e9'; }],
    ['reversed-time', r => { r.commitLedger.commits[150].completedAtNs = '0'; }],
    ['missing-clock', r => { delete r.commitLedger.clock; }],
    ['unknown-clock', r => { r.commitLedger.clock.version = 'unknown'; }],
    ['failed-ledger', r => { r.commitLedger.failure = 'CLOCK_REVERSED'; }],
    ['truncated-ledger', r => { r.commitLedger.status = 'TRUNCATED'; }],
    ['omitted-commit', r => { r.commitLedger.omitted = 1; }],
    ['missing-commit', r => { r.commitLedger.commits.splice(150, 1); }],
    ['duplicate-tick', r => { r.commitLedger.commits[150].tick--; }],
    ['missing-endpoint', r => { r.commitLedger.commits.length = 719; r.commitLedger.afterTick = 719; }],
    ['clock-outside-process', r => { r.commitLedger.commits.at(-1).completedAtNs = '999999999999999999999'; }],
    ['zero-window', r => { for (const row of r.commitLedger.commits) row.completedAtNs = r.commitLedger.clock.boundAtNs; }],
    ['worker-open', r => { r.commitLedgerWorkerClosed = false; }],
  ];
  for (const [name, mutate] of mutations) { const copy = structuredClone(window); mutate(copy); assert.throws(() => measureCommitClock(copy, elapsedMs), undefined, name); }
  return mutations.map(([name]) => name);
}
