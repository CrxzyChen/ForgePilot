import type { MaterialTextureSampler } from '../contracts/material-source.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

export const DEFAULT_RECIPE_SAMPLER: MaterialTextureSampler = Object.freeze({ wrapS: 10497, wrapT: 10497, minFilter: 9987, magFilter: 9729 });

export function validateMaterialSampler(value: unknown, path: string): asserts value is MaterialTextureSampler {
  const v = value as Partial<MaterialTextureSampler> | null;
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== 4 ||
      !['wrapS', 'wrapT', 'minFilter', 'magFilter'].every(k => Object.hasOwn(v, k)) ||
      ![33071, 33648, 10497].includes(v.wrapS!) || ![33071, 33648, 10497].includes(v.wrapT!) ||
      (v.minFilter !== null && ![9728, 9729, 9984, 9985, 9986, 9987].includes(v.minFilter!)) ||
      (v.magFilter !== null && ![9728, 9729].includes(v.magFilter!)))
    throw new ModelDocumentError('MODEL_TEXTURE_SAMPLER_INVALID', path, 'Expected exact supported wrap and filter fields.');
}

export function gltfMaterialSampler(value: MaterialTextureSampler): Record<string, number> {
  return { wrapS: value.wrapS, wrapT: value.wrapT,
    ...(value.minFilter === null ? {} : { minFilter: value.minFilter }),
    ...(value.magFilter === null ? {} : { magFilter: value.magFilter }) };
}
