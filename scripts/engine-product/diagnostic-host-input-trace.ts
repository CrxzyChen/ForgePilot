/** Diagnostic build only: one main-process clock, bounded, opt-in. */
import { PerformanceObserver as HostTraceObserver } from 'node:perf_hooks';

const rows: unknown[] = [];
const owners = new WeakMap<object, number>();
let ownerCount = 0;
let enabled = false;
let overflow = 0;
function owner(value: object): number {
  let id = owners.get(value);
  if (id === undefined) { id = ++ownerCount; owners.set(value, id); }
  return id;
}
function append(row: unknown): void {
  if (rows.length < 16384) rows.push(row); else overflow++;
}
const gc = new HostTraceObserver(list => {
  if (enabled) for (const entry of list.getEntries())
    append({ kind: 'gc', t: entry.startTime, duration: entry.duration });
});
const trace = {
  owner,
  event(kind: string, value: object, data: object): void {
    if (enabled) append({ kind, t: performance.now(), owner: owner(value), ...data });
  },
  begin(): boolean {
    if (enabled) throw new Error('HOST_TRACE_ALREADY_ENABLED');
    rows.length = 0; overflow = 0; enabled = true;
    gc.observe({ entryTypes: ['gc'] });
    return true;
  },
  end() {
    if (!enabled) throw new Error('HOST_TRACE_NOT_ENABLED');
    for (const entry of gc.takeRecords()) append({ kind: 'gc', t: entry.startTime, duration: entry.duration });
    enabled = false; gc.disconnect();
    return { version: 'n08-host-input-trace/1', clock: 'electron-main-performance', overflow, rows };
  },
};
(globalThis as unknown as { __n08HostInputTrace: typeof trace }).__n08HostInputTrace = trace;
