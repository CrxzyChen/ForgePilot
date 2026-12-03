import type {
  ModelGeometryResult,
  Vector3,
} from '../../contracts/model-geometry.ts';
import { transformModelPoint } from '../../model/model-geometry.ts';
import type { ControlMesh } from '../../model/control-mesh.ts';
import type { ModelGizmoView } from './ModelGizmo.tsx';
import {
  modelCameraBasis,
  modelCameraDepthRange,
  MODEL_PROJECTION,
} from './model-picking.ts';

export type ScreenPoint = [number, number];
type HitTriangle = {
  faceId: string | null;
  corners: Vector3[];
  positions: Vector3[];
};
export function remeshProjection(
  mesh: ControlMesh,
  matrix: number[],
  view: ModelGizmoView,
  scene: ModelGeometryResult | null,
  partId: string,
) {
  const basis = modelCameraBasis(view.camera),
    { near, far } = modelCameraDepthRange(view.camera);
  const projectWorld = (world: Vector3): Vector3 | null => {
    const dot = (v: Vector3) =>
      (world[0] - basis.eye[0]) * v[0] +
      (world[1] - basis.eye[1]) * v[1] +
      (world[2] - basis.eye[2]) * v[2];
    const depth = -dot(basis.back);
    if (depth < near || depth > far) return null;
    const scale = (view.height * MODEL_PROJECTION) / (2 * depth);
    return [
      view.width / 2 + dot(basis.right) * scale,
      view.height / 2 - dot(basis.up) * scale,
      depth,
    ];
  };
  const project = (p: Vector3) => projectWorld(transformModelPoint(matrix, p));
  const vertices = new Map(
    mesh.vertices.map((v) => [
      v.id,
      { local: v.position, screen: project(v.position) },
    ]),
  );
  const bins = new Map<number, HitTriangle[]>(),
    centers: { id: string; x: number; y: number }[] = [];
  const tile = 16,
    columns = Math.ceil(view.width / tile),
    rows = Math.ceil(view.height / tile);
  function index(tri: HitTriangle) {
    const [a, b, c] = tri.corners;
    const left = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) / tile)),
      right = Math.min(
        columns - 1,
        Math.floor(Math.max(a[0], b[0], c[0]) / tile),
      );
    const top = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]) / tile)),
      bottom = Math.min(
        rows - 1,
        Math.floor(Math.max(a[1], b[1], c[1]) / tile),
      );
    for (let y = top; y <= bottom; y++)
      for (let x = left; x <= right; x++) {
        const slot = y * columns + x,
          bin = bins.get(slot);
        if (bin) bin.push(tri);
        else bins.set(slot, [tri]);
      }
    if (tri.faceId && left <= right && top <= bottom)
      centers.push({
        id: tri.faceId,
        x: (a[0] + b[0] + c[0]) / 3,
        y: (a[1] + b[1] + c[1]) / 3,
      });
  }
  for (const face of mesh.faces) {
    if (face.vertices.length !== 3) continue;
    const vs = face.vertices.map((id) => vertices.get(id)!);
    if (vs.every((v) => v.screen))
      index({
        faceId: face.id,
        positions: vs.map((v) => v.local),
        corners: vs.map((v) => v.screen!),
      });
  }
  // The ordinary rendered mesh supplies occlusion from other parts and mixed polygon cages.
  for (const other of scene?.meshes ?? []) {
    if (
      other.partId === partId &&
      mesh.faces.every((f) => f.vertices.length === 3)
    )
      continue;
    const positions: Vector3[] = [],
      screens: (Vector3 | null)[] = [];
    for (let i = 0; i < other.positions.length; i += 3) {
      const p = other.positions.slice(i, i + 3) as Vector3;
      positions.push(p);
      screens.push(projectWorld(p));
    }
    for (let i = 0; i < other.indices.length; i += 3) {
      const ids = other.indices.slice(i, i + 3);
      if (ids.every((id) => screens[id]))
        index({
          faceId: null,
          corners: ids.map((id) => screens[id]!),
          positions: ids.map((id) => positions[id]),
        });
    }
  }
  function pick(x: number, y: number) {
    let depth = Infinity,
      hit: { id: string; point: Vector3 } | null = null;
    for (const tri of bins.get(
      Math.floor(y / tile) * columns + Math.floor(x / tile),
    ) ?? []) {
      const [a, b, c] = tri.corners;
      const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(det) < 1e-12) continue;
      const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / det;
      const v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / det,
        w = 1 - u - v;
      if (Math.min(u, v, w) < -1e-8) continue;
      const weights = [u / a[2], v / b[2], w / c[2]],
        z = 1 / (weights[0] + weights[1] + weights[2]);
      if (z >= depth - 1e-9 * view.camera.distance) continue;
      depth = z;
      hit = tri.faceId
        ? {
            id: tri.faceId,
            point: [0, 1, 2].map(
              (i) =>
                z * weights.reduce((s, k, j) => s + k * tri.positions[j][i], 0),
            ) as Vector3,
          }
        : null;
    }
    return hit;
  }
  function select(a: ScreenPoint, b: ScreenPoint) {
    const x0 = Math.min(a[0], b[0]),
      x1 = Math.max(a[0], b[0]),
      y0 = Math.min(a[1], b[1]),
      y1 = Math.max(a[1], b[1]);
    return centers
      .filter(
        (f) =>
          f.x >= x0 &&
          f.x <= x1 &&
          f.y >= y0 &&
          f.y <= y1 &&
          pick(f.x, f.y)?.id === f.id,
      )
      .map((f) => f.id);
  }
  return { project, vertices, pick, select };
}
