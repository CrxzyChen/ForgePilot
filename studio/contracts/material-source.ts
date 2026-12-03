import type { MaterialGraph } from './material-graph.ts';

export type MaterialToon = {
  threshold: number;
  softness: number;
  shadowColor: [number, number, number];
  bands?: number;
  /** Optional asset-root direction TOWARD light, transformed by the scene object.
   * Only Toon diffuse bands use it; actual shadow maps and other materials do not. */
  lightDirection?: [number, number, number];
};

export type MaterialPbr = { metallic: number; roughness: number };

export type MaterialWater = {
  version: 1 | 2 | 3;
  surfaceY?: number;
  refractionStrength?: number;
  absorptionDistance?: number;
  sceneReflectionStrength?: number;
  skyTexture: { resourceId: string };
  waveScale: number;
  waveSpeed: number;
  waveStrength: number;
  shoreNormal: [number, number];
  shoreOffset: number;
  foamWidth: number;
  foamStrength: number;
  deepColor: [number, number, number];
  shallowColor: [number, number, number];
  reflectionStrength: number;
};

export type MaterialOutline = {
  width: number;
  color: [number, number, number];
};

export type MaterialEmissive = [number, number, number];
/** glTF sampler values, retained per texture reference in recipe 1.2. */
export type MaterialTextureSampler = {
  wrapS: 33071 | 33648 | 10497;
  wrapT: 33071 | 33648 | 10497;
  minFilter: 9728 | 9729 | 9984 | 9985 | 9986 | 9987 | null;
  magFilter: 9728 | 9729 | null;
};
export type ModelTextureReference = { resourceId: string; sampler?: MaterialTextureSampler };

export type MaterialAlpha = {
  alphaMode?: 'OPAQUE' | 'MASK' | 'BLEND';
  alphaCutoff?: number;
};

export type MaterialTextureSlots = Partial<
  Record<
    'baseColorTexture' | 'emissiveTexture' | 'metallicRoughnessTexture',
    { resourceId: string }
  >
> & {
  water?: { skyTexture: { resourceId: string } };
  graph?: { layerTexture?: { resourceId: string } };
  normalTexture?: { resourceId: string; scale?: number };
  occlusionTexture?: { resourceId: string; strength?: number };
};

export type MaterialSource = {
  schemaVersion: '1.0.0';
  materialId: string;
  name: string;
  baseColor: [number, number, number, number];
  doubleSided?: boolean;
  toon?: MaterialToon;
  pbr?: MaterialPbr;
  water?: MaterialWater;
  graph?: MaterialGraph;
  outline?: MaterialOutline;
  emissiveFactor?: MaterialEmissive;
} & MaterialAlpha &
  MaterialTextureSlots;

export type ModelMaterial = {
  id: string;
  name: string;
  sourceMaterialId?: string;
  doubleSided?: boolean;
  alphaMode?: 'OPAQUE' | 'MASK' | 'BLEND';
  alphaCutoff?: number;
  toon?: MaterialToon;
  pbr?: MaterialPbr;
  water?: MaterialWater;
  graph?: MaterialGraph;
  outline?: MaterialOutline;
  emissiveFactor?: MaterialEmissive;
  baseColor: [number, number, number, number];
  /** Stable project image resource, sampled using UV0. */
  baseColorTexture?: ModelTextureReference;
  emissiveTexture?: ModelTextureReference;
  normalTexture?: ModelTextureReference & { scale?: number };
  metallicRoughnessTexture?: ModelTextureReference;
  /** Linear red-channel UV0 ambient occlusion; strength defaults to one. */
  occlusionTexture?: ModelTextureReference & { strength?: number };
};
