import { ModelDocumentError } from '../contracts/model-error.ts';
export type ModelObservationFocus = {
  center: [number, number, number];
  radius: number;
};
export const MODEL_OBSERVATION_FOCUS_SCHEMA = {
  type: 'object',
  required: ['center', 'radius'],
  additionalProperties: false,
  properties: {
    center: {
      type: 'array',
      minItems: 3,
      maxItems: 3,
      items: { type: 'number', minimum: -1000000, maximum: 1000000 },
    },
    radius: { type: 'number', minimum: 0.001, maximum: 1000000 },
  },
} as const;
export function modelObservationFocus(
  value: unknown,
): ModelObservationFocus | undefined {
  if (value === undefined) return undefined;
  const row = value as ModelObservationFocus;
  if (
    !row ||
    typeof row !== 'object' ||
    Array.isArray(row) ||
    Object.keys(row).length !== 2 ||
    !Array.isArray(row.center) ||
    row.center.length !== 3 ||
    row.center.some(
      (n) => typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1e6,
    ) ||
    typeof row.radius !== 'number' ||
    !Number.isFinite(row.radius) ||
    row.radius < 0.001 ||
    row.radius > 1e6
  )
    throw new ModelDocumentError(
      'MODEL_OBSERVATION_FOCUS',
      '/focus',
      'Expected model-space center XYZ and radius in meters (0.001–1000000).',
    );
  return { center: [...row.center], radius: row.radius };
}
