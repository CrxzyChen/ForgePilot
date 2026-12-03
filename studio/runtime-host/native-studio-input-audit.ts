import { randomUUID } from 'node:crypto';

const TRACE_CAPACITY = 4096;
type PendingState = 'queued' | 'inFlight' | 'unconfirmed';
type Event = {
  stage: string;
  sequence?: number;
  tick?: number;
  action?: string;
  value?: number | boolean;
  source?: string;
  reason?: string;
};

/** Host-only bounded accounting. No audit identity or time enters game state. */
export class NativeStudioInputAudit {
  readonly id = `native-input:${randomUUID()}`;
  readonly #pending = new Map<number, PendingState>();
  readonly #events: Event[] = [];
  #eventsWritten = 0;
  #accepted = 0;
  #submitted = 0;
  #applied = 0;
  #cancelled = 0;
  #rejected = 0;
  #queued = 0;
  #inFlight = 0;
  #unconfirmed = 0;
  #peak = 0;
  #record(event: Event) {
    this.#events[this.#eventsWritten % TRACE_CAPACITY] = event;
    this.#eventsWritten++;
  }
  accept(
    tick: number,
    action: string,
    value: number | boolean,
    source: string,
  ) {
    if (this.#accepted === Number.MAX_SAFE_INTEGER)
      throw new Error('NATIVE_INPUT_SEQUENCE_EXHAUSTED');
    const sequence = ++this.#accepted;
    this.#pending.set(sequence, 'queued');
    this.#queued++;
    this.#peak = Math.max(this.#peak, this.#queued + this.#inFlight);
    this.#record({ stage: 'accepted', sequence, tick, action, value, source });
    return sequence;
  }
  reject(reason: string) {
    this.#rejected++;
    this.#record({ stage: 'rejected', reason });
  }
  submit(sequences: readonly number[], tick: number) {
    for (const sequence of sequences) {
      if (this.#pending.get(sequence) !== 'queued')
        throw new Error('NATIVE_INPUT_AUDIT_STATE');
      this.#pending.set(sequence, 'inFlight');
      this.#queued--;
      this.#inFlight++;
      this.#submitted++;
      this.#record({ stage: 'submitted', sequence, tick });
    }
  }
  apply(sequences: readonly number[], tick: number) {
    for (const sequence of sequences) {
      const state = this.#pending.get(sequence);
      if (state !== 'inFlight' && state !== 'unconfirmed')
        throw new Error('NATIVE_INPUT_AUDIT_STATE');
      if (state === 'inFlight') this.#inFlight--;
      else this.#unconfirmed--;
      this.#pending.delete(sequence);
      this.#applied++;
      this.#record({ stage: 'applied', sequence, tick });
    }
  }
  /** A returned failed suffix did not commit; retain it as queued input. */
  returnUncommitted(sequences: readonly number[], tick: number) {
    for (const sequence of sequences) {
      const state = this.#pending.get(sequence);
      if (state === 'inFlight') {
        this.#pending.set(sequence, 'queued');
        this.#inFlight--;
        this.#queued++;
        this.#record({ stage: 'uncommitted', sequence, tick });
      } else if (state === 'unconfirmed') {
        this.#pending.delete(sequence);
        this.#unconfirmed--;
        this.#cancelled++;
        this.#record({
          stage: 'cancelled',
          sequence,
          tick,
          reason: 'stopped-uncommitted',
        });
      } else throw new Error('NATIVE_INPUT_AUDIT_STATE');
    }
  }
  cancelOutstanding(reason: string) {
    this.cancel([...this.#pending.keys()],reason);
  }
  /** Only a confirmed native cancellation may retire an in-flight event. */
  cancel(sequences: readonly number[], reason: string) {
    for (const sequence of sequences) {
      const state=this.#pending.get(sequence);
      if(!state)throw new Error('NATIVE_INPUT_AUDIT_STATE');
      if (state === 'queued') this.#queued--;
      else if (state === 'inFlight') this.#inFlight--;
      else this.#unconfirmed--;
      this.#cancelled++;
      this.#record({ stage: 'cancelled', sequence, reason });
      this.#pending.delete(sequence);
    }
  }
  stop() {
    for (const [sequence, state] of this.#pending) {
      if (state === 'queued') {
        this.#pending.delete(sequence);
        this.#queued--;
        this.#cancelled++;
        this.#record({
          stage: 'cancelled',
          sequence,
          reason: 'stopped-before-dispatch',
        });
      } else if (state === 'inFlight') {
        this.#pending.set(sequence, 'unconfirmed');
        this.#inFlight--;
        this.#unconfirmed++;
        this.#record({
          stage: 'unconfirmed',
          sequence,
          reason: 'stopped-in-flight',
        });
      }
    }
  }
  uncertain(sequences: readonly number[], reason: string) {
    for (const sequence of sequences) {
      if (this.#pending.get(sequence) !== 'inFlight') continue;
      this.#pending.set(sequence, 'unconfirmed');
      this.#inFlight--;
      this.#unconfirmed++;
      this.#record({ stage: 'unconfirmed', sequence, reason });
    }
  }
  summary() {
    return {
      version: 'native-studio-input-audit/1' as const,
      id: this.id,
      accepted: this.#accepted,
      rejected: this.#rejected,
      submitted: this.#submitted,
      applied: this.#applied,
      cancelled: this.#cancelled,
      unconfirmed: this.#unconfirmed,
      queued: this.#queued,
      inFlight: this.#inFlight,
      queuePeak: this.#peak,
      traceCapacity: TRACE_CAPACITY,
      truncatedEvents: Math.max(0, this.#eventsWritten - TRACE_CAPACITY),
    };
  }
  report() {
    const count = this.#events.length;
    const first = Math.max(0, this.#eventsWritten - TRACE_CAPACITY);
    return {
      ...this.summary(),
      events: Array.from({ length: count }, (_, i) => ({
        ...this.#events[(first + i) % TRACE_CAPACITY]!,
      })),
    };
  }
}
export type NativeStudioInputSummary = ReturnType<
  NativeStudioInputAudit['summary']
>;
