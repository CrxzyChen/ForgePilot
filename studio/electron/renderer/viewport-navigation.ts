import type { ViewportNavigation } from './viewport-camera.ts';
export function defaultViewportNavigation(): ViewportNavigation {
  return { yaw: 0, pitch: 0, distance: 1, panX: 0, panY: 0 };
}
export function moveViewportNavigation(
  n: ViewportNavigation,
  mode: 'orbit' | 'pan',
  x: number,
  y: number,
  has3d = true,
) {
  if (mode === 'orbit') {
    n.yaw += x * 0.006;
    n.pitch = Math.max(-1.2, Math.min(1.2, n.pitch + y * 0.006));
  } else {
    const scale = has3d ? 0.02 : 0.04;
    n.panX -= x * scale * n.distance;
    n.panY += y * scale * n.distance;
  }
}
export function zoomViewportNavigation(n: ViewportNavigation, delta: number) {
  n.distance = Math.max(
    0.25,
    Math.min(4, n.distance * Math.exp(delta * 0.001)),
  );
}
