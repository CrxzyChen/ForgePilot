import type { Vector3 } from '../contracts/model-geometry.ts';
import { type ModelPart } from './model-types.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

type Quaternion = ModelPart['transform']['rotation'];
const radians = Math.PI / 180;
function invalid(message: string): never {
  throw new ModelDocumentError(
    'MODEL_ROTATION_INVALID',
    '/transform/rotation',
    message,
  );
}

/** Inspector convention: intrinsic XYZ, degrees. Source remains XYZW quaternion. */
export function modelEulerDegreesToQuaternion(degrees: Vector3): Quaternion {
  if (degrees.length !== 3 || !degrees.every(Number.isFinite))
    invalid('Rotation angles must be three finite degree values.');
  const [x, y, z] = degrees.map((value) => ((value % 360) * radians) / 2);
  const [sx, sy, sz] = [Math.sin(x), Math.sin(y), Math.sin(z)];
  const [cx, cy, cz] = [Math.cos(x), Math.cos(y), Math.cos(z)];
  const q: Quaternion = [
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  ];
  const length = Math.hypot(...q);
  return q.map((value) => value / length) as Quaternion;
}

/** Display-only conversion; reading a model never rewrites its authored quaternion.
 * At gimbal lock use Z=0, preserving the represented orientation, not all Euler labels. */
export function modelQuaternionToEulerDegrees(rotation: Quaternion): Vector3 {
  if (
    rotation.length !== 4 ||
    !rotation.every(Number.isFinite) ||
    Math.abs(Math.hypot(...rotation) - 1) > 1e-6
  )
    invalid('Rotation must be a normalized finite XYZW quaternion.');
  const length = Math.hypot(...rotation);
  const [x, y, z, w] = rotation.map((value) => value / length);
  const m13 = 2 * (x * z + y * w);
  const ry = Math.asin(Math.max(-1, Math.min(1, m13)));
  let rx: number, rz: number;
  if (Math.abs(m13) < 1 - 1e-12) {
    rx = Math.atan2(2 * (x * w - y * z), 1 - 2 * (x * x + y * y));
    rz = Math.atan2(2 * (z * w - x * y), 1 - 2 * (y * y + z * z));
  } else {
    rx = Math.atan2(2 * (y * z + x * w), 1 - 2 * (x * x + z * z));
    rz = 0;
  }
  return [rx / radians, ry / radians, rz / radians];
}
