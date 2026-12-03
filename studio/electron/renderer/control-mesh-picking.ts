import type { Vector3 } from '../../contracts/model-geometry.ts';
import type { ControlMesh } from '../../model/control-mesh.ts';

import {
  modelCameraBasis,
  modelCameraDepthRange,
  modelCameraRay,
  MODEL_PROJECTION,
  type ModelCamera,
} from './model-picking.ts';

type Projected = { x: number; y: number; depth: number };
export type ControlCageHit = {
  kind: 'vertex' | 'edge';
  id: string;
  distancePx: number;
  depth: number;
};

/** Explicit X-ray control-cage picking; not an occlusion-aware surface pick.
 * Coordinates/radius are CSS pixels. Model transforms are supplied by the caller.
 * Never consumes subdivided triangles or returns tessellation offsets.
 */
export function pickControlCage(
  mesh: ControlMesh,
  camera: ModelCamera,
  x: number,
  y: number,
  width: number,
  height: number,
  kind: 'vertex' | 'edge',
  radiusPx: number,
  toWorld: (point: Vector3) => Vector3 = (point) => point,
): ControlCageHit | null {
  if (
    !modelCameraRay(camera, x, y, width, height) ||
    !Number.isFinite(radiusPx) ||
    radiusPx < 0 ||
    radiusPx > 64 ||
    x < 0 ||
    y < 0 ||
    x > width ||
    y > height
  )
    return null;
  const basis = modelCameraBasis(camera);
  const { near, far } = modelCameraDepthRange(camera);
  const local = new Map(
    mesh.vertices.map((v) => {
      const p = toWorld([...v.position]).map(
        (value, i) => value - basis.eye[i],
      );
      const dot = (axis: Vector3) =>
        p.reduce((sum, value, i) => sum + value * axis[i], 0);
      return [
        v.id,
        [dot(basis.right), dot(basis.up), -dot(basis.back)] as Vector3,
      ] as const;
    }),
  );
  const project = (p: Vector3): Projected => ({
    x: width / 2 + (((p[0] / p[2]) * height) / 2) * MODEL_PROJECTION,
    y: height / 2 - (((p[1] / p[2]) * height) / 2) * MODEL_PROJECTION,
    depth: p[2],
  });
  let best: ControlCageHit | null = null;
  const accept = (id: string, distancePx: number, depth: number) => {
    if (
      !Number.isFinite(distancePx) ||
      !Number.isFinite(depth) ||
      distancePx > radiusPx
    )
      return;
    const hit = { kind, id, distancePx, depth };
    if (
      !best ||
      distancePx < best.distancePx - 1e-8 ||
      (Math.abs(distancePx - best.distancePx) <= 1e-8 &&
        (depth < best.depth - 1e-8 ||
          (Math.abs(depth - best.depth) <= 1e-8 && id < best.id)))
    )
      best = hit;
  };
  if (kind === 'vertex') {
    for (const [id, p] of local) {
      if (!p.every(Number.isFinite) || p[2] < near || p[2] > far) continue;
      const q = project(p);
      accept(id, Math.hypot(q.x - x, q.y - y), q.depth);
    }
  } else {
    for (const edge of mesh.edges) {
      const a = local.get(edge.vertices[0]),
        b = local.get(edge.vertices[1]);
      if (!a || !b || ![...a, ...b].every(Number.isFinite)) continue;
      let low = 0,
        high = 1;
      const dz = b[2] - a[2];
      if (dz === 0) {
        if (a[2] < near || a[2] > far) continue;
      } else {
        const t0 = (near - a[2]) / dz,
          t1 = (far - a[2]) / dz;
        low = Math.max(0, Math.min(t0, t1));
        high = Math.min(1, Math.max(t0, t1));
        if (low > high) continue;
      }
      const at = (t: number) =>
        project(a.map((v, i) => v + (b[i] - v) * t) as Vector3);
      const p = at(low),
        q = at(high),
        dx = q.x - p.x,
        dy = q.y - p.y;
      const length2 = dx * dx + dy * dy;
      const t = length2
        ? Math.max(0, Math.min(1, ((x - p.x) * dx + (y - p.y) * dy) / length2))
        : p.depth <= q.depth
          ? 0
          : 1;
      const depth = 1 / ((1 - t) / p.depth + t / q.depth);
      accept(edge.id, Math.hypot(p.x + t * dx - x, p.y + t * dy - y), depth);
    }
  }
  return best;
}
