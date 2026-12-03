import type { LibraryConnection } from './library-catalog.ts';
import type {
  SharedAssetOperationInputs,
  SharedAssetOperationResults,
  SharedAssetOperation,
  LibraryReleaseRef,
  LibrarySourceMetadata,
} from './library-operations.ts';
import type { MaterialSource } from './material-source.ts';
import type { CommandResult } from './commands/result.ts';

import type { SharedAssetInstallation } from './shared-assets.ts';
import type { ProjectAsset } from './commands/asset-jobs.ts';
import type { ProjectEffects } from './effect-application.ts';
import type { ProjectEnvironments } from './environment-preset.ts';

export type PublicLibraryOperation = Exclude<
  SharedAssetOperation,
  | 'initialize'
  | 'sourceDraft'
  | 'projectPrepare'
  | 'environmentPrepare'
  | 'effectPrepare'
  | 'effectProjectContext'
  | 'environmentPreview'
  | 'deletionInventory'
>;
export type LibraryDependencyRef = LibraryReleaseRef & { libraryId: string };
export type LibrarySourceRequest = {
  metadata: LibrarySourceMetadata;
  license: string;
  source: { inputRef: string } | { material: MaterialSource };
  dependencies: LibraryDependencyRef[];
};
export type LibraryConnectionsSnapshot = {
  hash: string | null;
  connections: Array<
    LibraryConnection & { available: boolean; error?: string }
  >;
};
export type LibraryProjectContext = {
  root: string;
  name: string;
  assets: ProjectAsset[];
  installations: SharedAssetInstallation[];
  /** Paths only; inspect the selected source in the bounded worker. */
  animationSources?: string[];
  effectSources?: string[];
  effects?: ProjectEffects;
  environments?: ProjectEnvironments;
};
export type LibraryImportReview = {
  versionChangeReview?: import('./shared-asset-versions.ts').SharedAssetVersionReview;
  environment?: import('./environment-preset.ts').EnvironmentApplyInput;
  effect?: import('./effect-application.ts').EffectApplyInput;
  intent: 'import' | 'environment-apply' | 'effect-apply';
  token: string;
  projectRoot: string;
  name: string;
  libraryId: string;
  assetId: string;
  revision: number;
  releaseHash: string;
  resourceId: string;
  bytes: number;
  dependencies: number;
  files: Array<{ path: string; action: 'add' | 'modify' | 'remove' }>;
};
export type LibraryDeleteReview = {
  token: string;
  libraryId: string;
  root: string;
  name: string;
  files: number;
  bytes: number;
  inventoryHash: string;
};
export type LibraryManagerApi = {
  prepareEffect(
    input: import('./effect-application.ts').EffectApplyInput,
  ): Promise<CommandResult<LibraryImportReview>>;
  previewEnvironment(
    preset: import('./environment-preset.ts').EnvironmentPreset,
  ): Promise<CommandResult<SharedAssetOperationResults['environmentPreview']>>;
  prepareEnvironment(
    input: import('./environment-preset.ts').EnvironmentApplyInput,
  ): Promise<CommandResult<LibraryImportReview>>;
  connections(): Promise<CommandResult<LibraryConnectionsSnapshot>>;
  connect(
    mode: 'create' | 'connect' | 'relocate',
    expectedHash: string | null,
    libraryId?: string,
  ): Promise<CommandResult<LibraryConnectionsSnapshot | null>>;
  disconnect(
    libraryId: string,
    expectedHash: string | null,
  ): Promise<CommandResult<LibraryConnectionsSnapshot>>;
  request<K extends PublicLibraryOperation>(
    libraryId: string,
    operation: K,
    input: SharedAssetOperationInputs[K],
  ): Promise<CommandResult<SharedAssetOperationResults[K]>>;
  chooseSource(): Promise<
    CommandResult<{ inputRef: string; names: string[] } | null>
  >;
  draftSource(
    libraryId: string,
    input: LibrarySourceRequest,
  ): Promise<CommandResult<SharedAssetOperationResults['sourceDraft']>>;
  project(): Promise<CommandResult<LibraryProjectContext | null>>;
  prepareImport(
    libraryId: string,
    input: SharedAssetOperationInputs['projectPrepare'],
  ): Promise<CommandResult<LibraryImportReview>>;
  confirmImport(token: string): Promise<
    CommandResult<{
      transactionId: string | null;
      installation: SharedAssetInstallation;
    }>
  >;
  previewDelete(libraryId: string): Promise<CommandResult<LibraryDeleteReview>>;
  confirmDelete(
    token: string,
    name: string,
  ): Promise<CommandResult<LibraryConnectionsSnapshot>>;
  cancel(token: string): Promise<CommandResult<void>>;
};
