import type { Vector3 } from '../contracts/model-geometry.ts';

import { ModelDocumentError } from '../contracts/model-error.ts';
import { validateLoft, type LoftGeometry } from './model-loft.ts';

/** Local-space T(pivot) R S T(-pivot), then translation. Never changes identities. */
export function transformLoftSections(
  geometry: LoftGeometry,
  sectionIds: unknown,
  pivot: unknown,
  translation: unknown,
  rotation: unknown,
  scale: unknown,
): LoftGeometry {
  const fail = (field: string): never => {
    throw new ModelDocumentError(
      'MODEL_LOFT_TRANSFORM_INVALID',
      `/${field}`,
      'Expected bounded transform values and unique existing section IDs.',
    );
  };
  const vector = (value: unknown, field: string): Vector3 => {
    if (
      !Array.isArray(value) ||
      value.length !== 3 ||
      value.some(
        (n) =>
          typeof n !== 'number' ||
          !Number.isFinite(n) ||
          Math.abs(n) > 1_000_000,
      )
    )
      fail(field);
    return value as Vector3;
  };
  const p = vector(pivot, 'pivot'),
    t = vector(translation, 'translation'),
    s = vector(scale, 'scale');
  if (s.some((n) => n <= 0)) fail('scale');
  if (
    !Array.isArray(rotation) ||
    rotation.length !== 4 ||
    rotation.some((n) => typeof n !== 'number' || !Number.isFinite(n)) ||
    Math.abs(Math.hypot(...rotation) - 1) > 1e-6
  )
    fail('rotation');
  const [x, y, z, w] = rotation as number[];
  if (
    !Array.isArray(sectionIds) ||
    sectionIds.length < 1 ||
    sectionIds.length > 128 ||
    new Set(sectionIds).size !== sectionIds.length ||
    sectionIds.some(
      (id) =>
        typeof id !== 'string' ||
        !geometry.sections.some((section) => section.id === id),
    )
  )
    fail('sectionIds');
  const selected = new Set(sectionIds as string[]),
    result = structuredClone(geometry);
  for (const section of result.sections)
    if (selected.has(section.id))
      for (const point of section.points) {
        const [a, b, c] = point.position.map((v, i) => (v - p[i]) * s[i]);
        point.position = [
          (1 - 2 * (y * y + z * z)) * a +
            2 * (x * y - z * w) * b +
            2 * (x * z + y * w) * c +
            p[0] +
            t[0],
          2 * (x * y + z * w) * a +
            (1 - 2 * (x * x + z * z)) * b +
            2 * (y * z - x * w) * c +
            p[1] +
            t[1],
          2 * (x * z - y * w) * a +
            2 * (y * z + x * w) * b +
            (1 - 2 * (x * x + y * y)) * c +
            p[2] +
            t[2],
        ];
      }
  return validateLoft(result);
}
