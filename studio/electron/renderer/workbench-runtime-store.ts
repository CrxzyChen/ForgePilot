import type { RuntimeSessionSummary } from '../../workspace/workspace-types.ts';

type Lifecycle = Pick<RuntimeSessionSummary, 'sessionId' | 'generation' | 'backend' | 'status'>;
type PresentationClock = { request(callback: () => void): number; cancel(handle: number): void };

/** One publication owner; subscriptions never create an independent wire baseline. */
export function createWorkbenchRuntimeStore(initial: RuntimeSessionSummary, clock: PresentationClock = {
  request: callback => requestAnimationFrame(callback), cancel: handle => cancelAnimationFrame(handle),
}) {
  let current = initial;
  let presentation = initial;
  let pending: number | undefined, epoch = 0;
  let lifecycle: Lifecycle = selectLifecycle(initial);
  const listeners = new Set<() => void>();
  const lifecycleListeners = new Set<() => void>();
  const presentationListeners = new Set<() => void>();
  const cancelPresentation = () => {
    epoch++;
    if (pending !== undefined) clock.cancel(pending);
    pending = undefined;
  };
  const present = () => {
    if (presentation === current) return;
    presentation = current;
    for (const listener of presentationListeners) listener();
  };
  const schedulePresentation = (boundary: boolean) => {
    if (!presentationListeners.size || boundary) {
      cancelPresentation(); present(); return;
    }
    if (pending !== undefined || presentation === current) return;
    const own = ++epoch;
    pending = clock.request(() => {
      // cancelAnimationFrame alone cannot revoke a callback already dispatched.
      if (epoch !== own) return;
      pending = undefined; present();
    });
  };
  const subscribe = (set: Set<() => void>, listener: () => void) => {
    set.add(listener);
    return () => { set.delete(listener); };
  };
  return {
    getSnapshot: () => current,
    getPresentationSnapshot: () => presentation,
    getLifecycle: () => lifecycle,
    subscribe: (listener: () => void) => subscribe(listeners, listener),
    subscribeLifecycle: (listener: () => void) => subscribe(lifecycleListeners, listener),
    subscribePresentation(this: void, listener: () => void) {
      presentationListeners.add(listener);
      return () => {
        presentationListeners.delete(listener);
        if (!presentationListeners.size) {
          cancelPresentation(); presentation = current;
        }
      };
    },
    publish(this: void, next: RuntimeSessionSummary, requested?: Pick<RuntimeSessionSummary, 'sessionId' | 'generation'>) {
      // Command replies may install a replacement only while the requesting
      // identity is still current. Publications own independent session changes.
      if (requested && (current.sessionId !== requested.sessionId || current.generation !== requested.generation) &&
        (current.sessionId !== next.sessionId || current.generation !== next.generation)) return false;
      // A late command snapshot cannot replace a newer publication of this session.
      if (next === current || (
        current.sessionId === next.sessionId && current.generation === next.generation &&
        (current.sequence ?? -1) > (next.sequence ?? -1)
      )) return false;
      const inputCommitted = current.sessionId === next.sessionId &&
        current.generation === next.generation &&
        current.nativeInput !== undefined && next.nativeInput !== undefined &&
        current.nativeInput.id === next.nativeInput.id &&
        next.nativeInput.applied > current.nativeInput.applied;
      current = next;
      const changed = lifecycle.sessionId !== next.sessionId ||
        lifecycle.generation !== next.generation || lifecycle.backend !== next.backend ||
        lifecycle.status !== next.status;
      if (changed) lifecycle = selectLifecycle(next);
      for (const listener of listeners) listener();
      if (changed) for (const listener of lifecycleListeners) listener();
      // Reliable consumers see every admitted commit first. Committed input
      // effects must reach the viewport without another store-owned RAF wait.
      // Ordinary background updates still coalesce at the next frame boundary.
      schedulePresentation(changed || inputCommitted);
      return true;
    },
  };
}

function selectLifecycle(runtime: RuntimeSessionSummary): Lifecycle {
  return {
    sessionId: runtime.sessionId,
    generation: runtime.generation,
    backend: runtime.backend,
    status: runtime.status,
  };
}

export type WorkbenchRuntimeStore = ReturnType<typeof createWorkbenchRuntimeStore>;
