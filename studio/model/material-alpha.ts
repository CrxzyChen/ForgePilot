import type { MaterialAlpha } from '../contracts/material-source.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

export function validateMaterialAlpha(
  value: MaterialAlpha & { outline?: { width: number } },
  path: string,
) {
  if (
    (value.alphaMode !== undefined &&
      !['OPAQUE', 'MASK', 'BLEND'].includes(value.alphaMode)) ||
    (value.alphaCutoff !== undefined &&
      (value.alphaMode !== 'MASK' ||
        typeof value.alphaCutoff !== 'number' ||
        !Number.isFinite(value.alphaCutoff) ||
        value.alphaCutoff < 0 ||
        value.alphaCutoff > 1))
  )
    throw new ModelDocumentError(
      'MATERIAL_ALPHA_INVALID',
      path,
      'Expected OPAQUE, MASK or BLEND; cutoff is a 0–1 number used only with MASK.',
    );
  if (value.alphaMode === 'BLEND' && (value.outline?.width ?? 0) > 0)
    throw new ModelDocumentError(
      'MATERIAL_BLEND_OUTLINE_UNSUPPORTED',
      path,
      'BLEND with outline is not supported. Preserve the source; do not silently remove the outline.',
    );
}
