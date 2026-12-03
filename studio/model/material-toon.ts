import type { MaterialToon } from '../contracts/material-source.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

/** Bounded diffuse bands. Colors are linear multipliers, not display RGB. */

/** Shared by model and scene WebGL adapters; native WGSL has the same bounded equation. */
export const TOON_GLSL = `float toonBandValue(float diffuse, vec3 settings) {
  float band = 0.0;
  for (int i=1; i<8; i++) {
    if (float(i)>=settings.z) break;
    float threshold=settings.x+float(i)/settings.z-0.5;
    float value=step(threshold,diffuse);
    if(settings.y>0.0) value=smoothstep(threshold-settings.y*0.5,threshold+settings.y*0.5,diffuse);
    band+=value;
  }
  return band/(settings.z-1.0);
}`;
export function validateMaterialToon(
  value: unknown,
  path = '/material/toon',
): asserts value is MaterialToon {
  const row = value as MaterialToon;
  const unit = (n: unknown) =>
    typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1;
  if (
    !row ||
    typeof row !== 'object' ||
    Array.isArray(row) ||
    Object.keys(row).some(
      (k) =>
        ![
          'threshold',
          'softness',
          'shadowColor',
          'bands',
          'lightDirection',
        ].includes(k),
    ) ||
    !unit(row.threshold) ||
    !unit(row.softness) ||
    !Array.isArray(row.shadowColor) ||
    row.shadowColor.length !== 3 ||
    !row.shadowColor.every(unit) ||
    (row.bands !== undefined &&
      (!Number.isInteger(row.bands) || row.bands < 2 || row.bands > 8)) ||
    (row.lightDirection !== undefined &&
      (!Array.isArray(row.lightDirection) ||
        row.lightDirection.length !== 3 ||
        row.lightDirection.some(
          (n) =>
            typeof n !== 'number' || !Number.isFinite(n) || n < -1 || n > 1,
        ) ||
        Math.hypot(...row.lightDirection) < 1e-8))
  )
    throw new ModelDocumentError(
      'MATERIAL_TOON_INVALID',
      path,
      'Expected threshold, softness and linear shadowColor RGB in [0,1]; optional integer bands in [2,8] and nonzero asset-local lightDirection XYZ in [-1,1].',
    );
}

/** Reference for matching CPU diagnostics and both rendering adapters. */
export function toonBand(diffuse: number, toon: MaterialToon): number {
  const bands = toon.bands ?? 2;
  let sum = 0;
  for (let i = 1; i < bands; i++) {
    const threshold = toon.threshold + i / bands - 0.5;
    if (toon.softness === 0) {
      sum += diffuse >= threshold ? 1 : 0;
      continue;
    }
    const t = Math.max(
      0,
      Math.min(1, (diffuse - (threshold - toon.softness / 2)) / toon.softness),
    );
    sum += t * t * (3 - 2 * t);
  }
  return sum / (bands - 1);
}
