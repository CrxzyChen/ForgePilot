import type { DirectionalShadowSettings } from '../contracts/render-settings.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { directionalShadowFrame } from '../engine-math/model-shadow-frame.ts';

/** Undefined means disabled; malformed enabled settings never silently disable. */
export function directionalShadowSettings(
  value: unknown,
): DirectionalShadowSettings | undefined {
  if (value === undefined) return undefined;
  const fail = (): never => {
    throw new ModelDocumentError(
      'DIRECTIONAL_SHADOW_SETTINGS',
      '/shadow',
      'Expected version 1, finite bounded center/radius, resolution 256/512/1024/2048 and bias 0–0.05 meters.',
    );
  };
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return fail();
  const row = value as Record<string, unknown>;
  if (
    Object.keys(row).length !== 5 ||
    row.version !== 1 ||
    !Array.isArray(row.center) ||
    row.center.length !== 3 ||
    !row.center.every(
      (n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e6,
    ) ||
    typeof row.radius !== 'number' ||
    !Number.isFinite(row.radius) ||
    row.radius < 0.001 ||
    row.radius > 1e5 ||
    typeof row.resolution !== 'number' ||
    ![256, 512, 1024, 2048].includes(row.resolution) ||
    typeof row.bias !== 'number' ||
    !Number.isFinite(row.bias) ||
    row.bias < 0 ||
    row.bias > 0.05
  )
    return fail();
  return {
    version: 1,
    center: [...row.center] as [number, number, number],
    radius: row.radius,
    resolution: row.resolution as DirectionalShadowSettings['resolution'],
    bias: row.bias,
  };
}

export function deriveDirectionalShadow(
  value: unknown,
  direction: readonly [number, number, number],
) {
  const settings = directionalShadowSettings(value);
  if (!settings) return undefined;
  const frame = directionalShadowFrame({ ...settings, direction });
  return {
    ...frame,
    resolution: settings.resolution,
    normalizedBias: settings.bias / frame.depthSpan,
  };
}
