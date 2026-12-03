import { ModelDocumentError } from '../contracts/model-error.ts';
import { directionalShadowSettings } from '../resource-validation/model-shadow-settings.ts';
import { DIRECTIONAL_SHADOW_SETTINGS_SCHEMA, type DirectionalShadowSettings } from '../contracts/render-settings.ts';
export type ModelObservationLighting = {
  direction: [number, number, number];
  color: [number, number, number];
  intensity: number;
  ambientIntensity?: number;
  shadow?: DirectionalShadowSettings;
};
export const DEFAULT_MODEL_LIGHTING: Readonly<ModelObservationLighting> =
  Object.freeze({
    direction: [-0.4, -1, -0.6] as [number, number, number],
    color: [1, 1, 1] as [number, number, number],
    intensity: 1,
  });
export const MODEL_AMBIENT_INTENSITY = 0.22;
export const MODEL_OBSERVATION_LIGHTING_SCHEMA = {
  type: 'object',
  required: ['direction', 'color', 'intensity'],
  additionalProperties: false,
  properties: {
    direction: {
      type: 'array',
      minItems: 3,
      maxItems: 3,
      items: { type: 'number', minimum: -1, maximum: 1 },
    },
    color: {
      type: 'array',
      minItems: 3,
      maxItems: 3,
      items: { type: 'number', minimum: 0, maximum: 1 },
    },
    intensity: { type: 'number', minimum: 0, maximum: 8 },
    ambientIntensity: {
      type: 'number',
      minimum: 0,
      maximum: 1,
      description:
        'Constant ambient fill; omit for 0.22. Zero isolates direct light/emission. Not environment reflection.',
    },
    shadow: DIRECTIONAL_SHADOW_SETTINGS_SCHEMA,
  },
} as const;
export function modelObservationLighting(
  value: unknown,
): ModelObservationLighting | undefined {
  if (value === undefined) return undefined;
  const fail = (): never => {
    throw new ModelDocumentError(
      'MODEL_OBSERVATION_LIGHTING',
      '/lighting',
      'Expected nonzero direction in [-1,1], RGB in [0,1], intensity in [0,8], optional ambientIntensity in [0,1].',
    );
  };
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return fail();
  const row = value as Record<string, unknown>;
  const vector = (v: unknown, min: number): v is [number, number, number] =>
    Array.isArray(v) &&
    v.length === 3 &&
    v.every(
      (n) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= 1,
    );
  if (
    Object.keys(row).some(
      (key) =>
        ![
          'direction',
          'color',
          'intensity',
          'ambientIntensity',
          'shadow',
        ].includes(key),
    ) ||
    !vector(row.direction, -1) ||
    !vector(row.color, 0) ||
    Math.hypot(...row.direction) < 1e-8 ||
    typeof row.intensity !== 'number' ||
    !Number.isFinite(row.intensity) ||
    row.intensity < 0 ||
    row.intensity > 8
  )
    return fail();
  if (
    row.ambientIntensity !== undefined &&
    (typeof row.ambientIntensity !== 'number' ||
      !Number.isFinite(row.ambientIntensity) ||
      row.ambientIntensity < 0 ||
      row.ambientIntensity > 1)
  )
    return fail();
  const shadow = directionalShadowSettings(row.shadow);
  return {
    direction: [...row.direction],
    color: [...row.color],
    intensity: row.intensity,
    ...(row.ambientIntensity !== undefined
      ? { ambientIntensity: row.ambientIntensity as number }
      : {}),
    ...(shadow ? { shadow } : {}),
  };
}
