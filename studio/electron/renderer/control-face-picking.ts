import type { Vector3 } from '../../contracts/model-geometry.ts';
import type { ControlTriangle } from '../../model/control-mesh-build.ts';

import {
  modelCameraRay,
  modelCameraBasis,
  modelCameraDepthRange,
  MODEL_PROJECTION,
  type ModelCamera,
} from './model-picking.ts';

/** Resolve a semantic vertex mask against the same two-sided rest surface as picking. */
export function visibleControlVertices(
  triangles: readonly ControlTriangle[],
  vertices: ReadonlyMap<string, Vector3>,
  camera: ModelCamera,
  width: number,
  height: number,
): string[] {
  if (triangles.length * vertices.size > 5000000)
    throw Error('可见面筛选超出交互预算，请缩小笔刷范围。');
  if (!modelCameraRay(camera, 0, 0, width, height)) return [];
  const { eye, back, right, up } = modelCameraBasis(camera);
  const result: string[] = [];
  for (const [id, point] of vertices) {
    if (!point.every(Number.isFinite)) continue;
    const relative = point.map((v, i) => v - eye[i]);
    const dot = (axis: Vector3) =>
      relative.reduce((sum, v, i) => sum + v * axis[i], 0);
    const depth = -dot(back);
    if (depth <= 0) continue;
    const x =
      width / 2 + (dot(right) * MODEL_PROJECTION * height) / (2 * depth);
    const y = height / 2 - (dot(up) * MODEL_PROJECTION * height) / (2 * depth);
    const hit = pickControlSurface(triangles, camera, x, y, width, height);
    if (
      hit &&
      Math.abs(hit.depth - depth) <= Math.max(camera.distance, depth) * 1e-7
    )
      result.push(id);
  }
  return result.sort();
}

export type ControlSurfaceHit = {
  faceId: string;
  vertexIds: [string, string, string];
  barycentric: [number, number, number];
  localPoint: Vector3;
  worldPoint: Vector3;
  depth: number;
};
/** Existing face selection delegates to the same surface ray used by weight painting. */
export function pickControlFace(
  triangles: readonly ControlTriangle[],
  camera: ModelCamera,
  x: number,
  y: number,
  width: number,
  height: number,
  toWorld: (p: Vector3) => Vector3 = (p) => p,
): string | null {
  return (
    pickControlSurface(triangles, camera, x, y, width, height, toWorld)
      ?.faceId ?? null
  );
}

/** Nearest two-sided surface in the camera frustum. Returns semantic IDs and local geometry, never triangle indices. */
export function pickControlSurface(
  triangles: readonly ControlTriangle[],
  camera: ModelCamera,
  x: number,
  y: number,
  width: number,
  height: number,
  toWorld: (p: Vector3) => Vector3 = (p) => p,
): ControlSurfaceHit | null {
  if (x < 0 || y < 0 || x > width || y > height) return null;
  const ray = modelCameraRay(camera, x, y, width, height);
  if (!ray) return null;
  const { near, far } = modelCameraDepthRange(camera);
  const sub = (a: Vector3, b: Vector3): Vector3 => [
    a[0] - b[0],
    a[1] - b[1],
    a[2] - b[2],
  ];
  const cross = (a: Vector3, b: Vector3): Vector3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const dot = (a: Vector3, b: Vector3) =>
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  let closest = Infinity,
    selected: string | null = null;
  let hit: ControlSurfaceHit | null = null;
  for (const triangle of triangles) {
    const [a, b, c] = triangle.positions.map((p) => toWorld([...p]));
    const e1 = sub(b, a),
      e2 = sub(c, a),
      p = cross(ray.direction, e2),
      det = dot(e1, p);
    if (
      !Number.isFinite(det) ||
      Math.abs(det) <= Number.EPSILON * Math.hypot(...e1) * Math.hypot(...p) * 8
    )
      continue;
    const t = sub(ray.eye, a),
      u = dot(t, p) / det;
    if (u < 0 || u > 1) continue;
    const q = cross(t, e1),
      v = dot(ray.direction, q) / det;
    if (v < 0 || u + v > 1) continue;
    const depth = dot(e2, q) / det;
    if (!Number.isFinite(depth) || depth < near || depth > far) continue;
    if (
      depth < closest - 1e-8 ||
      (Math.abs(depth - closest) <= 1e-8 &&
        (selected === null || triangle.faceId < selected))
    ) {
      closest = depth;
      selected = triangle.faceId;
      const barycentric: [number, number, number] = [1 - u - v, u, v];
      const interpolate = (points: Vector3[]) =>
        [0, 1, 2].map((axis) =>
          points.reduce((sum, p, i) => sum + p[axis] * barycentric[i], 0),
        ) as Vector3;
      hit = {
        faceId: triangle.faceId,
        vertexIds: [...triangle.vertexIds],
        barycentric,
        localPoint: interpolate(triangle.positions),
        worldPoint: interpolate([a, b, c]),
        depth,
      };
    }
  }
  return hit;
}
