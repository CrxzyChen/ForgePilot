import type { ModelTextureReference } from '../../contracts/material-source.ts';
import type { ModelTextureSampler } from './model-texture-upload.ts';

/** An image can have multiple sampling and color roles in the same model. */
export function modelPreviewTextureBinding(
  reference: ModelTextureReference | undefined,
  importedSamplers?: ReadonlyMap<string, ModelTextureSampler>,
  data = false,
) {
  const id = reference?.resourceId ?? '';
  const sampler = reference?.sampler ?? importedSamplers?.get(id);
  const key = !id ? '' : sampler
    ? JSON.stringify([data ? 'linear' : 'srgb', id, sampler.wrapS, sampler.wrapT, sampler.minFilter, sampler.magFilter])
    : data ? JSON.stringify(['linear', id]) : id;
  return { key, sampler };
}
