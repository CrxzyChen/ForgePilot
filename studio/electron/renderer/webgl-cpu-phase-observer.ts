/** Opt-in bounded CPU diagnostics. These are submission/validation durations,
 * never GPU timestamps or a replacement for uninstrumented frame qualification. */
export class WebGlCpuPhaseObserver {
  private idleStarted:number|undefined;
  private idleMs=0;
  private pending: { tick: number; start: number; last: number; phases: Record<string, number>; subcosts: Record<string, number>; work: Record<string, number> } | undefined;
  private samples: { tick: number; elapsedMs: number; phases: Record<string, number>; subcosts: Record<string, number>; work: Record<string, number> }[] = [];
  begin(tick: number) {
    this.idleStarted=undefined;this.idleMs=0;
    const start = performance.now();
    this.pending = { tick, start, last: start, phases: {}, subcosts: {}, work: {} };
  }
  abort(){this.pending=undefined;this.idleStarted=undefined;}
  pause(){this.idleStarted=performance.now();}
  resume(){if(this.idleStarted!==undefined){const elapsed=performance.now()-this.idleStarted;this.idleMs+=elapsed;
    if(this.pending){this.pending.start+=elapsed;this.pending.last+=elapsed;}this.idleStarted=undefined;}}
  activeNow(){return performance.now()-this.idleMs;}
  cost(name: string, elapsedMs: number) {
    if (this.pending) this.pending.subcosts[name] = (this.pending.subcosts[name] ?? 0) + elapsedMs;
  }
  count(name: string, value: number) { if (this.pending) this.pending.work[name] = value; }
  mark(name: string) {
    if (!this.pending) return;
    const now = performance.now();
    this.pending.phases[name] = now - this.pending.last;
    this.pending.last = now;
  }
  finish() {
    if (!this.pending) return;
    this.mark('completion');
    this.samples.push({ tick: this.pending.tick, elapsedMs: this.pending.last - this.pending.start,
      phases: { ...this.pending.phases }, subcosts: { ...this.pending.subcosts }, work: { ...this.pending.work } });
    if (this.samples.length > 128) this.samples.shift();
    this.pending = undefined;
  }
  report() { return this.samples.map(sample => ({ ...sample, phases: { ...sample.phases }, subcosts: { ...sample.subcosts }, work: { ...sample.work } })); }
}
