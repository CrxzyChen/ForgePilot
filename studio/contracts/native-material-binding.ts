import type { RuntimeAssetReference } from './runtime-session-protocol.ts';
/** Detached semantic parameters; resources remain hash-addressed and disposable. */
export type NativeMaterialBinding = Readonly<{
  mode: 'pbr' | 'toon';
  alpha: 'opaque' | 'mask';
  cutoff: number;
  metallic: number;
  roughness: number;
  doubleSided: boolean;
  normalTexture?: RuntimeAssetReference;
  metallicRoughnessTexture?: RuntimeAssetReference;
}>;
