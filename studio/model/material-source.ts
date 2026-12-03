import type { MaterialSource } from '../contracts/material-source.ts';

import { validateGraphSurface } from '../resource-validation/material-graph.ts';
import { validateWaterSurface } from './material-water.ts';
import { type ModelRecipe } from './model-types.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { ALL_MATERIAL_TEXTURE_CHANNELS as MATERIAL_TEXTURE_CHANNELS } from './material-textures.ts';
import { validateMaterialEmissive } from './material-emissive.ts';
import { validateMaterialAlpha } from './material-alpha.ts';
import { validateMaterialToon } from './material-toon.ts';
import { validateMaterialOutline } from './material-outline.ts';
import { validateMaterialPbr } from './material-pbr.ts';

export function parseMaterialSource(source: string): MaterialSource {
  const fail = (): never => {
    throw new ModelDocumentError(
      'MATERIAL_SOURCE_INVALID',
      '/material',
      'Expected a bounded versioned material source with a stable ID and supported channels.',
    );
  };
  if (source.length > 1_000_000) fail();
  const value: MaterialSource = (() => {
    try {
      return JSON.parse(source);
    } catch {
      return fail();
    }
  })();
  const id = (v: unknown) =>
    typeof v === 'string' &&
    v.length <= 160 &&
    /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/.test(v);
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some(
      (k) =>
        ![
          'schemaVersion',
          'materialId',
          'name',
          'baseColor',
          ...MATERIAL_TEXTURE_CHANNELS,
          'doubleSided',
          'alphaMode',
          'alphaCutoff',
          'toon',
          'pbr',
          'water',
          'graph',
          'graph',
          'outline',
          'emissiveFactor',
        ].includes(k),
    ) ||
    value.schemaVersion !== '1.0.0' ||
    !id(value.materialId) ||
    typeof value.name !== 'string' ||
    !value.name.trim() ||
    value.name.length > 256 ||
    !Array.isArray(value.baseColor) ||
    value.baseColor.length !== 4 ||
    value.baseColor.some(
      (n) => typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1,
    )
  )
    fail();
  validateWaterSurface(value);
  validateGraphSurface(value);
  if (value.pbr !== undefined) {
    validateMaterialPbr(value.pbr);
    if (value.toon !== undefined) fail();
  }
  if (value.metallicRoughnessTexture !== undefined && !value.pbr) fail();
  if (value.emissiveFactor !== undefined)
    validateMaterialEmissive(value.emissiveFactor);
  if (value.outline !== undefined) validateMaterialOutline(value.outline);
  if (value.toon !== undefined) validateMaterialToon(value.toon);
  validateMaterialAlpha(value, '/material');
  if (value.doubleSided !== undefined && typeof value.doubleSided !== 'boolean')
    fail();
  for (const channel of MATERIAL_TEXTURE_CHANNELS) {
    const texture = value[channel];
    if (
      texture !== undefined &&
      (!texture ||
        typeof texture !== 'object' ||
        Array.isArray(texture) ||
        Object.keys(texture).some(
          (key) =>
            ![
              'resourceId',
              ...(channel === 'normalTexture'
                ? ['scale']
                : channel === 'occlusionTexture'
                  ? ['strength']
                  : []),
            ].includes(key),
        ) ||
        !id(texture.resourceId))
    )
      fail();
  }
  const strength = value.occlusionTexture?.strength;
  if (
    strength !== undefined &&
    (typeof strength !== 'number' ||
      !Number.isFinite(strength) ||
      strength < 0 ||
      strength > 1)
  )
    fail();
  const scale = value.normalTexture?.scale;
  if (
    scale !== undefined &&
    (typeof scale !== 'number' ||
      !Number.isFinite(scale) ||
      scale < 0 ||
      scale > 4)
  )
    fail();
  return value;
}
/** Caller supplies project-owned documents. No filesystem IO or implicit stale fallback. */
export function resolveMaterialSources(
  recipe: ModelRecipe,
  sources?: ReadonlyMap<string, string>,
): ModelRecipe {
  const result = structuredClone(recipe),
    cache = new Map<string, MaterialSource>();
  for (const slot of result.materials) {
    if (!slot.sourceMaterialId) continue;
    const id = slot.sourceMaterialId;
    let material = cache.get(id);
    if (!material) {
      const source = sources?.get(id);
      if (source === undefined)
        throw new ModelDocumentError(
          'MATERIAL_DEPENDENCY_MISSING',
          '/materials',
          `Material source ${id} is unavailable.`,
        );
      material = parseMaterialSource(source);
      if (material.materialId !== id)
        throw new ModelDocumentError(
          'MATERIAL_DEPENDENCY_ID',
          '/materials',
          'Material identity does not match binding.',
        );
      cache.set(id, material);
    }
    delete slot.graph;
    if (material.graph) slot.graph = structuredClone(material.graph);
    delete slot.water;
    if (material.water) slot.water = structuredClone(material.water);
    slot.baseColor = [...material.baseColor];
    delete slot.baseColorTexture;
    delete slot.emissiveTexture;
    if (material.emissiveTexture)
      slot.emissiveTexture = { ...material.emissiveTexture };
    delete slot.normalTexture;
    if (material.normalTexture)
      slot.normalTexture = { ...material.normalTexture };
    delete slot.metallicRoughnessTexture;
    if (material.metallicRoughnessTexture)
      slot.metallicRoughnessTexture = { ...material.metallicRoughnessTexture };
    delete slot.occlusionTexture;
    if (material.occlusionTexture)
      slot.occlusionTexture = { ...material.occlusionTexture };
    delete slot.emissiveFactor;
    if (material.emissiveFactor)
      slot.emissiveFactor = [...material.emissiveFactor];
    delete slot.toon;
    if (material.toon) slot.toon = structuredClone(material.toon);
    delete slot.pbr;
    if (material.pbr) slot.pbr = { ...material.pbr };
    delete slot.outline;
    if (material.outline) slot.outline = structuredClone(material.outline);
    delete slot.doubleSided;
    if (material.doubleSided !== undefined)
      slot.doubleSided = material.doubleSided;
    delete slot.alphaMode;
    delete slot.alphaCutoff;
    if (material.alphaMode !== undefined) slot.alphaMode = material.alphaMode;
    if (material.alphaCutoff !== undefined)
      slot.alphaCutoff = material.alphaCutoff;
    if (material.baseColorTexture)
      slot.baseColorTexture = { ...material.baseColorTexture };
    delete slot.sourceMaterialId;
  }
  return result;
}
