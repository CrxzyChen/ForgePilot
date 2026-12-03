import type { MaterialOutline } from '../contracts/material-source.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

export function validateMaterialOutline(
  value: unknown,
): asserts value is MaterialOutline {
  const v = value as MaterialOutline;
  if (
    !v ||
    typeof v !== 'object' ||
    Array.isArray(v) ||
    Object.keys(v).length !== 2 ||
    typeof v.width !== 'number' ||
    !Number.isFinite(v.width) ||
    v.width < 0 ||
    v.width > 1 ||
    !Array.isArray(v.color) ||
    v.color.length !== 3 ||
    v.color.some(
      (n) => typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1,
    )
  )
    throw new ModelDocumentError(
      'MATERIAL_OUTLINE_INVALID',
      '/material/outline',
      'Expected outline width in model units [0,1] and linear RGB color [0,1].',
    );
}
