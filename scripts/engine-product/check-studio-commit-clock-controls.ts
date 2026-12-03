import assert from 'node:assert/strict';
import { NativeCommitLedger } from '../../studio/runtime-host/native-commit-ledger.ts';
import type { NativeTickTiming } from '../../studio/contracts/session-data.ts';
import { runEngineGate } from '../engine/evidence.ts';

const identity = { session: 'session:clock', revision: 'revision:clock', tick: 0 };
const receipt = (start: number, count = 8) => ({ ...identity, start_tick: start, next_tick: start + count, failure: null,
  timing: { format: 'native-tick-timing/1', clock: { version: 'native-session-timing-clock/1', origin: 'NATIVE_SESSION_TIMING_ENABLED', status: 'MEASURED', failure: null },
    records: Array.from({ length: count }, (_, i) => ({ tick: start + i, elapsed_ms: .01, committed: true, completed_at_ns: String(start + i + 1) })) } as NativeTickTiming });
await runEngineGate('N08', 'engine-product-development/1', 'studio-commit-clock-controls', 'CLOCK_INTEGRITY_NOT_THROUGHPUT_QUALIFICATION', [
  { id: 'continuous-native-clock-detached-and-equal-times', run() {
    const l = new NativeCommitLedger(identity); l.record(receipt(0));
    const next = receipt(8); next.timing.records[0]!.completed_at_ns = '8'; l.record(next); l.close();
    const report = l.report(); assert.equal(report.status, 'COMPLETE'); assert.equal(report.completionClock.status, 'COMPLETE');
    assert.equal(report.completionClock.commits.length, 16);
    assert.deepEqual(report.completionClock.commits.map(r => r.tick), report.commits.map(r => r.tick));
    report.completionClock.commits[0]!.completedAtNs = '999'; assert.equal(l.report().completionClock.commits[0]!.completedAtNs, '1');
    return { commits: 16, detached: true, equalTimesAccepted: true };
  } },
  { id: 'bad-clock-does-not-rewrite-authoritative-cost-prefix', run() {
    const mutations: Array<[string, (r: ReturnType<typeof receipt>) => void]> = [
      ['missing-clock', r => { delete r.timing.clock; }],
      ['wrong-version', r => { r.timing.clock!.version = 'unknown' as never; }],
      ['wrong-origin', r => { r.timing.clock!.origin = 'unknown' as never; }],
      ['invalid-native-clock', r => { r.timing.clock!.status = 'INVALID'; }],
      ['native-failure', r => { r.timing.clock!.failure = 'CLOCK_REVERSED'; }],
      ['missing-time', r => { delete r.timing.records[0]!.completed_at_ns; }],
      ...['-1', '01', '1e3', '18446744073709551616', '999999999999999999999', 'NaN', '0'].map(value =>
        ['bad-value-' + value, (r: ReturnType<typeof receipt>) => { r.timing.records[0]!.completed_at_ns = value; }] as [string, (r: ReturnType<typeof receipt>) => void]),
      ['within-batch-reversal', r => { r.timing.records[2]!.completed_at_ns = '8'; }],
    ];
    for (const [, mutate] of mutations) {
      const l = new NativeCommitLedger(identity); l.record(receipt(0)); const bad = receipt(8); mutate(bad);
      l.record(bad); l.record(receipt(16)); l.close(); const report = l.report();
      assert.equal(report.status, 'COMPLETE'); assert.equal(report.commits.length, 24); assert.equal(report.afterTick, 24);
      assert.equal(report.completionClock.status, 'INVALID'); assert.equal(report.completionClock.commits.length, 8);
      assert(report.completionClock.failure);
    }
    return { rejected: mutations.map(([name]) => name), authorityPreserved: true };
  } },
  { id: 'bounded-clock-prefix-and-overflow', run() {
    const l = new NativeCommitLedger(identity);
    for (let i = 0; i < 43208; i += 8) { const r = receipt(i); r.timing.records.forEach(row => { row.completed_at_ns = '18446744073709551615'; }); l.record(r); }
    l.close(); const report = l.report(), clock = report.completionClock;
    assert.equal(clock.status, 'TRUNCATED'); assert.equal(clock.commits.length, 43200); assert.equal(clock.omitted, 8);
    assert.equal(clock.commits.at(-1)!.tick, 43200); assert.equal(report.afterTick, 43208);
    return { capacity: clock.capacity, omitted: clock.omitted, maximumWidthSerializedClockBytes: Buffer.byteLength(JSON.stringify(clock)) };
  } },
  { id: 'failed-tick-and-parent-invalidation-preserve-clock-prefix', run() {
    const l = new NativeCommitLedger(identity), r = receipt(0, 3);
    r.timing.records.push({ tick: 3, elapsed_ms: 1, committed: false, completed_at_ns: '4' });
    l.record({ ...r, failure: { code: 'FAILED', detail: 'controlled' } }); l.close();
    assert.equal(l.report().completionClock.status, 'INVALID'); assert.equal(l.report().completionClock.failure, 'NATIVE_TICK_FAILED');
    assert.equal(l.report().completionClock.commits.length, 3);
    const restored = new NativeCommitLedger(identity); restored.record(receipt(0)); restored.invalidate('WORLD_RESTORED'); restored.close();
    assert.equal(restored.report().completionClock.status, 'INVALID'); assert.equal(restored.report().completionClock.commits.length, 8);
    return { successfulPrefix: 3, failedAttemptExcluded: true, restoreInvalidates: true };
  } },
], [process.argv[1]!, 'docs/development/contracts/N08-STUDIO-COMMIT-CLOCK.json', 'studio/runtime-host/native-commit-ledger.ts',
  'studio/runtime-host/native-commit-clock.ts', 'studio/contracts/native-commit-ledger.ts', 'studio/contracts/session-data.ts', 'studio/runtime-host/native-tick-timing.ts']);
