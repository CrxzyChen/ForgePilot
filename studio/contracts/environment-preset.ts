export type EnvironmentParameters = {
  dayNight: Record<string, string | number>;
  weather: Record<string, string | number> | null;
  nightLight: Record<string, string | number> | null;
};
export type EnvironmentPreset = EnvironmentParameters & {
  version: 'environment-preset/1';
  presetId: string;
  name: string;
};
export type EnvironmentApplyInput = {
  libraryId: string;
  assetId: string;
  expectedSourceHash: string;
  scenePath: string;
  expectedSceneHash: string;
  sunObjectId: string;
  nightLightObjectIds: string[];
  parameters: EnvironmentPreset;
};

export type ProjectEnvironments = {
  presets: {
    libraryId: string;
    assetId: string;
    path: string;
    sourceHash: string;
    preset: EnvironmentPreset;
  }[];
  scenes: {
    path: string;
    name: string;
    sourceHash: string;
    suns: { id: string; name: string }[];
    lamps: { id: string; name: string }[];
  }[];
};
export type EnvironmentPreview = {
  kind: 'environment';
  preset: EnvironmentPreset;
  samples: { tick: number; hour: number; dataUrl: string }[];
};
