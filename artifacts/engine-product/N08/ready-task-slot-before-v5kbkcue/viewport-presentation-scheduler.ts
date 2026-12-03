type Clock = {
  frame(callback: () => void): number;
  cancelFrame(handle: number): void;
  task(callback: () => void, delay: number): number;
  cancelTask(handle: number): void;
};
type Callbacks = {
  draw(): void;
  needsFrame(): boolean;
  canPrepare(): boolean;
  prepare(): 'pending' | 'ready' | 'idle';
  presentPrepared?(): boolean;
  failed(error: unknown): void;
};

/** One RAF and one optional task. A ready warm frame may consume the queued
 * RAF's draw slot early; callers without that callback remain RAF-only. */
export function createViewportPresentationScheduler(callbacks: Callbacks, clock: Clock = {
  frame: callback => window.requestAnimationFrame(callback),
  cancelFrame: handle => window.cancelAnimationFrame(handle),
  task: (callback, delay) => window.setTimeout(callback, delay),
  cancelTask: handle => window.clearTimeout(handle),
}) {
  let frame: number | undefined, task: number | undefined, attempts = 0, disposed = false;
  let presentedBeforeFrame = false, presentingPrepared = false, requestedAfterPresentation = false;
  const cancelTask = () => {
    if (task !== undefined) clock.cancelTask(task);
    task = undefined;
  };
  const prepare = () => {
    if (disposed || presentedBeforeFrame || task !== undefined || attempts >= 2 || !callbacks.canPrepare()) return;
    task = clock.task(() => {
      task = undefined;
      if (disposed) return;
      attempts++;
      try {
        const result = callbacks.prepare();
        if (result === 'pending') prepare();
        else if (result === 'ready') {
          presentingPrepared = true;
          try { presentedBeforeFrame = callbacks.presentPrepared?.() === true; }
          finally { presentingPrepared = false; }
        }
      }
      catch (error) { callbacks.failed(error); }
    }, attempts === 0 ? 0 : 4);
  };
  const request = () => {
    if (presentedBeforeFrame || presentingPrepared) requestedAfterPresentation = true;
    if (disposed || frame !== undefined) return;
    frame = clock.frame(() => {
      frame = undefined;
      if (disposed) return;
      cancelTask();
      attempts = 0;
      const presented = presentedBeforeFrame, requested = requestedAfterPresentation;
      presentedBeforeFrame = requestedAfterPresentation = false;
      if (!presented) callbacks.draw();
      if (requested || callbacks.needsFrame()) { request(); prepare(); }
    });
  };
  return {
    request,
    // Callers may request preparation before the queued RAF. It shares the
    // same allowance and handle as continuation after a pending draw.
    requestPreparation: () => { request(); prepare(); },
    dispose() {
      disposed = true;
      cancelTask();
      if (frame !== undefined) clock.cancelFrame(frame);
      frame = undefined;
    },
  };
}

/** Scheduling belongs to the mounted viewport, while callbacks belong to its
 * latest committed content effect. Replacing content must not postpone a queued
 * RAF or reset the per-frame preparation allowance. */
export function createViewportPresentationOwner(clock?: Clock) {
  const token = Object.freeze({});
  let current: Callbacks | undefined, disposed = false;
  const scheduler = createViewportPresentationScheduler({
    draw: () => current?.draw(),
    needsFrame: () => current?.needsFrame() ?? false,
    canPrepare: () => current?.canPrepare() ?? false,
    prepare: () => current?.prepare() ?? 'idle',
    presentPrepared: () => current?.presentPrepared?.() ?? false,
    failed: error => current?.failed(error),
  }, clock);
  return {
    token,
    request: scheduler.request,
    requestPreparation: scheduler.requestPreparation,
    install(callbacks: Callbacks) {
      if (disposed) throw Error('VIEWPORT_PRESENTATION_OWNER_DISPOSED');
      current = callbacks;
      return () => { if (current === callbacks) current = undefined; };
    },
    dispose() { disposed = true; current = undefined; scheduler.dispose(); },
  };
}
