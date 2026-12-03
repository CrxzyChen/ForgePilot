import type { ModelGeometryResult } from '../../contracts/model-geometry.ts';

import {
  modelCameraBasis,
  modelCameraDepthRange,
  modelCameraRay,
  MODEL_PROJECTION,
  type ModelCamera,
} from './model-picking.ts';

/** Crossing selection through geometry, including occluded parts. Stable authored IDs only. */
export function boxSelectModelParts(
  geometry: ModelGeometryResult,
  camera: ModelCamera,
  width: number,
  height: number,
  rectangle: readonly [number, number, number, number],
): string[] {
  if (
    !rectangle.every(Number.isFinite) ||
    !modelCameraRay(camera, 0, 0, width, height)
  )
    return [];
  const [x0, y0, x1, y1] = rectangle;
  const left = Math.max(0, Math.min(x0, x1)),
    right = Math.min(width, Math.max(x0, x1));
  const top = Math.max(0, Math.min(y0, y1)),
    bottom = Math.min(height, Math.max(y0, y1));
  if (left >= right || top >= bottom) return [];
  const minX = (((2 * left) / width - 1) * width) / height / MODEL_PROJECTION;
  const maxX = (((2 * right) / width - 1) * width) / height / MODEL_PROJECTION;
  const minY = (1 - (2 * bottom) / height) / MODEL_PROJECTION;
  const maxY = (1 - (2 * top) / height) / MODEL_PROJECTION;
  const basis = modelCameraBasis(camera);
  const { near, far } = modelCameraDepthRange(camera);
  type Point = [number, number, number];
  const planes = [
    (p: Point) => p[2] - near,
    (p: Point) => far - p[2],
    (p: Point) => p[0] - minX * p[2],
    (p: Point) => maxX * p[2] - p[0],
    (p: Point) => p[1] - minY * p[2],
    (p: Point) => maxY * p[2] - p[1],
  ];
  const toCamera = (position: readonly number[]): Point => {
    const delta = position.map((value, axis) => value - basis.eye[axis]);
    const dot = (axis: number[]) =>
      delta.reduce((sum, v, i) => sum + v * axis[i], 0);
    return [dot(basis.right), dot(basis.up), -dot(basis.back)];
  };
  const selected = new Set<string>();
  for (const mesh of geometry.meshes) {
    if (selected.has(mesh.sourcePartId)) continue;
    // A separating frustum plane may reject the entire AABB. Straddling and
    // boundary boxes always continue to the exact triangle clipping below.
    const corners = Array.from({ length: 8 }, (_, corner) =>
      toCamera(
        [0, 1, 2].map((axis) =>
          corner & (1 << axis) ? mesh.bounds.max[axis] : mesh.bounds.min[axis],
        ),
      ),
    );
    const tolerance = 1e-12 * Math.max(1, ...corners.flat().map(Math.abs));
    if (
      planes.some((plane) =>
        corners.every((corner) => plane(corner) < -tolerance),
      )
    )
      continue;
    const point = (index: number): Point =>
      toCamera(mesh.positions.slice(index * 3, index * 3 + 3));
    for (let i = 0; i < mesh.indices.length; i += 3) {
      let polygon = mesh.indices.slice(i, i + 3).map(point);
      for (const plane of planes) {
        const clipped: Point[] = [];
        for (let j = 0; j < polygon.length; j++) {
          const a = polygon[j],
            b = polygon[(j + 1) % polygon.length];
          const da = plane(a),
            db = plane(b);
          if (da >= 0) clipped.push(a);
          if (da >= 0 !== db >= 0) {
            const t = da / (da - db);
            clipped.push(a.map((v, k) => v + (b[k] - v) * t) as Point);
          }
        }
        polygon = clipped;
        if (!polygon.length) break;
      }
      if (polygon.length) {
        selected.add(mesh.sourcePartId);
        break;
      }
    }
  }
  return [...selected];
}

export function toggleModelSelection(
  current: readonly string[],
  id: string,
): string[] {
  return current.includes(id)
    ? current.filter((value) => value !== id)
    : [...current, id];
}
