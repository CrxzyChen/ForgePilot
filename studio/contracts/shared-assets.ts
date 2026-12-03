import type { FileState } from './project-transaction.ts';
/** Authoring-only protocol. A running game never resolves a library address. */
export type SharedAssetKind =
  | 'model'
  | 'material'
  | 'texture'
  | 'environment'
  | 'audio'
  | 'animation'
  | 'effect';
export type SharedEffectSelection = { sourcePath: string; sourceHash: string };
export type SharedEffectPackage = SharedEffectSelection & {
  version: 'shared-effect-package/1';
};
export type SharedEffectInspection = SharedEffectSelection & {
  resourceId: string;
  durationTicks: number;
  layers: Array<{ id: string; delayTicks: number; meshResourceId: string }>;
  audio: Array<{ id: string; delayTicks: number; clipResourceId: string }>;
  lights: Array<{ id: string; delayTicks: number; durationTicks: number }>;
};
export type SharedAnimationSelection = {
  sourcePath: string;
  sourceHash: string;
  skinId: string;
  previewClipId: string;
};
export type SharedAnimationPackage = SharedAnimationSelection & {
  version: 'shared-animation-package/1';
  meshResourceId: string;
};
export type SharedAnimationInspection = SharedAnimationSelection & {
  resourceId: string;
  meshResourceId: string;
  ticksPerSecond: number;
  clips: Array<{ id: string; durationTicks: number }>;
};
export type SharedAssetRecord = {
  id: string;
  path: string;
  kind: 'mesh' | 'material' | 'image' | 'audio';
  mime: string;
  bytes: number;
  sha256: string;
  status: 'ready';
  source?: Record<string, unknown>;
  importSettings?: string | Record<string, unknown>;
  importSettingsSha256?: string;
  provenance?: string;
  provenanceSha256?: string;
  provenancePath?: string;
};
export type SharedAssetFile = { path: string; sha256: string; bytes: number };
export type SharedAssetContent = {
  kind: SharedAssetKind;
  resourceId: string;
  assets: SharedAssetRecord[];
  files: SharedAssetFile[];
  sourceProject: { id: string; name: string } | null;
  provenance: Record<string, unknown>[];
  sourceGuards: SharedAssetFile[];
  payloadBytes: number;
  animation?: SharedAnimationPackage;
  effect?: SharedEffectPackage;
};
export type SharedAssetRelease = {
  version:
    | 'shared-asset-release/1'
    | 'shared-asset-release/2'
    | 'shared-asset-release/3'
    | 'shared-asset-release/4'
    | 'shared-asset-release/5'
    | 'shared-asset-release/6';
  libraryId: string;
  assetId: string;
  revision: number;
  name: string;
  tags: string[];
  note: string;
  createdAt: string;
  previousHash: string | null;
  content: SharedAssetContent;
};
export type SharedAssetDraft = {
  draftHash: string;
  release: SharedAssetRelease;
};
export type SharedAssetSummary = {
  assetId: string;
  name: string;
  kind: SharedAssetKind;
  tags: string[];
  revision: number;
  releaseHash: string;
  payloadBytes: number;
  fileCount: number;
  sourceProject: { id: string; name: string } | null;
  archived?: boolean;
};
export type SharedAssetInstallation = {
  libraryId: string;
  assetId: string;
  revision: number;
  releaseHash: string;
  name: string;
  kind: SharedAssetKind;
  resourceId: string;
  identities: Record<string, string>;
  files: SharedAssetFile[];
  assets: Record<string, string>;
  runtime: Record<string, string>;
  animation?: SharedAnimationPackage;
  effect?: SharedEffectPackage;
};
export type SharedAssetLock = {
  version:
    | 'shared-asset-lock/1'
    | 'shared-asset-lock/2'
    | 'shared-asset-lock/3'
    | 'shared-asset-lock/4'
    | 'shared-asset-lock/5';
  installations: SharedAssetInstallation[];
};
export type SharedAssetPublishInput = {
  resourceId: string;
  name: string;
  tags: string[];
  note: string;
  /** Omit for a new identity; use an existing identity for a new release. */
  assetId?: string;
};
export type SharedAssetInstallInput = {
  sourceRef: string;
  expectedInstalledHash: string | null;
  versionChange?: import('./shared-asset-versions.ts').SharedAssetVersionChange;
};
export type SharedAnimationPublishInput = SharedAssetPublishInput & {
  animation: SharedAnimationSelection;
};
export type SharedEffectPublishInput = SharedAssetPublishInput & {
  effect: SharedEffectSelection;
};

export type SharedAssetApplyPlan = {
  before: FileState[];
  after: FileState[];
  label: string;
  message: string;
  data: SharedAssetInstallation;
};
