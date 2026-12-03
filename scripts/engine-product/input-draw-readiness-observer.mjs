/** Diagnostic only: defer expensive page readback until a complete newer draw.
 * Readiness never passes a sample; the collector must still decode real pixels. */
export function waitForInputDraw(targetTick, timeoutMs) {
  if (!Number.isSafeInteger(targetTick) || targetTick < 0 || !Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2000)
    throw Error('INPUT_DRAW_WAIT_ARGUMENT');
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const canvas = document.querySelector('.game-runtime-editor .engine-viewport-webgl');
    if (!canvas) { reject(Error('INPUT_DRAW_CANVAS_MISSING')); return; }
    let done = false, timer, notifications = 0;
    const finish = (error, value) => {
      if (done) return;
      done = true; observer.disconnect();
      if (timer !== undefined) clearTimeout(timer);
      if (error) reject(error); else resolve(value);
    };
    const inspect = () => {
      try {
        if (globalThis.__n08RuntimeStatus !== 'running') throw Error('INPUT_DRAW_RUNTIME_STOPPED');
        if (!canvas.isConnected) throw Error('INPUT_DRAW_CANVAS_REMOVED');
        const tick = Number(canvas.dataset.renderTick), pending = canvas.dataset.renderPending === 'true';
        if (Number.isSafeInteger(tick) && tick > targetTick && !pending)
          finish(null, {version:'n08-input-draw-wait/1',targetTick,renderTick:tick,pending,
            started,ended:performance.now(),notifications});
      } catch (error) { finish(error); }
    };
    const observer = new MutationObserver(() => { notifications++; inspect(); });
    inspect();
    if (!done) {
      observer.observe(canvas, {attributes:true,attributeFilter:['data-render-tick','data-render-pending']});
      timer = setTimeout(() => finish(Error('INPUT_DRAW_WAIT_TIMEOUT')), timeoutMs);
    }
  });
}
