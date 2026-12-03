/** Diagnostic-build-only scalar tracing; no GPU calls or scheduling changes. */
type TraceRoot = {
  __n08FenceTrace?: { begin: () => void; end: () => void; report: () => Record<string, unknown> };
  __n08Frames?: unknown;
};
export function installPresentationInstanceTrace(root: TraceRoot = globalThis as unknown as TraceRoot) {
  const trace = root.__n08FenceTrace;
  if (!trace || root.__n08Frames) throw Error('INSTANCE_TRACE_INSTALL');
  const rows: number[][] = [];
  const ids = new WeakMap<object, number>();
  let enabled = false, next = 0, active = 0, overflow = 0, untrackedSteps = 0;
  const event = (kind: number, id: number, a = 0, b = 0, c = 0) => {
    if (!enabled || !id) return;
    if (rows.length >= 32768) { overflow++; return; }
    rows.push([kind, performance.now(), id, a, b, c]);
  };
  const begin = trace.begin, report = trace.report, end = trace.end;
  trace.begin = () => { begin(); enabled = true; };
  trace.end = () => { enabled = false; end(); };
  trace.report = () => ({ ...report(), instances: {
    version: 'n08-presentation-instance-trace/1', rows, created: next,
    overflow, untrackedSteps, active,
  } });
  root.__n08Frames = {
    start(pending: {input: {snapshot: {tick: number; sequence: number}}}, origin: number) {
      if (!enabled) return;
      if (ids.has(pending)) throw Error('INSTANCE_TRACE_DUPLICATE');
      const id = ++next;
      ids.set(pending, id);
      event(1, id, pending.input.snapshot.tick, pending.input.snapshot.sequence, origin);
    },
    step<T extends {done?: boolean; value?: unknown}>(pending: object, advance: () => T): T {
      const id = ids.get(pending) ?? 0, previous = active;
      if (enabled && !id) untrackedSteps++;
      active = id;
      event(2, id);
      try {
        const step = advance();
        event(3, id, step.done ? 2 : step.value === 'draw-ready' ? 1 : 0);
        return step;
      } catch (error) { event(3, id, 3); throw error; }
      finally { active = previous; }
    },
    main<T>(pending: object, create: () => T): T {
      const previous = active;
      active = ids.get(pending) ?? 0;
      try { return create(); } finally { active = previous; }
    },
    fence(fenceId: number, role: number) { event(6, active, fenceId, role); },
    cancel(pending: object) { event(4, ids.get(pending) ?? 0); },
    publish(pending: object) { event(5, ids.get(pending) ?? 0); },
  };
  return root.__n08Frames;
}
