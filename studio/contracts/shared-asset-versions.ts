/** Cold authoring transaction selection, never live runtime state. */
export type InstanceKey = { object: string; component: string };
type CommonInstance = {
  scenePath: string;
  expectedSceneHash: string;
  instanceId: string;
  expectedSourceHash: string;
};
export type AnimationVersionInstance = CommonInstance & {
  kind: 'animation';
  clockKey: InstanceKey;
  skinKeys: InstanceKey[];
  expectedClockCatalogHash: string;
  expectedSkinCatalogHash: string;
};
export type EffectVersionInstance = CommonInstance & {
  kind: 'effect';
  systemId: string;
  expectedModuleHash: string;
  expectedBindingHash: string;
  expectedFrameworkHash: string;
  slots: Record<string, number>;
  busId: string | null;
};
export type SharedAssetVersionChange = {
  version: 'shared-asset-version-change/1';
  instances: Array<AnimationVersionInstance | EffectVersionInstance>;
};
export type SharedAssetVersionReview = {
  version: 'shared-asset-version-review/1';
  from: { revision: number; releaseHash: string };
  to: { revision: number; releaseHash: string };
  instances: Array<{
    kind: 'animation' | 'effect';
    instanceId: string;
    previousSourceHash: string;
    nextSourceHash: string;
  }>;
  savedGames: 'source-revision-validation-required';
};

/** Exact current pins, not target-release compatibility or permission to migrate. */
export type SharedAssetVersionDiscovery = {
  version: 'shared-asset-version-instances/1';
  libraryId: string;
  assetId: string;
  installedReleaseHash: string;
  kind: 'animation' | 'effect';
  scene: { path: string; name: string; sourceHash: string };
  candidates: Array<{
    instanceId: string;
    label: string;
    selection: AnimationVersionInstance | EffectVersionInstance;
  }>;
  conflicts: Array<{
    instanceId: string | null;
    path: string;
    code: string;
    message: string;
  }>;
  scope: 'current-runtime-scene';
};
