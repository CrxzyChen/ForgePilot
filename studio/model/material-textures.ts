import type { MaterialTextureSlots } from '../contracts/material-source.ts';

/** Color-only UI/upload enumeration; data maps must never use sRGB sampling. */
export const MATERIAL_TEXTURE_CHANNELS = [
  'baseColorTexture',
  'emissiveTexture',
] as const;
export const ALL_MATERIAL_TEXTURE_CHANNELS = [
  ...MATERIAL_TEXTURE_CHANNELS,
  'normalTexture',
  'metallicRoughnessTexture',
  'occlusionTexture',
] as const;

export function materialTextureIds(material: MaterialTextureSlots): string[] {
  return [
    ...ALL_MATERIAL_TEXTURE_CHANNELS.flatMap((channel) =>
      material[channel] ? [material[channel]!.resourceId] : [],
    ),
    ...(material.water ? [material.water.skyTexture.resourceId] : []),
    ...(material.graph?.layerTexture ? [material.graph.layerTexture.resourceId] : []),
  ];
}
