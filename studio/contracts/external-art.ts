/** Authoring-only DTOs. No engine/runtime consumer may require an external DCC. */
export type ExternalArtConfig = {
  version: 'external-art-config/1';
  blenderExecutable: string;
  mpfbAddonPath: string;
  mpfbAssetsPath: string;
};

/** MPFB macro values are normalized controls, not years, kilograms or metres. */
export const MPFB_CHARACTER_NAME_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/u;

export type MpfbCharacterSpec = {
  version: 'mpfb-character/1';
  name: string;
  gender: number;
  age: number;
  height: number;
  weight: number;
  muscle: number;
  locomotion?: 'walk-run/1';
};

export const DEFAULT_MPFB_CHARACTER_SPEC: MpfbCharacterSpec = {
  version: 'mpfb-character/1',
  name: 'human-character',
  gender: 1,
  age: 0.45,
  height: 0.65,
  weight: 0.5,
  muscle: 0.5,
};

export type ExternalArtProbe = {
  state: 'not-configured' | 'ready' | 'unavailable';
  message: string;
  blenderVersion: string | null;
  mpfbVersion: string | null;
  assetsReady: boolean;
};

export type ExternalArtJob = {
  version: 'external-art-job/1';
  id: string;
  projectRoot: string;
  status: 'running' | 'validating' | 'awaitingReview' | 'failed' | 'cancelled';
  stage: string;
  message: string;
  startedAt: string;
  finishedAt: string | null;
  assetJobId: string | null;
  candidateId: string | null;
  sourceDirectory: string;
  spec: MpfbCharacterSpec;
  error: { code: string; message: string } | null;
};

/** Host-created request for the bundled Python entry point; never accepted from a renderer. */
export type ExternalArtProcessRequest = {
  version: 'external-character/1';
  operation: 'probe' | 'generate';
  mpfbAddonPath: string;
  mpfbAssetsPath: string;
  outputDirectory: string;
  spec?: MpfbCharacterSpec;
};

export type ExternalArtLocalModel = {
  sourcePath: string;
  sha256: string;
  outputName: string;
  taskId: string;
  recipeSha256: string;
  sourceSha256: string;
  adapterSha256: string;
  assetLicenses: string[];
  toolVersions: { blender: string; mpfb: string };
};

export type ExternalArtProvenance = {
  version: 'external-art-output/1';
  tool: 'blender-mpfb';
  recipeSha256: string;
  sourceSha256: string;
  adapterSha256: string;
  blenderVersion: string;
  mpfbVersion: string;
  assetLicenses: string[];
};
