import type { Vector3 } from '../../contracts/model-geometry.ts';

import { transformModelPoint } from '../../model/model-geometry.ts';
import { inverseModelMatrix } from '../../model/model-transform-preview.ts';
import {
  modelCameraBasis,
  modelCameraRay,
  type ModelCamera,
} from './model-picking.ts';

/** Immutable gesture snapshot, yielding absolute local coordinates, never accumulated deltas.
 * Caller previews and commits through mesh.vertices.set; this function never writes source.
 */
export function createControlVertexDrag(
  camera: ModelCamera,
  width: number,
  height: number,
  worldMatrix: number[],
  position: Vector3,
  start: [number, number],
): ((x: number, y: number) => Vector3 | null) | null {
  if (
    worldMatrix.length !== 16 ||
    ![...worldMatrix, ...position].every(Number.isFinite) ||
    worldMatrix[3] !== 0 ||
    worldMatrix[7] !== 0 ||
    worldMatrix[11] !== 0 ||
    worldMatrix[15] !== 1
  )
    return null;
  const saved = structuredClone(camera),
    matrix = [...worldMatrix];
  let inverse: number[];
  try {
    inverse = inverseModelMatrix(matrix);
  } catch {
    return null;
  }
  const origin = transformModelPoint(matrix, [...position]);
  if (!modelCameraRay(saved, ...start, width, height)) return null;
  const normal = modelCameraBasis(saved).back;
  const dot = (a: number[], b: number[]) =>
    a.reduce((sum, v, i) => sum + v * b[i], 0);
  function intersection(x: number, y: number): Vector3 | null {
    const ray = modelCameraRay(saved, x, y, width, height);
    if (!ray) return null;
    const denominator = dot(ray.direction, normal);
    if (Math.abs(denominator) < 1e-10) return null;
    const depth =
      dot(
        origin.map((v, i) => v - ray.eye[i]),
        normal,
      ) / denominator;
    if (!Number.isFinite(depth) || depth <= 0) return null;
    return ray.eye.map((v, i) => v + depth * ray.direction[i]) as Vector3;
  }
  const initial = intersection(...start);
  if (!initial) return null;
  return (x, y) => {
    const current = intersection(x, y);
    if (!current) return null;
    const local = transformModelPoint(
      inverse,
      origin.map((v, i) => v + current[i] - initial[i]) as Vector3,
    );
    return local.every((v) => Number.isFinite(v) && Math.abs(v) <= 1_000_000)
      ? local
      : null;
  };
}
