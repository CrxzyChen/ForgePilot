import type { MaterialEmissive } from '../contracts/material-source.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

/** Linear RGB, glTF core emissiveFactor. No implicit bloom or scene lighting. */
export function validateMaterialEmissive(
  value: unknown,
): asserts value is MaterialEmissive {
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    value.some(
      (n) => typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1,
    )
  )
    throw new ModelDocumentError(
      'MATERIAL_EMISSIVE_INVALID',
      '/material/emissiveFactor',
      'Expected linear RGB emissive factor in [0,1].',
    );
}
