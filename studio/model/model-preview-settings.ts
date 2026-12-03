import { ModelDocumentError } from '../contracts/model-error.ts';
import { modelObservationFocus, MODEL_OBSERVATION_FOCUS_SCHEMA, type ModelObservationFocus } from './model-observation-focus.ts';
import { modelObservationLighting, MODEL_OBSERVATION_LIGHTING_SCHEMA, type ModelObservationLighting } from './model-observation-lighting.ts';

/** Project-owned authoring configuration; not a game-scene light override. */
export const MODEL_PREVIEW_SETTINGS_PATH = 'settings/model-preview.json';
export function modelPreviewSettingsHash(
  value: unknown,
  overrides: { views?: unknown; lighting?: unknown; focus?: unknown } = {},
): string | undefined {
  if (value === undefined) return undefined;
  if (
    typeof value !== 'string' ||
    !/^[a-f0-9]{64}$/.test(value) ||
    [overrides.views, overrides.lighting, overrides.focus].some(
      (v) => v !== undefined,
    )
  )
    throw new ModelDocumentError(
      'MODEL_PREVIEW_SETTINGS_ARGUMENT',
      '/previewSettingsHash',
      'Expected exact preview settings SHA-256 without inline views, lighting or focus overrides.',
    );
  return value;
}
export const MODEL_PREVIEW_VIEWS = [
  'front',
  'side',
  'perspective',
  'back',
  'left-perspective',
] as const;
export type ModelPreviewSettings = {
  schemaVersion: '1.0.0';
  displayTransform: 'srgb';
  view: (typeof MODEL_PREVIEW_VIEWS)[number];
  focus: ModelObservationFocus;
  lighting: ModelObservationLighting;
};
export const MODEL_PREVIEW_SETTINGS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['schemaVersion', 'displayTransform', 'view', 'focus', 'lighting'],
  properties: {
    schemaVersion: { const: '1.0.0' },
    displayTransform: {
      const: 'srgb',
      description:
        'Fixed linear-light SDR to sRGB encoding; values above one clip. No exposure or HDR tone mapping.',
    },
    view: { enum: MODEL_PREVIEW_VIEWS },
    focus: MODEL_OBSERVATION_FOCUS_SCHEMA,
    lighting: MODEL_OBSERVATION_LIGHTING_SCHEMA,
  },
} as const;

export function modelPreviewSettings(value: unknown): ModelPreviewSettings {
  const fail = (): never => {
    throw new ModelDocumentError(
      'MODEL_PREVIEW_SETTINGS',
      '',
      'Expected version 1.0.0 preview settings with explicit view, focus, lighting and srgb display transform.',
    );
  };
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return fail();
  const row = value as Record<string, unknown>;
  if (
    Object.keys(row).length !== 5 ||
    Object.keys(row).some(
      (k) => !Object.hasOwn(MODEL_PREVIEW_SETTINGS_SCHEMA.properties, k),
    ) ||
    row.schemaVersion !== '1.0.0' ||
    row.displayTransform !== 'srgb' ||
    !MODEL_PREVIEW_VIEWS.includes(row.view as ModelPreviewSettings['view'])
  )
    return fail();
  const focus = modelObservationFocus(row.focus),
    lighting = modelObservationLighting(row.lighting);
  if (!focus || !lighting) return fail();
  return {
    schemaVersion: '1.0.0',
    displayTransform: 'srgb',
    view: row.view as ModelPreviewSettings['view'],
    focus,
    lighting,
  };
}

export function parseModelPreviewSettings(
  source: string,
): ModelPreviewSettings {
  if (source.length > 32768)
    throw new ModelDocumentError(
      'MODEL_PREVIEW_SETTINGS_BUDGET',
      '',
      'Preview settings exceed 32768 UTF-16 code units.',
    );
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new ModelDocumentError(
      'MODEL_PREVIEW_SETTINGS_JSON',
      '',
      'Preview settings must be valid JSON.',
    );
  }
  return modelPreviewSettings(value);
}

/** Browser-safe projection shared with native observation inputs. No Node/GPU handles. */
export function modelPreviewObservation(value: ModelPreviewSettings) {
  const settings = modelPreviewSettings(value);
  return {
    views: [settings.view],
    focus: settings.focus,
    lighting: settings.lighting,
  };
}

export function modelPreviewCamera(
  value: ModelPreviewSettings,
  width: number,
  height: number,
) {
  const settings = modelPreviewSettings(value);
  if (![width, height].every((v) => Number.isFinite(v) && v > 0))
    throw new ModelDocumentError(
      'MODEL_PREVIEW_VIEWPORT',
      '',
      'Expected positive finite viewport dimensions.',
    );
  const halfAngle = Math.min(
    Math.PI / 8,
    Math.atan((Math.tan(Math.PI / 8) * width) / height),
  );
  const distance = (settings.focus.radius * 1.2) / Math.sin(halfAngle);
  if (!Number.isFinite(distance))
    throw new ModelDocumentError(
      'MODEL_PREVIEW_VIEWPORT',
      '',
      'Viewport aspect ratio exceeds camera range.',
    );
  const angles = {
    front: [0, 0],
    side: [Math.PI / 2, 0],
    back: [Math.PI, 0],
    perspective: [Math.PI / 4, Math.PI / 6],
    'left-perspective': [-Math.PI / 4, Math.PI / 6],
  } as const;
  const [yaw, pitch] = angles[settings.view];
  return {
    target: [...settings.focus.center] as [number, number, number],
    distance,
    yaw,
    pitch,
  };
}
