/** Candidate only: one quiet RAF at the first picture of a running lifecycle. */
type Owner = { sessionId?: string; generation?: number; status: string; tick: number };
type Frame = { sessionId: string; generation: number; tick: number };
type Clock = { request(callback: () => void): number; cancel(handle: number): void };

export function createRuntimePresentationTransition(clock: Clock) {
  let owner: Owner | undefined;
  let phase: 'IDLE' | 'ARMED' | 'HOLDING' | 'SETTLED' = 'IDLE';
  let handle: number | undefined, epoch = 0, disposed = false;
  let arms = 0, holds = 0, releases = 0, cancellations = 0, lastReason = '';
  const listeners = new Set<() => void>();
  const notify = () => {
    // A listener can replace the active content owner while handling release.
    const snapshot = Array.from(listeners);
    for (const listener of snapshot) listener();
  };
  const cancel = (reason: string, expected?: Pick<Frame, 'sessionId' | 'generation'>) => {
    if(expected && (expected.sessionId!==owner?.sessionId || expected.generation!==owner?.generation))return;
    if (phase !== 'ARMED' && phase !== 'HOLDING') return;
    const wasHolding = phase === 'HOLDING';
    epoch++;
    if (handle !== undefined) clock.cancel(handle);
    handle = undefined;
    phase = 'SETTLED';
    cancellations++;
    lastReason = reason;
    if (wasHolding) notify();
  };
  return {
    observe(next: Owner) {
      if (disposed) return;
      if (owner?.sessionId === next.sessionId && owner?.generation === next.generation && owner?.status === next.status) return;
      cancel('lifecycle');
      owner = { sessionId: next.sessionId, generation: next.generation, status: next.status, tick: next.tick };
      phase = next.status === 'running' && next.sessionId !== undefined && next.generation !== undefined ? 'ARMED' : 'IDLE';
      if (phase === 'ARMED') arms++;
    },
    presented(frame: Frame) {
      if (disposed || phase !== 'ARMED' || !owner || frame.sessionId !== owner.sessionId ||
          frame.generation !== owner.generation || frame.tick < owner.tick) return false;
      phase = 'HOLDING';
      holds++;
      const token = ++epoch;
      handle = clock.request(() => {
        if (disposed || token !== epoch || phase !== 'HOLDING') return;
        handle = undefined;
        phase = 'SETTLED';
        releases++;
        lastReason = 'quiet-frame';
        notify();
      });
      notify();
      return true;
    },
    isHolding: () => phase === 'HOLDING',
    activity: cancel,
    failed(reason: string, expected: Pick<Frame, 'sessionId' | 'generation'>) {
      // Before the first valid picture there is no queued transition work.
      // Original errors/retries remain owned by the viewport; do not turn
      // asynchronous resource admission into cancellation of first readiness.
      if(phase==='HOLDING')cancel(reason,expected);
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    dispose() {
      disposed = true;
      cancel('disposed');
      listeners.clear();
    },
    report: () => ({ phase, owner, arms, holds, releases, cancellations, lastReason, pending: handle !== undefined }),
  };
}

export type RuntimePresentationTransition = ReturnType<typeof createRuntimePresentationTransition>;
