/** A weak canvas owner survives resource-only renderer disposal. It never
 * creates a context during cleanup or exposes a GPU handle in a public DTO. */
import type { WebGlSurface } from './webgl-surface.ts';
const contexts = new WeakMap<WebGlSurface, WebGL2RenderingContext>();
export function rememberWebGlContext(canvas: WebGlSurface, context: WebGL2RenderingContext): void {
  contexts.set(canvas, context);
}
export function retireDetachedWebGlContext(canvas: HTMLCanvasElement):
  'retained-connected' | 'not-owned' | 'already-lost' | 'unavailable' | 'requested' {
  // React's connected StrictMode rehearsal and renderer mode switches retain
  // their canvas. Only final DOM removal ends this context's ownership.
  if (canvas.isConnected !== false) return 'retained-connected';
  return retireContext(canvas);
}
/** A Worker owns its surface until explicit shutdown, independently of DOM. */
export function retireWorkerWebGlContext(canvas: OffscreenCanvas) {
  return retireContext(canvas);
}
function retireContext(canvas: WebGlSurface):
  'not-owned' | 'already-lost' | 'unavailable' | 'requested' {
  const context = contexts.get(canvas);
  if (!context) return 'not-owned';
  if (context.isContextLost()) { contexts.delete(canvas); return 'already-lost'; }
  const extension = context.getExtension('WEBGL_lose_context');
  if (!extension) return 'unavailable';
  // The default presentation buffer is owned by the canvas, independently of
  // renderer textures/framebuffers. Final detach ends that ownership too.
  // Submit resource deletion outside RAF without blocking the gameplay thread.
  canvas.width = 0;
  context.flush();
  extension.loseContext();
  contexts.delete(canvas);
  return 'requested';
}
