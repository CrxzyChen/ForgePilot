import type { Vector3 } from '../../contracts/model-geometry.ts';

import { modelCameraRay, type ModelCamera } from './model-picking.ts';

/** Closest point on an authored axis to the perspective pointer ray. The axis
 * is not normalized: its magnitude carries parent-scale/local-unit semantics. */
export function createModelAxisDrag(
  camera: ModelCamera,
  width: number,
  height: number,
  origin: Vector3,
  axis: Vector3,
  start: [number, number],
): ((x: number, y: number) => number | null) | null {
  if (![...origin, ...axis].every(Number.isFinite)) return null;
  const savedCamera = structuredClone(camera);
  const savedOrigin = [...origin];
  const savedAxis = [...axis];
  const dot = (a: number[], b: number[]) =>
    a.reduce((sum, value, i) => sum + value * b[i], 0);
  const aa = dot(savedAxis, savedAxis);
  if (!(aa > 0) || !Number.isFinite(aa)) return null;
  const parameter = (x: number, y: number): number | null => {
    const ray = modelCameraRay(savedCamera, x, y, width, height);
    if (!ray) return null;
    const w = ray.eye.map((value, i) => value - savedOrigin[i]);
    const ad = dot(savedAxis, ray.direction),
      dd = dot(ray.direction, ray.direction);
    const aw = dot(savedAxis, w),
      dw = dot(ray.direction, w);
    const determinant = aa * dd - ad * ad;
    // Near-parallel rays are ill-conditioned; never turn them into a huge jump.
    if (determinant <= aa * dd * 1e-10) return null;
    const t = (aw * dd - ad * dw) / determinant;
    const rayDepth = (ad * aw - aa * dw) / determinant;
    return Number.isFinite(t) && rayDepth > 0 ? t : null;
  };
  const initial = parameter(...start);
  if (initial === null) return null;
  return (x, y) => {
    const current = parameter(x, y);
    return current === null ? null : current - initial;
  };
}
