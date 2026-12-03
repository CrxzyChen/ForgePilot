import type { Identity, NativeAdvance } from '../contracts/session-data.ts';
import type { NativeCommitFrontier, NativeCommitLedgerReport } from '../contracts/native-commit-ledger.ts';
import { validNativeTickTiming } from './native-tick-timing.ts';
import { NativeCommitClock } from './native-commit-clock.ts';

const capacity = 43200;
type Receipt = Pick<NativeAdvance, 'session' | 'revision' | 'start_tick' | 'next_tick' | 'failure' | 'timing'>;
/** Optional bounded record of validated native commits and their native clock.
 * No local clock or world state; frontier reads never copy the commit arrays. */
export class NativeCommitLedger {
  readonly #identity: Identity;
  readonly #commits: NativeCommitLedgerReport['commits'] = [];
  readonly #clock = new NativeCommitClock();
  #afterTick: number;
  #omitted = 0;
  #failure: string | null = null;
  #closed = false;
  constructor(identity: Identity) {
    this.#identity = { ...identity };
    this.#afterTick = identity.tick;
  }
  invalidate(reason: string) { this.#failure ??= reason; }
  record(receipt: Receipt) {
    if (this.#failure) return;
    const count = receipt.next_tick - receipt.start_tick;
    if (this.#closed || receipt.session !== this.#identity.session ||
        receipt.revision !== this.#identity.revision ||
        receipt.start_tick !== this.#afterTick ||
        !Number.isSafeInteger(receipt.next_tick) || count < 0 ||
        !validNativeTickTiming(receipt.timing, true, receipt.start_tick, count, receipt.failure !== null)) {
      this.invalidate('INVALID_COMMIT_RECEIPT');
      return;
    }
    this.#clock.record(receipt.timing!);
    for (const row of receipt.timing!.records) {
      if (!row.committed) continue;
      if (this.#commits.length < capacity)
        this.#commits.push({ tick: row.tick + 1, simulationMs: row.elapsed_ms });
      else this.#omitted++;
    }
    this.#afterTick = receipt.next_tick;
    if (receipt.failure !== null) this.invalidate('NATIVE_TICK_FAILED');
  }
  close() { this.#closed = true; }
  #status(): NativeCommitFrontier['status'] {
    return this.#failure ? 'INVALID' : this.#omitted ? 'TRUNCATED' : this.#closed ? 'COMPLETE' : 'OPEN';
  }
  frontier(): NativeCommitFrontier {
    return { version: 'studio-native-commit-frontier/1', session: this.#identity.session,
      revision: this.#identity.revision, committedThrough: this.#afterTick, status: this.#status() };
  }
  report(): NativeCommitLedgerReport {
    return { version: 'studio-native-commit-ledger/1', session: this.#identity.session,
      revision: this.#identity.revision, beforeTick: this.#identity.tick, afterTick: this.#afterTick,
      commits: this.#commits.map(row => ({ ...row })), capacity, omitted: this.#omitted,
      failure: this.#failure, closed: this.#closed, status: this.#status(),
      completionClock: this.#clock.report(this.#status(), this.#failure) };
  }
}
