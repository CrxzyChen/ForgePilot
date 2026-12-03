import type { MaterialSource } from './material-source.ts';
import type {
  SharedAssetPublishInput,
  SharedAssetDraft,
  SharedAssetRelease,
  SharedAssetSummary,
  SharedAnimationInspection,
  SharedAnimationPublishInput,
  SharedEffectInspection,
  SharedEffectPublishInput,
  SharedAssetApplyPlan,
} from './shared-assets.ts';
import type {
  EnvironmentApplyInput,
  EnvironmentPreset,
  EnvironmentPreview,
} from './environment-preset.ts';

import type { EffectApplyInput, ProjectEffects } from './effect-application.ts';
import type {
  LibraryCatalogEdit,
  LibraryStatus,
  LibraryDeletionInventory,
} from './library-catalog.ts';
import type {
  SharedAssetVersionChange,
  SharedAssetVersionReview,
  SharedAssetVersionDiscovery,
} from './shared-asset-versions.ts';

import type { SharedAssetPreview } from './library-preview.ts';
export type LibrarySourceMetadata = Omit<SharedAssetPublishInput, 'resourceId'>;
export type LibrarySourceDependency = {
  root: string;
  assetId: string;
  revision: number;
  releaseHash: string;
};
export type LibrarySourceInput = {
  metadata: LibrarySourceMetadata;
  license: string;
  source: { files: string[] } | { material: MaterialSource };
  dependencies: LibrarySourceDependency[];
  /** Optional exact pin for an engine-installed cold importer; never a module path. */
  extension?: import('./content-extension.ts').ContentExtensionSelection;
};
export type LibraryReleaseRef = {
  assetId: string;
  revision: number;
  releaseHash: string;
};
export type SharedAssetOperationInputs = {
  environmentPreview: { preset: unknown };
  environmentDraft: {
    metadata: LibrarySourceMetadata;
    preset: EnvironmentPreset;
  };
  environmentPrepare: EnvironmentApplyInput;
  effectPrepare: EffectApplyInput;
  effectProjectContext: Record<string, never>;
  status: Record<string, never>;
  initialize: Record<string, never>;
  catalogEdit: LibraryCatalogEdit;
  deletionInventory: Record<string, never>;
  sourceDraft: LibrarySourceInput;
  sourcePublish: { draftHash: string };
  projectDraft: SharedAssetPublishInput;
  projectAnimationInspect: { sourcePath: string };
  projectAnimationDraft: SharedAnimationPublishInput;
  projectEffectInspect: { sourcePath: string };
  projectEffectDraft: SharedEffectPublishInput;
  projectVersionInstances: { assetId: string; expectedInstalledHash: string };
  projectPublish: { draftHash: string };
  projectPrepare: LibraryReleaseRef & {
    expectedInstalledHash: string | null;
    versionChange?: SharedAssetVersionChange;
  };
  revisions: { assetId: string };
  details: LibraryReleaseRef;
  preview: LibraryReleaseRef & { clipId?: string };
  draftPreview: { draftHash: string; clipId?: string };
  previewCancel: Record<string, never>;
};
export type SharedAssetOperationResults = {
  environmentPreview: EnvironmentPreview;
  environmentDraft: SharedAssetDraft;
  environmentPrepare: {
    plan: SharedAssetApplyPlan;
    fingerprint: string;
  };
  effectPrepare: {
    plan: SharedAssetApplyPlan;
    fingerprint: string;
  };
  effectProjectContext: ProjectEffects;
  status: LibraryStatus;
  initialize: LibraryStatus;
  catalogEdit: LibraryStatus;
  deletionInventory: LibraryDeletionInventory;
  sourceDraft: SharedAssetDraft;
  sourcePublish: SharedAssetSummary;
  projectDraft: SharedAssetDraft;
  projectAnimationInspect: SharedAnimationInspection;
  projectAnimationDraft: SharedAssetDraft;
  projectEffectInspect: SharedEffectInspection;
  projectEffectDraft: SharedAssetDraft;
  projectVersionInstances: SharedAssetVersionDiscovery;
  projectPublish: SharedAssetSummary;
  projectPrepare: {
    plan: SharedAssetInstallPlan;
    fingerprint: string;
    candidateAdmission?: SharedAssetVersionCandidateAdmission;
  };
  revisions: SharedAssetSummary[];
  details: SharedAssetRelease;
  preview: SharedAssetPreview;
  draftPreview: SharedAssetPreview;
  previewCancel: void;
};
export type SharedAssetOperation = keyof SharedAssetOperationInputs;
export type SharedAssetWorkerInput = {
  kind: 'shared-assets';
  requestId: string;
  libraryRoot: string;
  libraryId?: string;
  projectRoot?: string;
  cacheRoot?: string;
  inspectorExecutable: string;
  /** Trusted host location; effect operation input cannot choose executable code. */
  effectRecipePath?: string;
  /** App-owned font for complete ordinary candidate admission; never IPC input. */
  uiFontPath?: string;
  operation: SharedAssetOperation;
  input: unknown;
};
export type SharedAssetInstallPlan = SharedAssetApplyPlan & {
  versionChangeReview?: SharedAssetVersionReview;
};
export type SharedAssetVersionCandidateAdmission = {
  version: 'shared-asset-version-candidate/1';
  sourceFingerprint: string;
  capturedSourceHash: string;
  candidateHash: string;
  packageHash: string;
  backendIdentity: string;
};
