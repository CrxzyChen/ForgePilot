import type { NativeCommitCompletionClockReport, NativeCommitFrontier } from '../contracts/native-commit-ledger.ts';
import type { NativeTickTiming } from '../contracts/session-data.ts';

const maxNativeClockNs = BigInt('18446744073709551615');
/** Native clock domain only. No host clock reads or receipt-arrival estimates. */
export class NativeCommitClock {
  readonly #commits: NativeCommitCompletionClockReport['commits'] = [];
  #last = BigInt(0);
  #failure: string | null = null;
  #received = false;
  #omitted = 0;
  record(timing: NativeTickTiming) {
    if (this.#failure) return;
    const clock = timing.clock;
    if (!clock || clock.version !== 'native-session-timing-clock/1' || clock.origin !== 'NATIVE_SESSION_TIMING_ENABLED' ||
      clock.status !== 'MEASURED' || clock.failure !== null) {
      this.#failure = 'INVALID_NATIVE_CLOCK_METADATA'; return;
    }
    // Validate the whole bounded batch before extending the diagnostic prefix.
    let last = this.#last;
    for (const row of timing.records) {
      const text = row.completed_at_ns;
      if (typeof text !== 'string' || text.length > 20 || !/^(0|[1-9]\d*)$/u.test(text)) {
        this.#failure = 'INVALID_NATIVE_CLOCK_VALUE'; return;
      }
      const value = BigInt(text);
      if (value > maxNativeClockNs || value < last) {
        this.#failure = 'INVALID_NATIVE_CLOCK_ORDER_OR_RANGE'; return;
      }
      last = value;
    }
    this.#last = last; this.#received = true;
    for (const row of timing.records) {
      if (!row.committed) continue;
      if (this.#commits.length < 43200) this.#commits.push({ tick: row.tick + 1, completedAtNs: row.completed_at_ns! });
      else this.#omitted++;
    }
  }
  report(parent: NativeCommitFrontier['status'], parentFailure: string | null): NativeCommitCompletionClockReport {
    const failure = this.#failure ?? parentFailure ?? (!this.#received && parent !== 'OPEN' ? 'MISSING_NATIVE_CLOCK' : null);
    return { version: 'studio-native-commit-clock/1', sourceVersion: 'native-session-timing-clock/1', origin: 'NATIVE_SESSION_TIMING_ENABLED',
      status: failure ? 'INVALID' : parent, failure, received: this.#received, capacity: 43200, omitted: this.#omitted,
      commits: this.#commits.map(row => ({ ...row })) };
  }
}
