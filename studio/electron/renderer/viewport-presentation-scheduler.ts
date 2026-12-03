export type ViewportPresentationClock = {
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
  failed(error: unknown): void;
};

/** One RAF and one optional task, owned by a single viewport effect. Tasks can
 * only advance preparation; drawing and publication remain in the RAF callback. */
export function createViewportPresentationScheduler(callbacks: Callbacks, clock: ViewportPresentationClock = {
  frame: callback => window.requestAnimationFrame(callback),
  cancelFrame: handle => window.cancelAnimationFrame(handle),
  task: (callback, delay) => window.setTimeout(callback, delay),
  cancelTask: handle => window.clearTimeout(handle),
}) {
  let frame: number | undefined, task: number | undefined, attempts = 0, disposed = false;
  const cancelTask = () => {
    if (task !== undefined) clock.cancelTask(task);
    task = undefined;
  };
  const prepare = () => {
    if (disposed || task !== undefined || attempts >= 2 || !callbacks.canPrepare()) return;
    task = clock.task(() => {
      task = undefined;
      if (disposed) return;
      attempts++;
      try { if (callbacks.prepare() === 'pending') prepare(); }
      catch (error) { callbacks.failed(error); }
    }, attempts === 0 ? 0 : 4);
  };
  const request = () => {
    if (disposed || frame !== undefined) return;
    frame = clock.frame(() => {
      frame = undefined;
      if (disposed) return;
      cancelTask();
      attempts = 0;
      callbacks.draw();
      if (callbacks.needsFrame()) { request(); prepare(); }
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
export function createViewportPresentationOwner(clock?: ViewportPresentationClock) {
  const token = Object.freeze({});
  let current: Callbacks | undefined, disposed = false;
  const scheduler = createViewportPresentationScheduler({
    draw: () => current?.draw(),
    needsFrame: () => current?.needsFrame() ?? false,
    canPrepare: () => current?.canPrepare() ?? false,
    prepare: () => current?.prepare() ?? 'idle',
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
