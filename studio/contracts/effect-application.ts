import type { EffectSource } from './effect-source.ts';
export type EffectApplyInput = {
  libraryId: string;
  assetId: string;
  expectedSourceHash: string;
  scenePath: string;
  expectedSceneHash: string;
  systemId: string;
  instanceId: string;
  slots: Record<string, number>;
  busId: string | null;
};
export type ProjectEffects = {
  presets: {
    libraryId: string;
    assetId: string;
    sourceHash: string;
    source: EffectSource;
  }[];
  scene: { path: string; name: string; sourceHash: string } | null;
  systems: string[];
  buses: string[];
};
