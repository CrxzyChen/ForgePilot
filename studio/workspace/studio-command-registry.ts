import { projectTrashPath } from '../contracts/project-trash.ts';
import { SceneResourceContextReader } from './scene-resource-context.ts';
import {WORLD_COMMANDS} from '../contracts/script-debug-world.ts';
import {SCRIPT_DEBUG_SAVE_COMMAND} from '../contracts/script-debug-save.ts';
import {SCRIPT_DEBUG_PROGRESS_COMMAND} from '../contracts/script-debug-progress.ts';
import type { FileState } from '../contracts/project-transaction.ts';
import { prepareLocalAudioImport } from './local-audio-import.ts';
import { planSharedAssetInstall } from '../asset-library/project-install.ts';
import { planEnvironmentApply } from '../environment/project.ts';
import { readNativePreviewObservation } from './native-preview-observation.ts';
import { NATIVE_PREVIEW_COMMANDS } from '../contracts/native-preview.ts';
import {
  NativePreviewService,
  validatePreviewArguments,
} from './native-preview-service.ts';
import {
  workspaceSyncCostPhase,
  workspaceAsyncCostPhase,
} from './workspace-command-cost.ts';
import { PLAYER_DIAGNOSTIC_COMMANDS } from '../commands/player-diagnostic-commands.ts';
import { PlayerDiagnosticService } from './player-diagnostic-service.ts';
import {
  changeSetResourceMime,
  isImportedModelSourceReviewPath,
} from '../contracts/changeset-resource-review.ts';
import {
  prepareNativeReplayAdmission,
  assertNativeReplayAdmissionCurrent,
} from './native-replay-admission.ts';
import {
  prepareNativeTestAdmission,
  assertNativeTestAdmissionCurrent,
} from './native-test-admission.ts';
import { NATIVE_LIVE_TOOLS } from '../commands/native-live-tools.ts';
import { NativeUiPublicationQueue } from '../presentation/native-ui-publication.ts';
import type { NativeUiPresentationPublication } from '../contracts/native-ui-view-v2.ts';
import { NativeUiPublicationDeliveryV2 } from '../presentation/native-ui-delivery-v2.ts';
import { usesNativeRuntime } from '../compiler/native-project-contract.ts';
import { startAnimationQuery } from '../animation/animation-query-client.ts';
import { NativeStudioRuntime } from './runtime-control-service.ts';
import { NativeRuntimeOwnerHost } from './runtime-owner-host.ts';
import { NATIVE_UI_COMMANDS } from '../commands/native-ui-commands.ts';
import {
  RuntimePublicationEncoder,
  type RuntimePublication,
  type RuntimePublicationOwnership,
} from './native-runtime-publication.ts';
import { resolveWorkspacePath } from '../compiler/project-path.ts';
import { assertWorkspaceFilePaths } from '../compiler/resource-path.ts';
import { assertChangeSetProposalBudget } from './changesets/proposal-admission.ts';
import { WorkspaceGitStatus, parseGitStatus, projectGitStatus } from './workspace-git-status.ts';
import {
  SOURCE_CONTROL_READ_COMMANDS,
  WorkspaceSourceControlReads,
} from './source-control-reads.ts';
import { NativeUiAuthoringService } from './native-ui-authoring-service.ts';
import { WorkspaceJsonDiagnostics } from './workspace-json-diagnostics.ts';
import { sceneComponentFieldDiagnostics } from './scene-component-diagnostics.ts';
import { WorkspaceTransactions } from './transactions/index.ts';
import { hasPendingWorkspaceTransaction } from './transactions/read-guard.ts';
import { validateNativeAuthoringSource } from './native-authoring-source-validation.ts';
import { defineInputAction } from './input-action-authoring.ts';

import { ANIMATION_BACKGROUND_COMMANDS } from '../animation/animation-background-commands.ts';
import type { ProjectAsset } from '../contracts/commands/asset-jobs.ts';
import { describeRuntimeSdk } from '../capabilities/game-sdk-description.ts';
import {NATIVE_DEBUG_UNAVAILABLE} from '../contracts/native-debug-capabilities.ts';
import {SCRIPT_DEBUG_COMMANDS} from '../contracts/script-debug.ts';
import { assertDescriptorReturnBudget } from '../capabilities/descriptor-return-admission.ts';
import { bundledCapabilityReferences } from '../capabilities/capability-runtime-catalog.ts';
import {
  type TransactionIdentity,
  type TransactionReceipt,
} from './workspace-transaction-receipts.ts';
import { previewAnimationBoneLod } from '../animation/animation-bone-lod-authoring.ts';
import { scanAnimationReferences } from '../animation/animation-reference-scan.ts';
import { previewAnimationEvents } from '../animation/animation-events-authoring.ts';
import { previewAnimationSockets } from '../animation/animation-socket-authoring.ts';
import { previewAnimationConstraints } from '../animation/animation-constraints-authoring.ts';
import { previewAnimationLod } from '../animation/animation-lod-authoring.ts';
import { previewAnimationRetarget } from '../animation/animation-retarget-authoring.ts';
import { previewAnimationMorph } from '../animation/animation-morph-command.ts';
import { previewAnimationMorphRetarget } from '../animation/animation-morph-retarget-command.ts';
import { previewAnimationMorphMigration } from '../animation/animation-morph-migration.ts';
import { previewAnimationMachine } from '../animation/animation-machine-authoring.ts';
import { previewAnimationLayerStack } from '../animation/animation-layer-stack-authoring.ts';
import type { AnimationResourcePreviewInput } from '../animation/animation-resource-preview.ts';
import { createHash, randomUUID } from 'node:crypto';
import { animationQueries } from '../commands/domains/animation-queries.ts';
import { assertAnimationSourcePath } from '../animation/animation-source-path.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { animationProjectDependencies } from '../animation/animation-project-dependencies.ts';
import {
  modelPreviewSettingsHash,
  MODEL_PREVIEW_SETTINGS_PATH,
  parseModelPreviewSettings,
} from '../model/model-preview-settings.ts';
import { modelObservationFocus } from '../model/model-observation-focus.ts';
import { modelObservationSelection } from '../model/model-observation-views.ts';
import { modelObservationLighting } from '../model/model-observation-lighting.ts';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { localProjectNamespace, parseProjectManifest, readProjectManifest } from '../project/project-schema.ts';
import {
  installedModelKnowledgeTemplates,
  planModelKnowledgeUpgrade,
} from '../project/model-knowledge-plan.ts';
import {
  ModelAuthoringService,
  MODEL_MUTATING_COMMANDS,
  MODEL_READ_COMMANDS,
} from '../model/model-authoring-service.ts';
import { buildModelArtifact } from '../model/model-build.ts';
import { parseModelRecipe, MODEL_LIMITS } from '../model/model-recipe.ts';
import { readAuthoringDocument } from '../model/authoring-document-read.ts';
import { loadProjectMaterialDependencies } from '../model/project-material-dependencies.ts';
import { parseMaterialSource } from '../model/material-source.ts';
import { MaterialAuthoringService } from '../model/material-authoring-service.ts';
import { captureModelObservation } from '../model/model-observation-capture.ts';
import { modelObservationDiagnostic } from '../model/model-observation-diagnostic.ts';
import {
  startAnimationApproval,
  startAnimationImportInspection,
  startModelObservationPrepare,
} from '../model/model-import-preview-executor.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { hasModelTransactionFiles } from '../model/model-transaction-paths.ts';
import { modelJobCommands } from '../commands/domains/model-jobs.ts';
import { historyCommands } from '../commands/domains/history.ts';
import { ProjectError } from '../contracts/project.ts';
import type {
  WorkspaceCommandResult,
  WorkspaceCommandReceipt,
  WorkspaceFile,
  WorkspaceFileKind,
  WorkspaceSnapshot,
  WorkspaceMetadataSnapshot,
  StudioWorkspaceState,
} from './workspace-types.ts';
import { StudioLanguageService } from './studio-language-service.ts';
import {
  SCENE_AUTHORING_COMMANDS,
  type AuthoringFileState,
  parseSceneDocument,
  prefabInstanceSource,
  SceneAuthoringService,
} from './scene-authoring-service.ts';
import {prepareSceneFileMove,assertRuntimeSourceTrash} from './scene-runtime-authoring.ts';
import { planComponentFieldDefaults } from './component-field-upgrade.ts';
import { sceneProjectComponents } from './scene-component-registry.ts';
import { sameRuntimeSource } from './scene-runtime-sources.ts';
import { inspectGameRuntimeSelection } from '../capabilities/runtime-support.ts';
import { type SceneDocument } from '../contracts/scene-documents.ts';
import {
  capabilitiesFor,
  capabilitiesForProject,
  projectComponents,
  parseProjectComponents,
} from '../capabilities/capability-registry.ts';
import {
  type ProjectRuntimeResult,
  type RunProjectOptions,
  type RuntimeBreakpoint,
} from '../contracts/runtime-observation-types.ts';
import { startChangeSetPreview } from './changesets/preview-task.ts';
import {
  RuntimeTestReportStore,
  persistRuntimeTestReport,
} from './runtime-test-reports.ts';
import { readRuntimeInputLog } from '../runtime-host/runtime-input-log.ts';
import { assertGameSdkProject } from '../compiler/game-sdk-contract.ts';
import { installedCapabilityTests } from '../capabilities/installed-capability-test-catalog.ts';
import { parseRuntimeAssertions } from './runtime-test-assertions.ts';
import { type RuntimeTestAssertion } from '../contracts/runtime-test-data.ts';
import { validateSceneSocketBindings } from '../animation/animation-socket-authoring-binding.ts';
import {
  RuntimeObservationService,
  type RuntimeObservation,
} from './runtime-observation-service.ts';
import { ModelResourceService } from '../model/model-resource-service.ts';
import { verifyModelQueryReceipt } from '../model/model-query-receipt.ts';
import { queryModelResourceReferences } from '../model/model-resource-references.ts';
import { queryModelContextReferences } from '../model/model-context-references.ts';
import { ModelImportService } from '../model/model-import-service.ts';
import { planImportInputRetirement } from '../model/model-import-input-retirement.ts';
import { admitSharedAssetVersionCandidate } from '../asset-library/version-candidate-admission.ts';
import { nativeUiCompilerBackendV2 } from '../compiler/native-ui-backend-v2.ts';
import { workspaceFingerprint } from './workspace-fingerprint.ts';
import { tmpdir } from 'node:os';
import { AnimationImportService } from '../animation/animation-import-service.ts';
import { queryAnimationImport } from '../animation/animation-import-query.ts';
import {
  startImportedPreview,
  startImportedInspection,
  startImportedReimport,
  startStagedImportInspection,
  startModelResourcePreview,
  startAnimationResourcePreview,
  startModelResourceQuery,
} from '../model/model-import-preview-executor.ts';

const EXCLUDED_DIRECTORIES = new Set([
  '.git',
  '.aigame',
  'node_modules',
  'dist',
  'out',
]);
const MAX_TEXT_BYTES = 4 * 1024 * 1024;
export const STUDIO_COMMANDS = [
  ...SCRIPT_DEBUG_COMMANDS,...WORLD_COMMANDS,
  SCRIPT_DEBUG_PROGRESS_COMMAND,
  SCRIPT_DEBUG_SAVE_COMMAND,
  'environment.preset.apply',
  'asset.library.install',
  'capability.test.list',
  'capability.test.run',
  'project.refresh',
  'project.model_knowledge.preview',
  'project.model_knowledge.install',
  'project.validate',
  'diagnostics.list',
  'project.search',
  'project.references',
  'project.replace',
  'source-control.diff',
  'source-control.stage',
  'source-control.unstage',
  'source-control.restore',
  'source-control.status',
  'source-control.commit',
  'source-control.history',
  'source-control.branch.list',
  'source-control.branch.create',
  'source-control.branch.switch',
  'source-control.stash.list',
  'source-control.stash.push',
  'source-control.stash.pop',
  'source-control.remote.list',
  'source-control.remote.fetch',
  'scene.list',
  'model.observe',
  'scene.inspect',
  'scene.sockets.read',
  'scene.object.pick',
  'component.types',
  'runtime.sdk.describe',
  'resource.dependencies',
  'resource.missing',
  'prefab.overrides',
  'audit.list',
  'test.run',
  'test.discover',
  'capability.set',
  'asset.generated.import',
  'asset.local_audio.import',
  'project.file.write',
  'project.file.create',
  'project.file.rename',
  'project.file.duplicate',
  'project.file.trash',
  'input.define_action',
  'collision.define_rule',
  'runtime.start',
  'runtime.resume',
  'runtime.restart',
  'runtime.stop',
  'runtime.pause',
  'runtime.step_tick',
  'runtime.advance_ticks',
  'runtime.switch_scene',
  ...NATIVE_UI_COMMANDS,
  'runtime.export_input_log',
  'runtime.input',
  'runtime.run_replay',
  'runtime.read_trace',
  'runtime.read_costs',
  ...PLAYER_DIAGNOSTIC_COMMANDS,
  ...NATIVE_PREVIEW_COMMANDS,
  'runtime.capture_frame',
  'runtime.navigate_checkpoint',
  'runtime.observation.read',
  'runtime.observation.compare',
  'runtime.hot_reload',
  'debug.breakpoint.set',
  'debug.breakpoint.remove',
  'debug.watch.set',
  'debug.watch.remove',
  ...historyCommands.commands,
  ...SCENE_AUTHORING_COMMANDS,
  ...MODEL_MUTATING_COMMANDS,
  ...MODEL_READ_COMMANDS,
  ...animationQueries.commands,
  'animation.import.reimport',
  'animation.import.create',
  'animation.machine.write',
  'animation.layer_stack.write',
  'animation.sockets.write',
  'animation.constraints.write',
  'animation.bone_lod.write',
  'animation.lod.write',
  'animation.retarget.write',
  'animation.morph.write',
  'animation.morph.migrate',
  'animation.morph.retarget.write',
  'animation.events.write',
  ...modelJobCommands.commands,
  'model.resource.publish',
  'model.resource.query',
  'model.resource.references',
  'model.context.references',
  'model.resource.bind',
  'model.import.inspect',
  'model.import.query',
  'model.import.preview_edit',
  'model.import.preview_reimport',
  'model.import.reimport',
  'model.import.edit',
  'model.import.create',
  'model.import.duplicate',
  'model.import.preview_duplicate',
  'model.import.preview_retire_inputs',
  'model.import.retire_inputs',
] as const;

export const STUDIO_MUTATING_COMMANDS = new Set<string>([
  'environment.preset.apply',
  'asset.library.install',
  'animation.morph.write',
  'animation.morph.migrate',
  'animation.morph.retarget.write',
  'animation.retarget.write',
  'animation.import.reimport',
  'animation.import.create',
  'animation.machine.write',
  'animation.layer_stack.write',
  'animation.sockets.write',
  'animation.constraints.write',
  'animation.bone_lod.write',
  'animation.lod.write',
  'animation.events.write',
  'project.model_knowledge.install',
  'project.file.write',
  'project.file.create',
  'project.file.rename',
  'project.file.duplicate',
  'project.file.trash',
  'project.replace',
  ...SCENE_AUTHORING_COMMANDS,
  ...MODEL_MUTATING_COMMANDS,
  'model.resource.publish',
  'model.resource.bind',
  'model.import.create',
  'model.import.duplicate',
  'input.define_action',
  'model.import.edit',
  'model.import.reimport',
  'model.import.retire_inputs',
  'collision.define_rule',
  'capability.set',
  'asset.generated.import',
  'asset.local_audio.import',
]);

export type StudioCommandRegistryOptions = {
  /** Desktop host selects asynchronous ownership; never a project/tool argument. */
  runtimeOwner?: 'studio-runtime-owner/1';
  runtimeExecution?: 'native-run-loop/1';
  /** Trusted measurement port; never accepted from tool/project arguments. */
  nativeCommitCollection?: import('../contracts/native-commit-ledger.ts').NativeStudioCommitCollection;
  projectRoot: string;
  kernelCliPath: string;
  worldRuntimePath?: string;
  playerExecutablePath?: string;
  /** Trusted deployed engine font, never project data. */
  uiFontPath?: string;
  /** Trusted original project root for input-cache reads in ChangeSet preview clones. */
  modelInputProjectRoot?: string;
  /** Host-supplied context, never accepted from model tool arguments. */
  getModelCompletionContext?: () => {
    completionRunId: string;
    planStepId: string | null;
  } | null;
};

function hash(source: string): string {
  return createHash('sha256').update(source).digest('hex');
}

function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ProjectError(
      'WORKSPACE_ARGUMENT_INVALID',
      `${label} 必须是对象。`,
    );
  }
  return value as Record<string, unknown>;
}

function stringValue(
  value: unknown,
  label: string,
  allowEmpty = false,
): string {
  if (typeof value !== 'string' || (!allowEmpty && value.length === 0)) {
    throw new ProjectError(
      'WORKSPACE_ARGUMENT_INVALID',
      `${label} 必须是${allowEmpty ? '' : '非空'}字符串。`,
    );
  }
  return value;
}

function integer(value: unknown, label: string): number {
  if (!Number.isSafeInteger(value)) {
    throw new ProjectError(
      'WORKSPACE_ARGUMENT_INVALID',
      `${label} 必须是整数。`,
    );
  }
  return value as number;
}

function kindFor(path: string): WorkspaceFileKind {
  if (path.startsWith('scenes/') && path.endsWith('.json')) return 'scene';
  if (path.startsWith('prefabs/')) return 'prefab';
  if (path.startsWith('scripts/')) return 'script';
  if (path.startsWith('assets/')) return 'asset';
  if (path.startsWith('tests/') && path.endsWith('.test.json')) return 'test';
  if (path.startsWith('replays/')) return 'replay';
  if (path.endsWith('.json') || path.endsWith('.toml')) return 'config';
  return 'text';
}

function mimeFor(path: string): string {
  switch (extname(path).toLowerCase()) {
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.svg':
      return 'image/svg+xml';
    case '.wav':
      return 'audio/wav';
    case '.ogg':
      return 'audio/ogg';
    case '.glb':
      return 'model/gltf-binary';
    case '.obj':
      return 'model/obj';
    default:
      return 'application/octet-stream';
  }
}

type ImportedAssetRegistration = {
  id?: string;
  path?: string;
  source?: { type?: string; originalName?: string };
};

function importedAssetTarget(
  root: string,
  namespace: string,
  originalName: string,
  safeName: string,
  assets: ImportedAssetRegistration[],
): { id: string; path: string; index: number } {
  const stem = safeName
    .replace(/\.[^.]+$/u, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/gu, '-');
  const qualifiedStem = `asset-${hash(originalName)}`;
  const candidates = [
    { id: `${namespace}:asset/${stem}`, path: `assets/imported/${safeName}` },
    {
      id: `${namespace}:asset/${qualifiedStem}`,
      path: `assets/imported/${qualifiedStem}${extname(safeName)}`,
    },
  ];
  let available: (typeof candidates)[number] | undefined;
  for (const candidate of candidates) {
    const pathKey = candidate.path.toLowerCase();
    const owners = assets.filter(
      asset => asset.id === candidate.id ||
        (typeof asset.path === 'string' && asset.path.toLowerCase() === pathKey),
    );
    const owner = owners[0];
    if (
      owners.length === 1 &&
      owner.id === candidate.id &&
      owner.path === candidate.path &&
      owner.source?.type === 'import' &&
      owner.source.originalName === originalName
    ) {
      // A reimport keeps its assigned ID even if the shorter name has since become free.
      return { ...candidate, index: assets.indexOf(owner) };
    }
    if (!available && owners.length === 0 && !existsSync(resolveWorkspacePath(root, candidate.path))) {
      available = candidate;
    }
  }
  if (available) return { ...available, index: -1 };
  throw new ProjectError('WORKSPACE_ASSET_IMPORT_CONFLICT', `资源名称或路径已被占用：${originalName}`);
}

export class StudioCommandRegistry {
  readonly #options: StudioCommandRegistryOptions;
  readonly #root: string;
  readonly #gitStatus: WorkspaceGitStatus;
  readonly #sourceControlReads: WorkspaceSourceControlReads;
  readonly #jsonDiagnostics = new WorkspaceJsonDiagnostics();
  readonly #sceneResourceContext = new SceneResourceContextReader();
  #snapshotQuery: { promise: Promise<WorkspaceSnapshot>; readers: number } | undefined;
  #metadataQuery: Promise<WorkspaceMetadataSnapshot> | undefined;
  readonly #kernelCliPath: string;
  readonly #modelInspectorPath: string;
  readonly #modelInputProjectRoot: string;
  // Set only by createPreviewRegistry: the outer ChangeSet owns this scratch,
  // including cleanup after its worker is cancelled during cold compilation.
  #modelCandidateScratchRoot: string | undefined;
  readonly #modelTextureAbort = new AbortController();
  #modelTextureTail: Promise<unknown> = Promise.resolve();
  #modelTextureRequests = 0;
  readonly #historyPersistence: 'disk' | 'memory';
  #transactionOwner: WorkspaceTransactions | undefined;
  get #transactions(): WorkspaceTransactions {
    return (this.#transactionOwner ??= new WorkspaceTransactions(
      this.#root,
      (path, source, candidates) => {
        this.#validateCandidate(path, source, candidates);
        if (candidates)
          new MaterialAuthoringService(this.#root).validateApprovedSource(path, source, candidates);
      },
      this.#historyPersistence,
    ));
  }
  #ensureReadableSources(): void {
    // A different Studio or MCP process may have left a prepared write since open.
    // Only an outstanding journal needs history or the cross-process write lock.
    if (this.#transactionOwner) this.#transactionOwner.ensureReadable();
    else if (hasPendingWorkspaceTransaction(this.#root)) void this.#transactions;
  }
  readonly #capabilityReferences = bundledCapabilityReferences(STUDIO_COMMANDS);

  readonly #workspaceStatePath: string;
  readonly #languageService: StudioLanguageService;
  readonly #authoring: SceneAuthoringService;
  #nativeRuntime: NativeStudioRuntime | NativeRuntimeOwnerHost | undefined;
  #runtimeOwnerGeneration = 0;
  #playerDiagnostics: PlayerDiagnosticService | undefined;
  #nativePreview: NativePreviewService | undefined;
  #previewTransition = false;
  #previewCancelled = false;
  #nativeTestRunning = false;
  #uiPublication: NativeUiPublicationQueue | undefined;
  #uiDelivery2: NativeUiPublicationDeliveryV2 | undefined;
  #uiAuthoringDelivery: NativeUiPublicationDeliveryV2 | undefined;
  #uiAuthoring: NativeUiAuthoringService | undefined;
  readonly #runtimeObservations: RuntimeObservationService;
  readonly #testReports: RuntimeTestReportStore;
  #breakpoints: RuntimeBreakpoint[] = [];
  #watches: string[] = [];
  #runtime: WorkspaceSnapshot['runtime'];
  #runtimeObserver: ((runtime: WorkspaceSnapshot['runtime']) => void) | null =
    null;
  #runtimePublication:
    | {
        encoder: RuntimePublicationEncoder;
        observer: (update: RuntimePublication) => void;
        ownership: RuntimePublicationOwnership;
      }
    | undefined;

  constructor(
    options: StudioCommandRegistryOptions,
    historyPersistence: 'disk' | 'memory' = 'disk',
  ) {
    this.#options = { ...options };
    this.#root = resolve(options.projectRoot);
    this.#historyPersistence = historyPersistence;
    this.#ensureReadableSources();
    assertGameSdkProject(this.#root);
    this.#gitStatus = new WorkspaceGitStatus(this.#root);
    this.#sourceControlReads = new WorkspaceSourceControlReads(this.#root, this.lifetimeSignal, {
      text: path => this.readText(path).source,
      files: git => this.#listFiles(git),
    });
    this.#modelInputProjectRoot = resolve(
      options.modelInputProjectRoot ?? this.#root,
    );
    this.#testReports = new RuntimeTestReportStore(this.#root);
    this.#kernelCliPath = resolve(options.kernelCliPath);
    this.#modelInspectorPath =
      options.playerExecutablePath ??
      join(
        dirname(this.#kernelCliPath),
        process.platform === 'win32' ? 'ai-game-player.exe' : 'ai-game-player',
      );
    const local = join(this.#root, '.aigame', 'local');
    mkdirSync(local, { recursive: true });

    this.#workspaceStatePath = join(local, 'workspace.json');
    this.#languageService = new StudioLanguageService(this.#root);
    this.#authoring = new SceneAuthoringService(this.#root, this.#modelInspectorPath);
    this.#runtimeObservations = new RuntimeObservationService({
      projectRoot: this.#root,
      playerExecutablePath:
        options.playerExecutablePath ??
        join(
          dirname(this.#kernelCliPath),
          process.platform === 'win32'
            ? 'ai-game-player.exe'
            : 'ai-game-player',
        ),
    });
    this.#runtime = {
      status: 'stopped',
      generation: 0,
      sequence: 0,
      tick: 0,
      seed: 20260902,
      stateHash: null,
      durationMs: null,
    };
  }

  onNativeUiPublication(send: (value: NativeUiPresentationPublication) => void) {
    this.#uiPublication?.watch(undefined);
    this.#uiPublication = new NativeUiPublicationQueue(send);
    this.#uiDelivery2?.watch(undefined);
    this.#uiDelivery2 = new NativeUiPublicationDeliveryV2(send);
    this.#uiAuthoringDelivery?.watch(undefined);
    this.#uiAuthoringDelivery = new NativeUiPublicationDeliveryV2(send);
  }
  watchNativeUi(token: string, active = true) {
    if (this.#uiAuthoring?.owns(token)) {
      if(active)this.#uiAuthoringDelivery?.watch(token);else this.#uiAuthoringDelivery?.unwatch(token);
      return;
    }
    if (active) this.#uiPublication?.watch(token);
    else this.#uiPublication?.unwatch(token);
    if(active)this.#uiDelivery2?.watch(token);else this.#uiDelivery2?.unwatch(token);
  }
  ackNativeUi(token: string, sequence: number) {
    this.#uiAuthoringDelivery?.ack(token, sequence);
    this.#uiPublication?.ack(token, sequence);
    this.#uiDelivery2?.ack(token, sequence);
  }
  onRuntimeUpdate(
    observer: (runtime: WorkspaceSnapshot['runtime']) => void,
  ): () => void {
    this.#runtimeObserver = observer;
    return () => {
      if (this.#runtimeObserver === observer) this.#runtimeObserver = null;
    };
  }

  onRuntimePublication(
    observer: (update: RuntimePublication) => void,
    ownership:RuntimePublicationOwnership='mutable-copy',
  ): () => void {
    const subscription = { encoder: new RuntimePublicationEncoder(ownership), observer, ownership };
    this.#runtimePublication = subscription;
    observer(subscription.encoder.encode(this.#runtime));
    return () => {
      if (this.#runtimePublication === subscription)
        this.#runtimePublication = undefined;
    };
  }

  refreshRuntimePublication(): void {
    const publication = this.#runtimePublication;
    if (!publication) return;
    publication.encoder = new RuntimePublicationEncoder(publication.ownership);
    publication.observer(publication.encoder.encode(this.#runtime));
  }

  /** Read-only workspace lifetime; domain work cannot outlive its owner. */
  get lifetimeSignal(): AbortSignal {
    return this.#modelTextureAbort.signal;
  }

  async retireNativePreview(): Promise<void> {
    await Promise.all([this.#nativePreview?.dispose(),this.#uiAuthoring?.close()]);
  }

  #runtimeRetirement: Promise<void> | undefined;
  /** Workspace close/switch must await both game owners, including preparation. */
  retireRuntimeSessions(): Promise<void> {
    if(this.#runtimeRetirement)return this.#runtimeRetirement;
    this.#modelTextureAbort.abort();
    this.#previewCancelled = true;
    const native=this.#nativeRuntime;
    this.#runtimeRetirement=Promise.all([
      this.retireNativePreview(),
      native instanceof NativeRuntimeOwnerHost ? native.dispose() : native?.stop(),
    ]).then(()=>{});
    return this.#runtimeRetirement;
  }

  dispose(): void {
    void this.#uiAuthoring?.close().catch(() => {});
    this.#uiAuthoringDelivery?.watch(undefined);
    this.#uiAuthoringDelivery = undefined;
    this.#gitStatus.dispose();
    this.#jsonDiagnostics.dispose();
    this.#modelTextureAbort.abort();
    this.#playerDiagnostics?.dispose();
    void this.#nativePreview?.dispose().catch(() => {});
    const native = this.#nativeRuntime;
    this.#nativeRuntime = undefined;
    this.#uiPublication?.watch(undefined);
    this.#uiPublication = undefined;
    this.#uiDelivery2?.watch(undefined);
    this.#uiDelivery2 = undefined;
    if (native instanceof NativeRuntimeOwnerHost) void native.dispose().catch(() => {});
    else void native?.stop();
    this.#runtimeObserver = null;
    this.#runtimePublication = undefined;
  }

  getWorkspaceState(): StudioWorkspaceState {
    const fallback: StudioWorkspaceState = {
      schemaVersion: '2.0.0-alpha.1',
      activity: 'explorer',
      rightPanel: 'inspector',
      bottomPanel: 'console',
      openDocuments: [],
      activeDocument: null,
      selectedEntityId: null,
      collapsedFolders: [],
      diffReview: {
        viewMode: 'auto',
        ignoreTrimWhitespace: false,
        wordWrap: false,
        hideUnchangedRegions: true,
        contextLineCount: 3,
      },
      layout: {
        leftWidth: 244,
        rightWidth: 310,
        bottomHeight: 190,
        outlineCollapsed: false,
        filesCollapsed: false,
      },
    };
    try {
      if (!existsSync(this.#workspaceStatePath)) return fallback;
      const state = JSON.parse(
        readFileSync(this.#workspaceStatePath, 'utf8'),
      ) as StudioWorkspaceState;
      return state.schemaVersion === fallback.schemaVersion ? state : fallback;
    } catch {
      return fallback;
    }
  }

  setWorkspaceState(state: StudioWorkspaceState): StudioWorkspaceState {
    if (state.schemaVersion !== '2.0.0-alpha.1') {
      throw new ProjectError(
        'WORKSPACE_STATE_VERSION_INVALID',
        '工作区状态版本不受支持。',
      );
    }
    const temporary = `${this.#workspaceStatePath}.${randomUUID()}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    renameSync(temporary, this.#workspaceStatePath);
    return structuredClone(state);
  }

  readInputLog(inputLogId: string) {
    return Promise.resolve(readRuntimeInputLog(this.#root, inputLogId));
  }

  resolveRuntimeReplay(args: Record<string, unknown>): RunProjectOptions {
    this.#ensureReadableSources();
    return this.#runtimeOptions(
      'runtime.start',
      args,
      stringValue(args.scene ?? readProjectManifest(join(this.#root, 'project.aigame.json')).entry.scene, 'scene'),
    );
  }

  /** Fresh transport query. Coalesces only an in-flight Git read, not completed results. */
  async querySnapshot(): Promise<WorkspaceSnapshot> {
    const query = this.#snapshotQuery ?? {
      readers: 0,
      promise: this.#gitStatus
        .refresh()
        .then(() => workspaceSyncCostPhase('registry-snapshot', () => this.snapshot()))
        .finally(() => {
          this.#snapshotQuery = undefined;
        }),
    };
    this.#snapshotQuery = query;
    query.readers++;
    const snapshot = await query.promise;
    if (this.#modelTextureAbort.signal.aborted)
      throw new ProjectError(
        'WORKSPACE_CLOSED',
        'Workspace closed during snapshot query.',
      );
    if (query.readers === 1) {
      // snapshot() already detached runtime from the live owner. Once this
      // in-flight query is cleared, its sole waiter owns that copy exclusively.
      // Other metadata still needs detachment (for example command descriptors).
      const { runtime, ...metadata } = snapshot;
      return { ...structuredClone(metadata), runtime };
    }
    return structuredClone(snapshot);
  }

  /** Owner-side projection; Git annotations are from the last completed query. */
  snapshot(): WorkspaceSnapshot {
    return { ...this.#metadataSnapshot(), runtime: structuredClone(this.#runtime) };
  }

  /** Detached runtime-only state; no authoring or Git projection. */
  runtimeSnapshot(): WorkspaceSnapshot['runtime'] {
    return structuredClone(this.#runtime);
  }

  /** Fresh authoring query without traversing the separately published runtime. */
  async queryMetadata(): Promise<WorkspaceMetadataSnapshot> {
    const query = this.#metadataQuery ?? this.#gitStatus.refresh()
      .then(() => this.#metadataSnapshot())
      .finally(() => { this.#metadataQuery = undefined; });
    this.#metadataQuery = query;
    const metadata = await query;
    if (this.#modelTextureAbort.signal.aborted)
      throw new ProjectError('WORKSPACE_CLOSED', 'Workspace closed during metadata query.');
    return structuredClone(metadata);
  }

  #metadataSnapshot(): WorkspaceMetadataSnapshot {
    this.#ensureReadableSources();
    const files = this.#listFiles();
    const manifest = readProjectManifest(
      join(this.#root, 'project.aigame.json'),
    );
    const assetManifest = JSON.parse(
      readFileSync(
        resolveWorkspacePath(this.#root, 'assets/asset-manifest.json'),
        'utf8',
      ),
    ) as { assets?: ProjectAsset[] };
    const inputManifest = JSON.parse(
      readFileSync(
        resolveWorkspacePath(this.#root, 'input/actions.json'),
        'utf8',
      ),
    ) as { actions?: Array<{ id: string; bindings: string[] }> };
    const audioBusPath = resolveWorkspacePath(this.#root, 'audio/buses.json');
    const audioBuses = existsSync(audioBusPath)
      ? ((
          JSON.parse(readFileSync(audioBusPath, 'utf8')) as {
            buses?: Array<{ id: string; volume: number; muted: boolean }>;
          }
        ).buses ?? [])
      : [];
    const selection = inspectGameRuntimeSelection(this.#root);
    const entryComponents = selection.scene && !sameRuntimeSource(this.#root, manifest.entry.scene, selection.scene)
      ? projectComponents(this.#root) : undefined;
    return {
      root: this.#root,
      files,
      testRuns: this.#testReports.latest(
        files.filter((file) => file.kind === 'test').map((file) => file.path),
      ),
      entryScene: manifest.entry.scene,
      scenes: this.#authoring.listScenes(),
      activeScene: manifest.entry.scene,
      capabilities: capabilitiesForProject(
        this.#root,
        manifest.capabilities,
        this.#capabilityReferences,
        {selection, components: entryComponents},
      ) as unknown as Array<Record<string, unknown>>,
      assets: structuredClone(assetManifest.assets ?? []),
      inputActions: structuredClone(inputManifest.actions ?? []),
      audioBuses: structuredClone(audioBuses),
      history: this.#transactions.historySummary(),
      commands: [...STUDIO_COMMANDS],
    };
  }

  readSceneResourceContext(path: unknown, isCurrent: () => boolean = () => true) {
    return this.#sceneResourceContext.read(this.#root, path, () => !this.lifetimeSignal.aborted && isCurrent());
  }

  /** Desktop document read: large typed sources use the bounded authoring owner.
   * Synchronous/internal ordinary text contracts and their limits stay unchanged. */
  async readDocumentText(relativePath: string) {
    try { return this.readText(relativePath); }
    catch (error) {
      if (!(error instanceof ProjectError) || error.code !== 'WORKSPACE_FILE_NOT_TEXT' ||
        !/^(models\/.+\.model|animations\/.+\.animation)\.json$/u.test(relativePath)) throw error;
    }
    const { startAuthoringDocumentRead } = await import('../model/model-import-preview-executor.ts');
    const signal = this.#modelTextureAbort.signal;
    signal.throwIfAborted();
    const result = await startAuthoringDocumentRead({ kind: 'authoring-document-read', requestId: randomUUID(), projectRoot: this.#root, path: relativePath }, { signal }).result;
    signal.throwIfAborted();
    await verifyModelQueryReceipt(this.#root, [{ path: relativePath, sha256: result.hash, bytes: Buffer.byteLength(result.source) }], signal);
    return { path: result.path, source: result.source, hash: result.hash };
  }

  readText(relativePath: string): {
    path: string;
    source: string;
    hash: string;
  } {
    this.#ensureReadableSources();
    const path = resolveWorkspacePath(this.#root, relativePath);
    assertWorkspaceFilePaths(this.#root, [relativePath]);
    const stats = statSync(path);
    const relative = this.#relative(path);
    const limit =
      relative.startsWith('models/') && relative.endsWith('.model.json')
        ? MODEL_LIMITS.sourceBytes
        : MAX_TEXT_BYTES;
    if (!stats.isFile() || stats.size > limit) {
      throw new ProjectError(
        'WORKSPACE_FILE_NOT_TEXT',
        `文件不存在、不是普通文件或超过 ${limit} 字节读取上限。`,
      );
    }
    const source = readFileSync(path, 'utf8');
    return { path: this.#relative(path), source, hash: hash(source) };
  }

  /** Same trusted toolchain, different isolated project; caller owns disposal. */
  createPreviewRegistry(projectRoot: string) {
    const identity = (path: string) =>
      process.platform === 'win32'
        ? realpathSync(path).toLowerCase()
        : realpathSync(path);
    if (identity(projectRoot) === identity(this.#root))
      throw new ProjectError(
        'CHANGESET_PREVIEW_ROOT_INVALID',
        'Preview requires an isolated project copy.',
      );
    const registry = new StudioCommandRegistry(
      {
        ...this.#options,
        projectRoot,
        kernelCliPath: this.#kernelCliPath,
        playerExecutablePath: this.#modelInspectorPath,
        modelInputProjectRoot: this.#modelInputProjectRoot,
      },
      'memory',
    );
    registry.#modelCandidateScratchRoot = dirname(projectRoot);
    return registry;
  }
  async readChangeSetFileReview(
    input: import('../contracts/commands/changesets.ts').ChangeSetFileReviewInput,
    options: { signal?: AbortSignal } = {},
  ) {
    const { parseChangeSetFileReviewInput } = await workspaceAsyncCostPhase('review-input-module-load', () => import('./changesets/file-review-input.ts'));
    const { startChangeSetFileReviewWorker } = await workspaceAsyncCostPhase('review-worker-module-load', () => import('./changesets/preview-executor.ts'));
    const review = parseChangeSetFileReviewInput(input);
    const signal = options.signal ? AbortSignal.any([options.signal, this.#modelTextureAbort.signal]) : this.#modelTextureAbort.signal;
    signal.throwIfAborted();
    const result = await workspaceAsyncCostPhase('review-worker-request', () => startChangeSetFileReviewWorker({
      kind: 'changeset-file-review', requestId: randomUUID(), projectRoot: this.#root,
      kernelCliPath: this.#kernelCliPath, inspectorExecutable: this.#modelInspectorPath, review,
    }, { signal }).result);
    signal.throwIfAborted();
    return result.review;
  }

  async readChangeSetResourceReview(
    input: import('../contracts/commands/changesets.ts').ChangeSetFileReviewInput,
    options: { signal?: AbortSignal } = {},
  ): Promise<import('../contracts/changeset-resource-review.ts').ChangeSetResourceReview> {
    const {parseChangeSetFileReviewInput}=await import('./changesets/file-review-input.ts');
    const review=parseChangeSetFileReviewInput(input);
    const signal=options.signal ? AbortSignal.any([options.signal,this.#modelTextureAbort.signal]) : this.#modelTextureAbort.signal;
    signal.throwIfAborted();
    const mime=changeSetResourceMime(review.path);
    if(!mime)throw new ProjectError('CHANGESET_REVIEW_BINARY','No supported resource decoder for this path.');
    const {startChangeSetResourceBytesWorker}=await import('./changesets/preview-executor.ts');
    const {review:bytes}=await startChangeSetResourceBytesWorker({kind:'changeset-resource-bytes',requestId:randomUUID(),projectRoot:this.#root,kernelCliPath:this.#kernelCliPath,inspectorExecutable:this.#modelInspectorPath,review},{signal}).result;
    const {inspectBinaryReview}=await import('./binary-review-inspection.ts');
    const sourceModel=isImportedModelSourceReviewPath(review.path) ? await this.readChangeSetResourceModelReview(review,{signal}) : null;
    const inspect=async(side:typeof bytes.before|typeof bytes.after)=>{
      if(sourceModel){
        const prepared=sourceModel[side.side];
        if(prepared.fileHash!==side.fileHash || (side.bytes===null)!==(prepared.model===null))
          throw new ProjectError('CHANGESET_REVIEW_STALE','Source model and exact bytes disagree.');
        const model=prepared.model;
        return {...side,inspection:model ? {kind:'static-glb' as const,admission:'authoring-source' as const,parts:model.draw.geometry.meshes.length,triangles:model.draw.geometry.triangleCount,images:model.images.length,gpuRendered:false as const} : null};
      }
      return {...side,inspection:side.bytes===null ? null : await inspectBinaryReview(review.path,Buffer.from(side.bytes),this.#modelInspectorPath,signal)};
    };
    // Native decoders are directly owned by this request, never orphaned by
    // terminating the byte-reading worker. Each awaits its process close.
    const before=await inspect(bytes.before),after=await inspect(bytes.after);
    signal.throwIfAborted();
    const {StudioChangeSetService}=await import('./changesets/index.ts');
    const current=new StudioChangeSetService({projectRoot:this.#root,kernelCliPath:this.#kernelCliPath,registry:this}).read(review.id);
    if(current.proposalHash!==review.proposalHash)throw new ProjectError('CHANGESET_REVIEW_STALE','Proposal changed while inspecting resource evidence.');
    return {...review,mime,before,after};
  }

  async readChangeSetResourceModelReview(
    input: import('../contracts/commands/changesets.ts').ChangeSetFileReviewInput,
    options: { signal?: AbortSignal } = {},
  ) {
    const { parseChangeSetFileReviewInput } = await import('./changesets/file-review-input.ts');
    const review = parseChangeSetFileReviewInput(input);
    if (changeSetResourceMime(review.path) !== 'model/gltf-binary')
      throw new ProjectError('CHANGESET_REVIEW_BINARY', 'Model shape review requires static GLB.');
    const signal = options.signal ? AbortSignal.any([options.signal, this.#modelTextureAbort.signal]) : this.#modelTextureAbort.signal;
    const { StudioChangeSetService } = await import('./changesets/index.ts');
    const changes = new StudioChangeSetService({ projectRoot: this.#root, kernelCliPath: this.#kernelCliPath, registry: this });
    const current = () => {
      signal.throwIfAborted();
      if (changes.read(review.id).proposalHash !== review.proposalHash)
        throw new ProjectError('CHANGESET_REVIEW_STALE', 'Proposal changed while preparing model review.');
    };
    current();
    const { startChangeSetResourceModelImagesWorker, startChangeSetResourceModelGeometryWorker } = await import('./changesets/preview-executor.ts');
    const worker = { requestId: randomUUID(), projectRoot: this.#root, kernelCliPath: this.#kernelCliPath, inspectorExecutable: this.#modelInspectorPath, review };
    const extracted = (await startChangeSetResourceModelImagesWorker({ ...worker, kind: 'changeset-resource-model-images' }, { signal }).result).review;
    current();
    const { inspectBinaryReview } = await import('./binary-review-inspection.ts');
    const evidence: import('./changesets/resource-model-review.ts').ModelReviewImageEvidencePair = { before: [], after: [] };
    const inspections = new Map<string, Extract<import('../contracts/changeset-resource-review.ts').ChangeSetResourceInspection, {kind: 'static-glb'}>>();
    const authoringSource = isImportedModelSourceReviewPath(review.path);
    for (const side of ['before', 'after'] as const) {
      const value = extracted[side];
      if (!value.bytes) continue;
      if (!authoringSource) {
        const inspection = await inspectBinaryReview(review.path, Buffer.from(value.bytes), this.#modelInspectorPath, signal);
        current();
        if (inspection.kind !== 'static-glb' || inspection.images !== value.logicalImageCount)
          throw new ProjectError('CHANGESET_REVIEW_BINARY', 'Native model inspection disagrees with the exact image table.');
        inspections.set(side, inspection);
      }
      for (const image of value.images) {
        const decoded = await inspectBinaryReview(image.mimeType === 'image/png' ? 'embedded.png' : 'embedded.jpg', Buffer.from(image.bytes), this.#modelInspectorPath, signal);
        current();
        if (decoded.kind !== 'model-image' || decoded.sha256 !== image.sha256 || decoded.mimeType !== image.mimeType)
          throw new ProjectError('CHANGESET_REVIEW_STALE', 'Native image inspection does not match the extracted content.');
        evidence[side].push(decoded);
      }
    }
    const result = (await startChangeSetResourceModelGeometryWorker({ ...worker, kind: 'changeset-resource-model-geometry', evidence }, { signal }).result).review;
    current();
    for (const side of ['before', 'after'] as const) {
      const model = result[side].model, native = inspections.get(side);
      if (result[side].fileHash !== extracted[side].fileHash || (model === null)!==(extracted[side].bytes===null) || (!authoringSource && (model === null ? native !== undefined : !native || model.draw.geometry.triangleCount !== native.triangles || model.draw.geometry.meshes.length !== native.parts)))
        throw new ProjectError('CHANGESET_REVIEW_STALE', 'Prepared geometry disagrees with native proposal inspection.');
    }
    return result;
  }

  async prepareChangeSetApproval(
    changeId: string,
    expectedProposalHash: string,
    selectedOperationIds?: string[],
    options: { signal?: AbortSignal; onProgress?: (phase: 'reading' | 'building') => void } = {},
  ) {
    const signal = options.signal
      ? AbortSignal.any([options.signal, this.#modelTextureAbort.signal])
      : this.#modelTextureAbort.signal;
    signal.throwIfAborted();
    const { startChangeSetApprovalWorker } = await import('./changesets/preview-executor.ts');
    signal.throwIfAborted();
    const result = await startChangeSetApprovalWorker({
      kind: 'changeset-approval', requestId: randomUUID(), projectRoot: this.#root,
      kernelCliPath: this.#kernelCliPath, inspectorExecutable: this.#modelInspectorPath,
      changeId, expectedProposalHash, selectedOperationIds,
    }, { signal, onProgress: options.onProgress, uiFontPath: this.#options.uiFontPath }).result;
    signal.throwIfAborted();
    return result.prepared;
  }

  async prepareAnimationApproval(
    changeId: string,
    expectedProposalHash: string,
    selectedOperationIds?: string[],
    options: { signal?: AbortSignal } = {},
  ) {
    const signal = options.signal
      ? AbortSignal.any([options.signal, this.#modelTextureAbort.signal])
      : this.#modelTextureAbort.signal;
    const result = await startAnimationApproval(
      {
        kind: 'animation-approval',
        requestId: randomUUID(),
        projectRoot: this.#root,
        kernelCliPath: this.#kernelCliPath,
        inspectorExecutable: this.#modelInspectorPath,
        changeId,
        expectedProposalHash,
        selectedOperationIds,
      },
      { signal },
    ).result;
    signal.throwIfAborted();
    return result.prepared;
  }
  async prepareChangeSetProposal(
    proposal: Parameters<
      import('./changesets/index.ts').StudioChangeSetService['propose']
    >[0],
    options: { signal?: AbortSignal; inverse?: boolean } = {},
  ) {
    assertChangeSetProposalBudget(proposal);
    const signal = options.signal
      ? AbortSignal.any([options.signal, this.#modelTextureAbort.signal])
      : this.#modelTextureAbort.signal;
    const result = await startChangeSetPreview(
      {
        kind: 'changeset-preview',
        inverse: options.inverse ?? false,
        requestId: randomUUID(),
        projectRoot: this.#root,
        kernelCliPath: this.#kernelCliPath,
        inspectorExecutable: this.#modelInspectorPath,
        proposal: structuredClone(proposal),
      },
      { signal },
    ).result;
    signal.throwIfAborted();
    return result.proposal;
  }

  async readImportedModelPreview(
    importId: string,
    expectedDescriptorHash: string,
    options: {
      signal?: AbortSignal;
      onProgress?: (phase: 'reading' | 'building') => void;
    } = {},
  ) {
    this.#ensureReadableSources();
    return await startImportedPreview(
      {
        projectRoot: this.#root,
        importId,
        expectedDescriptorHash,
        inspectorExecutable: this.#modelInspectorPath,
      },
      {
        signal: options.signal
          ? AbortSignal.any([options.signal, this.#modelTextureAbort.signal])
          : this.#modelTextureAbort.signal,
        onProgress: options.onProgress,
      },
    ).result;
  }
  async previewImportedReimport(
    requestId: string,
    source: Record<string, unknown> & {
      importId: string;
      expectedDescriptorHash: string;
    },
    options: {
      signal?: AbortSignal;
      onProgress?: (phase: 'reading' | 'building') => void;
    } = {},
  ) {
    this.#ensureReadableSources();
    return await startImportedReimport(
      {
        kind: 'reimport',
        requestId,
        source,
        projectRoot: this.#root,
        inspectorExecutable: this.#modelInspectorPath,
        inputProjectRoot: this.#modelInputProjectRoot,
      },
      {
        signal: options.signal
          ? AbortSignal.any([options.signal, this.#modelTextureAbort.signal])
          : this.#modelTextureAbort.signal,
        onProgress: options.onProgress,
      },
    ).result;
  }
  async inspectImportedModel(
    requestId: string,
    source: Record<string, unknown>,
    options: {
      signal?: AbortSignal;
      onProgress?: (phase: 'reading' | 'building') => void;
    } = {},
  ) {
    this.#ensureReadableSources();
    return await startImportedInspection(
      {
        kind: 'inspect',
        requestId,
        source,
        projectRoot: this.#root,
        inspectorExecutable: this.#modelInspectorPath,
      },
      {
        signal: options.signal
          ? AbortSignal.any([options.signal, this.#modelTextureAbort.signal])
          : this.#modelTextureAbort.signal,
        onProgress: options.onProgress,
      },
    ).result;
  }
  /** Host-only file selection; this is deliberately not a public command. */
  async inspectSelectedModel(
    requestId: string,
    selectedFile: string,
    identity: {
      importId: string;
      modelId: string;
      resourceId: string;
      missingNormals?: 'reject' | 'generate-flat';
      objSettings?: { metersPerUnit: number; upAxis: 'Y' | 'Z' };
      materialPolicy?: 'strict' | 'base-color-only';
    },
    options: {
      signal?: AbortSignal;
      onProgress?: (phase: 'reading' | 'building') => void;
    } = {},
  ) {
    return await startStagedImportInspection(
      {
        ...identity,
        kind: 'staged-inspect',
        requestId,
        selectedFile,
        projectRoot: this.#modelInputProjectRoot,
        inspectorExecutable: this.#modelInspectorPath,
      },
      {
        signal: options.signal
          ? AbortSignal.any([options.signal, this.#modelTextureAbort.signal])
          : this.#modelTextureAbort.signal,
        onProgress: options.onProgress,
      },
    ).result;
  }
  async readAnimationResourcePreview(
    input: Omit<
      AnimationResourcePreviewInput,
      'projectRoot' | 'inspectorExecutable' | 'uiFontPath' | 'kind'
    >,
    options: {
      signal?: AbortSignal;
      onProgress?: (phase: 'reading' | 'building') => void;
    } = {},
  ) {
    this.#ensureReadableSources();
    const signal = options.signal
      ? AbortSignal.any([options.signal, this.#modelTextureAbort.signal])
      : this.#modelTextureAbort.signal;
    const result = await startAnimationResourcePreview(
      {
        ...input,
        kind: 'animation-resource-preview',
        projectRoot: this.#root,
        inspectorExecutable: this.#modelInspectorPath,
        uiFontPath: this.#options.uiFontPath,
      },
      { ...options, signal },
    ).result;
    await verifyModelQueryReceipt(this.#root, result.guards, signal);
    signal.throwIfAborted();
    return result;
  }
  async readModelResourcePreview(
    requestId: string,
    resourceId: string,
    expectedArtifactHash: string,
    options: {
      signal?: AbortSignal;
      onProgress?: (phase: 'reading' | 'building') => void;
    } = {},
  ) {
    this.#ensureReadableSources();
    return await startModelResourcePreview(
      {
        kind: 'resource-preview',
        requestId,
        resourceId,
        expectedArtifactHash,
        projectRoot: this.#root,
        inspectorExecutable: this.#modelInspectorPath,
      },
      {
        signal: options.signal
          ? AbortSignal.any([options.signal, this.#modelTextureAbort.signal])
          : this.#modelTextureAbort.signal,
        onProgress: options.onProgress,
      },
    ).result;
  }
  async readModelTexturePreview(resourceId: string, expectedSha256: string) {
    if (this.#modelTextureRequests >= 16)
      throw new ProjectError(
        'MODEL_TEXTURE_PREVIEW_BUSY',
        '贴图检查队列已满，请稍后重试。',
      );
    this.#modelTextureRequests++;
    const job = this.#modelTextureTail
      .catch(() => {})
      .then(() => {
        this.#ensureReadableSources();
        return new ModelResourceService(
          this.#root,
          this.#modelInspectorPath,
        ).previewTexture(
          resourceId,
          expectedSha256,
          this.#modelTextureAbort.signal,
        );
      });
    this.#modelTextureTail = job;
    try {
      return await job;
    } finally {
      this.#modelTextureRequests--;
    }
  }

  readAssetPreview(relativePath: string): { path: string; dataUrl: string } {
    this.#ensureReadableSources();
    const localRuntimeObservation = relativePath.startsWith(
      '.aigame/local/runtime-observations/',
    );
    const path = resolveWorkspacePath(
      this.#root,
      relativePath,
      localRuntimeObservation,
    );
    const stats = statSync(path);
    if (!stats.isFile() || stats.size > 8 * 1024 * 1024) {
      throw new ProjectError(
        'WORKSPACE_ASSET_PREVIEW_UNAVAILABLE',
        '资源不存在或超过 8 MiB 预览上限。',
      );
    }
    const mime = mimeFor(path);
    if (
      !mime.startsWith('image/') &&
      !mime.startsWith('audio/') &&
      mime !== 'model/obj'
    ) {
      throw new ProjectError(
        'WORKSPACE_ASSET_PREVIEW_UNSUPPORTED',
        '当前只支持图片、音频和 Wavefront OBJ 资源预览。',
      );
    }
    return {
      path: this.#relative(path),
      dataUrl: `data:${mime};base64,${readFileSync(path).toString('base64')}`,
    };
  }

  importAsset(sourcePath: string): Extract<WorkspaceCommandResult, { refresh: 'authoring' }> {
    const source = resolve(sourcePath);
    const stats = statSync(source);
    if (!stats.isFile() || stats.size > 32 * 1024 * 1024) {
      throw new ProjectError(
        'WORKSPACE_ASSET_IMPORT_INVALID',
        '资源必须是小于 32 MiB 的普通文件。',
      );
    }
    const originalName = basename(source);
    const safeName = originalName.replace(/[^a-zA-Z0-9._-]+/gu, '-');
    if (!safeName || safeName === '.' || safeName === '..') {
      throw new ProjectError(
        'WORKSPACE_ASSET_NAME_INVALID',
        '资源文件名无效。',
      );
    }
    const manifestPath = 'assets/asset-manifest.json';
    const manifestSource = this.readText(manifestPath).source;
    const manifest = JSON.parse(manifestSource) as {
      assets: ImportedAssetRegistration[];
    };
    const bytes = readFileSync(source);
    const namespace = localProjectNamespace(
      readProjectManifest(join(this.#root, 'project.aigame.json')).id,
    );
    const { id, path: target, index } = importedAssetTarget(
      this.#root, namespace, originalName, safeName, manifest.assets,
    );
    const asset = {
      id,
      path: target,
      kind: mimeFor(safeName).startsWith('image/')
        ? 'image'
        : mimeFor(safeName).startsWith('audio/')
          ? 'audio'
          : 'binary',
      mime: mimeFor(safeName),
      bytes: stats.size,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      source: { type: 'import', originalName },
      status: 'ready',
    };
    if (index >= 0) manifest.assets[index] = asset;
    else manifest.assets.push(asset);
    const nextManifest = `${JSON.stringify(manifest, null, 2)}\n`;
    const existing = index >= 0 && existsSync(resolveWorkspacePath(this.#root, target))
      ? readFileSync(resolveWorkspacePath(this.#root, target)).toString(
          'base64',
        )
      : null;
    this.#transactions.commit(
      `导入资源 ${id}`,
      [
        { path: target, content: existing, encoding: 'base64' },
        { path: manifestPath, content: manifestSource },
      ],
      [
        { path: target, content: bytes.toString('base64'), encoding: 'base64' },
        { path: manifestPath, content: nextManifest },
      ],
    );
    return {
      command: 'asset.import',
      refresh: 'authoring',
      changed: true,
      message: `已导入 ${originalName}`,
      data: asset,
      snapshot: this.snapshot(),
    };
  }

  queueRuntimeInput(
    input: unknown = {},
    expected?: { projectRoot: string; sessionId: string; generation: number },
  ): {
    tick: number;
    action: string;
    value: number;
    source: 'keyboard' | 'pointer' | 'gamepad' | 'replay' | 'automation';
    auditId?: string;
    inputSequence?: number;
  } {
    const runtime = this.#nativeFor('runtime.input')!;
    if (
      expected &&
      (resolve(expected.projectRoot) !== this.#root ||
        !runtime.ownsInputSession(expected.sessionId, expected.generation))
    )
      throw new ProjectError(
        'WORKSPACE_RUNTIME_INPUT_STALE',
        '输入所属运行会话已切换。',
      );
    return runtime.queueInput(object(input, '运行时输入'));
  }

  /** Admit input in its actual runtime owner, not against a cached main Tick. */
  async queueRuntimeInputAsync(
    input: unknown = {},
    expected?: { projectRoot: string; sessionId: string; generation: number },
  ) {
    if (expected && resolve(expected.projectRoot) !== this.#root)
      throw new ProjectError('WORKSPACE_RUNTIME_INPUT_STALE', '输入所属项目已切换。');
    const runtime = this.#nativeFor('runtime.input')!;
    if (runtime instanceof NativeRuntimeOwnerHost)
      return runtime.queueInputAsync(object(input, '运行时输入'), expected);
    if(expected&&!runtime.ownsInputSession(expected.sessionId,expected.generation))
      throw new ProjectError('WORKSPACE_RUNTIME_INPUT_STALE','输入所属运行会话已切换。');
    return runtime.queueInputAsync(object(input,'运行时输入'));
  }

  /** Read/control only the owned native world, without constructing a workspace snapshot. */
  async executeNativeLive(name: string, input: unknown = {}): Promise<unknown> {
    if (!NATIVE_LIVE_TOOLS.has(name))
      throw new ProjectError(
        'RUNTIME_BRIDGE_TOOL_UNSUPPORTED',
        'Unsupported live command.',
      );
    if ((NATIVE_PREVIEW_COMMANDS as readonly string[]).includes(name)) return this.#nativePreviewCommand(name, object(input, '命令参数'));
    if ((PLAYER_DIAGNOSTIC_COMMANDS as readonly string[]).includes(name)) return this.#playerDiagnosticCommand(name, object(input, '命令参数'));
    const native = this.#nativeFor(name);
    if (!native)
      throw new ProjectError(
        'RUNTIME_BRIDGE_BACKEND_UNSUPPORTED',
        'Live bridge requires the native backend.',
      );
    const args = object(input, '命令参数');
    if (name === 'runtime.connection.describe') {
      if (Object.keys(args).length)
        throw new ProjectError(
          'RUNTIME_CONNECTION_ARGUMENT',
          'Connection description takes no arguments.',
        );
      const state = native instanceof NativeRuntimeOwnerHost ? await native.readSummary() : native.summary();
      return {
        status: state.status,
        sessionId: state.sessionId ?? null,
        backend: state.backend,
        generation: state.generation,
        tick: state.tick,
        sequence: state.sequence,
      };
    }
    return this.#executeNativeOwner(
      name === 'runtime.run' ? 'runtime.start' : name,
      args,
    );
  }
  /** UI interaction must not enumerate or serialize the workspace per event. */
  async nativeUiResource(token: string, id: string) {
    if(this.#uiAuthoring?.owns(token))return this.#uiAuthoring.resource(token,id);
    const native = this.#nativeFor('runtime.ui.current');
    if (!native)
      throw new ProjectError('NATIVE_UI_BACKEND_UNSUPPORTED', 'Native UI requires a native runtime project.');
    return native.ui2Resource(token, id);
  }

  async nativeUiFontVerification(token: string, id: string) {
    if(this.#uiAuthoring?.owns(token))return this.#uiAuthoring.font(token,id);
    const native = this.#nativeFor('runtime.ui.current');
    if (!native)
      throw new ProjectError('NATIVE_UI_BACKEND_UNSUPPORTED', 'Native UI requires a native runtime project.');
    return native.ui2VerifyFont(token, id);
  }

  async executeNativeUi(
    command: string,
    input: unknown = {},
  ): Promise<unknown> {
    if(command.startsWith('authoring.ui.')) {
      if(this.lifetimeSignal.aborted)throw new ProjectError('WORKSPACE_CLOSED','工作区已关闭。');
      this.#ensureReadableSources();
      this.#uiAuthoring ??= new NativeUiAuthoringService(this.#root,
        join(dirname(this.#options.worldRuntimePath ?? this.#kernelCliPath),process.platform==='win32'?'ui-runtime-v2.exe':'ui-runtime-v2'),
        {imageInspectorExecutable:this.#modelInspectorPath,uiFontPath:this.#options.uiFontPath},this.lifetimeSignal,
        (value,signal)=>this.#uiAuthoringDelivery?.push(value,signal));
      return this.#uiAuthoring.execute(command,input);
    }
    if (!(NATIVE_UI_COMMANDS as readonly string[]).includes(command))
      throw new ProjectError(
        'NATIVE_UI_COMMAND_ARGUMENT',
        'Expected a native UI command.',
      );
    const native = this.#nativeFor(command);
    if (!native)
      throw new ProjectError(
        'NATIVE_UI_BACKEND_UNSUPPORTED',
        'Native UI requires a native runtime project.',
      );
    return native.execute(command, object(input, '命令参数'));
  }

  async executeAsync(
    command: string,
    input: unknown = {},
    options: { signal?: AbortSignal; onObservationProgress?: (message: string) => void } = {},
  ): Promise<WorkspaceCommandResult> {
    if (this.lifetimeSignal.aborted)
      throw new ProjectError('WORKSPACE_CLOSED', '工作区已关闭。');
    options.signal?.throwIfAborted();
    const result = await this.#executeAsyncReceipt(command, input, options);
    if (this.lifetimeSignal.aborted)
      throw new ProjectError('WORKSPACE_CLOSED', '工作区已关闭。');
    options.signal?.throwIfAborted();
    if (result.refresh === 'authoring') {
      const snapshot = await this.querySnapshot();
      options.signal?.throwIfAborted();
      return { ...result, snapshot };
    }
    if (result.refresh === 'runtime')
      return { ...result, runtime: this.runtimeSnapshot() };
    return result;
  }

  async #executeAsyncReceipt(
    command: string,
    input: unknown = {},
    options: {
      signal?: AbortSignal;
      onObservationProgress?: (message: string) => void;
    } = {},
  ): Promise<WorkspaceCommandReceipt> {
    if ((NATIVE_PREVIEW_COMMANDS as readonly string[]).includes(command)) {
      const data = await this.#nativePreviewCommand(command, object(input, '命令参数'));
      return { command, changed: false, data, message: '已执行原生游戏预览命令。', refresh: 'none' };
    }
    if ((PLAYER_DIAGNOSTIC_COMMANDS as readonly string[]).includes(command)) {
      const data = await this.#playerDiagnosticCommand(command, object(input, '命令参数'));
      return { command, changed: false, data, message: '已执行独立 Player 诊断命令。', refresh: 'none' };
    }
    if (SOURCE_CONTROL_READ_COMMANDS.has(command)) {
      this.#ensureReadableSources();
      const result = await this.#sourceControlReads.read(command, object(input, '命令参数'), options.signal);
      return command === 'source-control.status'
        ? { command, changed: false, ...result, refresh: 'files', files: (result.data as { files: WorkspaceFile[] }).files }
        : { command, changed: false, ...result, refresh: 'none' };
    }
    if (command === 'capability.test.run') {
      const args = object(input, '命令参数');
      if (Object.keys(args).some((key) => key !== 'id'))
        throw new ProjectError(
          'CAPABILITY_TEST_ARGUMENT',
          'Only an installed recipe ID is accepted.',
        );
      const id = stringValue(args.id, 'id');
      if (this.#nativeTestRunning)
        throw new ProjectError(
          'NATIVE_TEST_BUSY',
          'A native test is already running in this workspace.',
        );
      this.#nativeTestRunning = true;
      try {
        const signal = options.signal
          ? AbortSignal.any([this.lifetimeSignal, options.signal])
          : this.lifetimeSignal;
        signal.throwIfAborted();
        const { runInstalledCapabilityTest } = await import('../capabilities/installed-capability-test-runner.ts');
        signal.throwIfAborted();
        const result = await runInstalledCapabilityTest(
          id,
          this.#options.worldRuntimePath ??
            join(
              dirname(this.#kernelCliPath),
              process.platform === 'win32'
                ? 'game-runtime.exe'
                : 'game-runtime',
            ),
          signal,
        );
        const report = persistRuntimeTestReport(
          this.#root,
          `engine-tests/${id}`,
          result,
        );
        return {
          command,
          changed: false,
          message:
            result.status === 'completed'
              ? '引擎配方测试通过。'
              : '引擎配方测试失败。',
          data: {
            ...result,
            passed: result.status === 'completed',
            testRunId: report.testRunId,
            detailTool: {
              name: 'test.result',
              arguments: { id: report.testRunId },
            },
          },
          refresh: 'authoring',
        };
      } finally {
        this.#nativeTestRunning = false;
      }
    }
    if (command === 'test.run' || command === 'runtime.run_replay') this.#ensureReadableSources();
    if (command === 'test.run' && usesNativeRuntime(this.#root)) {
      if (this.#nativeTestRunning)
        throw new ProjectError(
          'NATIVE_TEST_BUSY',
          'A native project test is already running in this workspace.',
        );
      const args = object(input, '命令参数');
      if (Object.keys(args).some((key) => key !== 'test'))
        throw new ProjectError(
          'NATIVE_TEST_ARGUMENT',
          'Native tests accept only a test file; execution options belong in its versioned definition.',
        );
      const tests = this.#listFiles().filter((file) => file.kind === 'test');
      if (args.test === undefined && tests.length !== 1)
        throw new ProjectError(
          tests.length ? 'TEST_SELECTION_REQUIRED' : 'TEST_SUITE_EMPTY',
          'Select one native test definition.',
        );
      const file = stringValue(args.test ?? tests[0]?.path, 'test');
      this.#nativeTestRunning = true;
      try {
        const signal = options.signal
          ? AbortSignal.any([this.lifetimeSignal, options.signal])
          : this.lifetimeSignal;
        signal.throwIfAborted();
        const prepared = prepareNativeTestAdmission(this.#root, file);
        const { runNativeProjectTest } = await import('./runtime-project-test-service.ts');
        signal.throwIfAborted();
        assertNativeTestAdmissionCurrent(prepared);
        const data = await runNativeProjectTest(
          this.#root,
          this.#options.worldRuntimePath ??
            join(
              dirname(this.#kernelCliPath),
              process.platform === 'win32'
                ? 'game-runtime.exe'
                : 'game-runtime',
            ),
          file,
          signal,
          { imageInspectorExecutable: this.#modelInspectorPath, uiFontPath: this.#options.uiFontPath },
          prepared,
        );
        persistRuntimeTestReport(this.#root, file, data);
        return {
          command,
          changed: false,
          message:
            data.status === 'completed'
              ? '原生项目测试通过。'
              : '原生项目测试失败。',
          data,
          refresh: 'authoring',
        };
      } finally {
        this.#nativeTestRunning = false;
      }
    }
    if (command === 'runtime.run_replay' && usesNativeRuntime(this.#root)) {
      const args = object(input, '命令参数');
      if (Object.keys(args).some(key => key !== 'replay' && key !== 'inputLogId') || (args.replay === undefined) === (args.inputLogId === undefined))
        throw new ProjectError('NATIVE_REPLAY_ARGUMENT', 'Select one native replay source; parameters belong to its versioned definition.');
      if (this.#nativeTestRunning)
        throw new ProjectError('NATIVE_TEST_BUSY', 'A native test or replay is already running in this workspace.');
      this.#nativeTestRunning = true;
      try {
        const source = stringValue(args.inputLogId ?? args.replay, args.inputLogId === undefined ? 'replay' : 'inputLogId');
        const signal = options.signal ? AbortSignal.any([this.lifetimeSignal, options.signal]) : this.lifetimeSignal;
        signal.throwIfAborted();
        const compilerBackend = { imageInspectorExecutable: this.#modelInspectorPath, uiFontPath: this.#options.uiFontPath };
        const prepared = prepareNativeReplayAdmission(this.#root, source, compilerBackend);
        const { runNativeProjectReplay } = await import('./native-project-replay-service.ts');
        signal.throwIfAborted();
        assertNativeReplayAdmissionCurrent(this.#root, source, prepared, compilerBackend);
        const data = await runNativeProjectReplay(this.#root,
          this.#options.worldRuntimePath ?? join(dirname(this.#kernelCliPath), process.platform === 'win32' ? 'game-runtime.exe' : 'game-runtime'),
          source,
          signal,
          compilerBackend, prepared);
        return { command, changed: false, message: data.status === 'failed' ? '原生回放失败，请查看诊断。' : data.comparison === 'CHECKED' ? '原生回放哈希核对完成。' : '原生回放完成，尚未进行哈希核对。', data, refresh: 'authoring' };
      } finally { this.#nativeTestRunning = false; }
    }
    const native = this.#nativeFor(command);
    if (native) {
      const data = await this.#executeNativeOwner(command, object(input, '命令参数'));
      return {
        command,
        changed: false,
        message: '已执行原生运行命令。',
        data,
        refresh: 'runtime',
      };
    }
    this.#ensureReadableSources();
    if (historyCommands.has(command))
      historyCommands.validateInput(command, input);
    else if (animationQueries.has(command))
      animationQueries.validateInput(command, input);
    else if (modelJobCommands.has(command))
      modelJobCommands.validateInput(command, input);

    if (
      (ANIMATION_BACKGROUND_COMMANDS as readonly string[]).includes(command)
    ) {
      const signal = options.signal
        ? AbortSignal.any([options.signal, this.#modelTextureAbort.signal])
        : this.#modelTextureAbort.signal;
      const receipt = await startAnimationQuery(
        {
          kind: 'animation-query',
          requestId: randomUUID(),
          projectRoot: this.#root,
          command,
          input: object(input, '命令参数'),
        },
        {
          signal,
          onProgress: (phase) =>
            options.onObservationProgress?.(
              phase === 'reading'
                ? '准备读取动画依赖'
                : '计算动画误差与派生结果',
            ),
        },
      ).result;
      await verifyModelQueryReceipt(this.#root, receipt.guards, signal);
      return {
        command,
        changed: false,
        message: '动画后台计算完成，依赖修订已校验。',
        data: receipt.data,
        refresh: 'none',
      };
    }
    if (
      command === 'animation.import.inspect' ||
      command === 'animation.import.preview_reimport'
    ) {
      const signal = options.signal
        ? AbortSignal.any([options.signal, this.#modelTextureAbort.signal])
        : this.#modelTextureAbort.signal;
      const receipt = await startAnimationImportInspection(
        {
          kind: 'animation-inspect',
          mode:
            command === 'animation.import.preview_reimport'
              ? 'reimport'
              : 'inspect',
          requestId: randomUUID(),
          projectRoot: this.#root,
          inspectorExecutable: this.#modelInspectorPath,
          source: object(input, '命令参数'),
        },
        {
          signal,
          onProgress: (phase) =>
            options.onObservationProgress?.(
              phase === 'reading'
                ? '读取动画导入源'
                : '构建骨架、蒙皮和模型候选',
            ),
        },
      ).result;
      await verifyModelQueryReceipt(this.#root, receipt.guards, signal);
      return {
        command,
        changed: false,
        message: '已在后台检查动画导入候选，尚未写入。',
        data: receipt.data,
        refresh: 'none',
      };
    }
    if (command === 'model.observe') {
      const args = object(input, '命令参数');
      if (
        Object.keys(args).some(
          (key) =>
            ![
              'path',
              'expectedSourceHash',
              'views',
              'previewSettingsHash',
              'lighting',
              'focus',
              'diagnostic',
            ].includes(key),
        ) ||
        typeof args.path !== 'string' ||
        typeof args.expectedSourceHash !== 'string' ||
        !/^[a-f0-9]{64}$/.test(args.expectedSourceHash)
      )
        throw new ProjectError(
          'MODEL_OBSERVATION_ARGUMENT',
          'Expected model path and exact source hash.',
        );
      const previewSettingsHash = modelPreviewSettingsHash(
        args.previewSettingsHash,
        args,
      );
      const signal = options.signal
        ? AbortSignal.any([options.signal, this.#modelTextureAbort.signal])
        : this.#modelTextureAbort.signal;
      const prepared = await startModelObservationPrepare(
        {
          kind: 'observation-prepare',
          requestId: randomUUID(),
          projectRoot: this.#root,
          inspectorExecutable: this.#modelInspectorPath,
          path: args.path,
          expectedSourceHash: args.expectedSourceHash,
          ...(previewSettingsHash
            ? { previewSettingsHash }
            : { views: modelObservationSelection(args.views) }),
          lighting: modelObservationLighting(args.lighting),
          focus: modelObservationFocus(args.focus),
          diagnostic: modelObservationDiagnostic(args.diagnostic),
        },
        {
          signal,
          onProgress: (phase) =>
            options.onObservationProgress?.(
              phase === 'reading' ? '读取模型源数据' : '构建观察几何',
            ),
        },
      ).result;
      const data = await captureModelObservation({
        executable: this.#modelInspectorPath,
        glb: Buffer.from(prepared.glb),
        views: prepared.views,
        signal,
        onProgress: ({ view }) =>
          options.onObservationProgress?.(`渲染模型视角：${view}`),
        verifyCurrent: () =>
          verifyModelQueryReceipt(this.#root, prepared.guards, signal),
      });
      options.onObservationProgress?.('模型图像及源版本校验完成');
      return {
        command,
        changed: false,
        message: '已捕获与模型源版本绑定的所选视角图像。',
        data: {
          ...data,
          diagnostic: modelObservationDiagnostic(args.diagnostic) ?? null,
        },
        refresh: 'none',
      };
    }
    if (command !== 'model.resource.query') {
      if (process.platform === 'win32' && (STUDIO_MUTATING_COMMANDS.has(command) || historyCommands.has(command))) {
        return this.#sceneResourceContext.afterFileClose(() => {
          if (this.lifetimeSignal.aborted) throw new ProjectError('WORKSPACE_CLOSED', '工作区已关闭。');
          options.signal?.throwIfAborted();
          return this.#executeReceipt(command, input);
        });
      }
      return this.#executeReceipt(command, input);
    }
    const args = object(input, '命令参数');
    if (
      typeof args.path !== 'string' ||
      !args.path.endsWith('/model.import.json')
    )
      return this.#executeReceipt(command, input);
    if (Object.keys(args).length !== 2 || typeof args.resourceId !== 'string')
      throw new ProjectError(
        'MODEL_RESOURCE_QUERY_INVALID',
        'Expected path and resourceId.',
      );
    const receipt = await startModelResourceQuery(
      {
        kind: 'resource-query',
        projectRoot: this.#root,
        inspectorExecutable: this.#modelInspectorPath,
        requestId: randomUUID(),
        path: args.path,
        resourceId: args.resourceId,
      },
      { signal: this.#modelTextureAbort.signal },
    ).result;
    await verifyModelQueryReceipt(
      this.#root,
      receipt.guards,
      this.#modelTextureAbort.signal,
    );
    return {
      command,
      changed: false,
      message: '已校验模型资源状态和发布修订。',
      data: receipt.data,
      refresh: 'none',
    };
  }

  projectReferences(args: Record<string, unknown> = {}) {
    this.#ensureReadableSources();
    return this.#languageService.references({
      ...(args.id === undefined ? {} : { id: stringValue(args.id, 'id') }),
      ...(args.path === undefined ? {} : { path: stringValue(args.path, 'path') }),
    });
  }

  execute(command: string, input: unknown = {}): WorkspaceCommandResult {
    const result = this.#executeReceipt(command, input);
    if (result.refresh === 'authoring')
      return { ...result, snapshot: workspaceSyncCostPhase('registry-snapshot', () => this.snapshot()) };
    if (result.refresh === 'runtime')
      return { ...result, runtime: this.runtimeSnapshot() };
    return result;
  }

  #executeReceipt(command: string, input: unknown): WorkspaceCommandReceipt {
    const native = this.#nativeFor(command);
    if (native) {
      const data = native.sync(command, object(input, '命令参数'));
      return {
        command,
        changed: false,
        message: '已执行原生运行命令。',
        data,
        refresh: 'runtime',
      };
    }
    if (ASYNC_RUNTIME_COMMANDS.has(command))
      throw new ProjectError(
        'WORKSPACE_ASYNC_REQUIRED',
        'Runtime computation requires executeAsync.',
      );
    if (historyCommands.has(command))
      historyCommands.validateInput(command, input);
    else if (animationQueries.has(command))
      animationQueries.validateInput(command, input);
    else if (modelJobCommands.has(command))
      modelJobCommands.validateInput(command, input);

    if (STUDIO_MUTATING_COMMANDS.has(command) || historyCommands.has(command))
      return this.#withWorkspaceWrite(() => this.#execute(command, input));
    return this.#execute(command, input);
  }

  async #nativePreviewCommand(command: string, args: Record<string, unknown>) {
    if (this.lifetimeSignal.aborted) throw new ProjectError('WORKSPACE_CLOSED', 'Workspace is closed.');
    validatePreviewArguments(command, args);
    this.#nativePreview ??= new NativePreviewService({ projectRoot: this.#root, executable: this.#modelInspectorPath, uiFontPath: this.#options.uiFontPath, observation: readNativePreviewObservation() });
    if (command === 'player.preview.stop') this.#previewCancelled = true;
    if (command !== 'player.preview.start' && command !== 'player.preview.restart') return this.#nativePreview.execute(command,args);
    this.#ensureReadableSources();
    if (this.#previewTransition) throw new ProjectError('NATIVE_PREVIEW_BUSY', '游戏预览正在切换。');
    this.#previewTransition = true;
    this.#previewCancelled = false;
    try {
      const native = this.#nativeRuntime;
      if (native) {
        if (native instanceof NativeRuntimeOwnerHost) await native.dispose();
        else await native.stop();
        if (this.#nativeRuntime === native) this.#nativeRuntime = undefined;
        this.#runtime = { status:'stopped', backend:'game-runtime', generation:++this.#runtimeOwnerGeneration,
          sequence:0, tick:0, seed:0, durationMs:null, stateHash:null, diagnostics:[] };
        this.#publishRuntime();
      }
      if (this.lifetimeSignal.aborted) throw new ProjectError('WORKSPACE_CLOSED', 'Workspace is closed.');
      if (this.#previewCancelled) throw new ProjectError('NATIVE_PREVIEW_CANCELLED', '预览启动已取消。');
      return await this.#nativePreview.execute(command,args);
    } finally { this.#previewTransition = false; }
  }

  #playerDiagnosticCommand(command: string, args: Record<string, unknown>) {
    if (this.lifetimeSignal.aborted) throw new ProjectError('WORKSPACE_CLOSED', 'Workspace is closed.');
    if (command === 'player.diagnostics.start') this.#ensureReadableSources();
    this.#playerDiagnostics ??= new PlayerDiagnosticService({ projectRoot: this.#root, executable: this.#modelInspectorPath, uiFontPath: this.#options.uiFontPath });
    return this.#playerDiagnostics.execute(command, args);
  }
  animationSourceOwner(sessionId:unknown):()=>boolean {
    if(!this.#playerDiagnostics)throw new ProjectError('PLAYER_DIAGNOSTIC_SESSION_STALE','诊断会话已失效。');
    return this.#playerDiagnostics.animationSourceOwner(sessionId);
  }

  async #executeNativeOwner(command: string, args: Record<string, unknown>): Promise<unknown> {
    let native = this.#nativeFor(command)!;
    if (native instanceof NativeRuntimeOwnerHost && native.failed && command === 'runtime.stop') {
      if (Object.keys(args).length)
        throw new ProjectError('NATIVE_STUDIO_ARGUMENT_UNSUPPORTED', 'Stop does not accept arguments.');
      const generation = (native.summary().generation ?? this.#runtimeOwnerGeneration) + 1;
      await native.dispose();
      if (this.#nativeRuntime !== native || this.lifetimeSignal.aborted)
        throw new ProjectError('RUNTIME_SESSION_STALE', 'Runtime owner retirement was superseded.');
      this.#nativeRuntime = undefined;
      this.#runtimeOwnerGeneration = generation;
      this.#runtime = { status: 'stopped', backend: 'game-runtime', generation, sequence: 0,
        tick: 0, seed: 0, durationMs: null, stateHash: null, diagnostics: [] };
      this.#publishRuntime();
      return this.#runtime;
    }
    if (native instanceof NativeRuntimeOwnerHost && native.failed && command === 'runtime.restart') {
      const generation = (native.summary().generation ?? this.#runtimeOwnerGeneration) + 1;
      await native.dispose();
      if (this.#nativeRuntime !== native || this.lifetimeSignal.aborted)
        throw new ProjectError('RUNTIME_SESSION_STALE', 'Runtime owner replacement was superseded.');
      this.#nativeRuntime = undefined;
      this.#runtimeOwnerGeneration = generation;
      native = this.#nativeFor(command)!;
    }
    return native.execute(command, args);
  }

  #nativeFor(command: string): NativeStudioRuntime | NativeRuntimeOwnerHost | undefined {
    // SDK metadata discovery must not start, stop or select a live runtime.
    if (command === 'runtime.sdk.describe') return undefined;
    if (
      !command.startsWith('runtime.') &&
      !command.startsWith('debug.') &&
      command !== 'test.run'
    )
      return undefined;
    // Authoring writes do not acquire a live World. Keep the exclusive preview
    // owner check at the runtime boundary so saving before restart remains valid.
    if (this.#previewTransition || (this.#nativePreview && !this.#nativePreview.snapshot().processRetired))
      throw new ProjectError('NATIVE_PREVIEW_OWNS_GAME', '游戏正在原生预览窗口中运行，请使用游戏预览控制。');
    if (this.lifetimeSignal.aborted)
      throw new ProjectError(
        'WORKSPACE_CLOSED',
        '工作区已关闭，不能执行 Runtime 命令。',
      );
    if(NATIVE_DEBUG_UNAVAILABLE.includes(command))throw new ProjectError('NATIVE_STUDIO_COMMAND_UNSUPPORTED', command+' is not yet supported by the native runtime.');
    if (!this.#nativeRuntime || command === 'runtime.start' || command === 'runtime.restart' ||
        command === 'runtime.script_debug.start' || command === 'runtime.script_debug.load_progress' ||
        command === 'runtime.script_debug.load_world')
      this.#ensureReadableSources();
    if (!this.#nativeRuntime) {
      assertGameSdkProject(this.#root);
      const RuntimeOwner = this.#options.runtimeOwner === 'studio-runtime-owner/1' ? NativeRuntimeOwnerHost : NativeStudioRuntime;
      this.#nativeRuntime = new RuntimeOwner(
        this.#root,
        this.#options.worldRuntimePath ??
          join(
            dirname(this.#kernelCliPath),
            process.platform === 'win32' ? 'game-runtime.exe' : 'game-runtime',
          ),
        (runtime) => {
          if (this.lifetimeSignal.aborted) return;
          this.#runtime = runtime;
          this.#publishRuntime();
        },
        (value) => {
          if (!this.lifetimeSignal.aborted) this.#uiPublication?.push(value);
        },
        {
          imageInspectorExecutable: this.#modelInspectorPath,
          uiFontPath: this.#options.uiFontPath,
        },
        (value, signal) => {
          if(this.lifetimeSignal.aborted)throw new ProjectError('WORKSPACE_CLOSED', 'UI2 workspace closed.');
          return this.#uiDelivery2?.push(value, signal);
        },
        this.#options.nativeCommitCollection,
        this.#runtimeOwnerGeneration,
        this.#options.runtimeExecution?{version:this.#options.runtimeExecution}:undefined,
      );
    }
    return this.#nativeRuntime;
  }

  #withWorkspaceWrite<T>(action: () => T): T {
    return this.#transactions.write(action);
  }

  #execute(command: string, input: unknown): WorkspaceCommandReceipt {
    this.#ensureReadableSources();
    if (!(STUDIO_COMMANDS as readonly string[]).includes(command)) {
      throw new ProjectError(
        'WORKSPACE_COMMAND_UNKNOWN',
        `未知 Studio 命令：${command}`,
      );
    }
    const args = object(input, '命令参数');
    let changed = false;
    let message = '已刷新项目。';
    let data: unknown;
    switch (command) {
      case 'capability.test.list':
        if (Object.keys(args).length)
          throw new ProjectError(
            'CAPABILITY_TEST_ARGUMENT',
            'Test discovery accepts no arguments.',
          );
        data = installedCapabilityTests();
        message = '已读取随引擎交付的验收配方。';
        break;
      case 'project.refresh':
        break;
      case 'project.model_knowledge.preview':
      case 'project.model_knowledge.install': {
        const installing = command === 'project.model_knowledge.install';
        const allowed = installing ? ['expectedRevision'] : [];
        if (Object.keys(args).some((key) => !allowed.includes(key)))
          throw new ProjectError(
            'MODEL_KNOWLEDGE_ARGUMENT_INVALID',
            '知识升级不接受外部模板路径或任意文件内容。',
          );
        const plan = planModelKnowledgeUpgrade(
          this.#root,
          installedModelKnowledgeTemplates(),
        );
        if (installing) {
          if (args.expectedRevision !== plan.revision)
            throw new ProjectError(
              'MODEL_KNOWLEDGE_REVISION_CONFLICT',
              '项目指令或模板已变化，请重新预览知识升级。',
            );
          const missing = plan.files.filter(
            (file) => file.status === 'missing',
          );
          if (missing.length) {
            this.#transactions.commit(
              '补齐建模项目知识（保留已有内容）',
              missing.map(({ path }) => ({ path, content: null })),
              missing.map(({ path, candidateContent }) => ({
                path,
                content: candidateContent,
              })),
            );
            changed = true;
          }
        }
        data = { ...plan, changed };
        message = installing
          ? '已补齐缺失建模知识；已有冲突文件保持原样。'
          : '已预览建模知识升级，未修改项目。';
        break;
      }
      case 'scene.list':
        data = this.#authoring.listScenes();
        message = '已读取 Scene 列表。';
        break;
      case 'scene.inspect':
        data = this.#authoring.readScene(
          stringValue(args.path ?? readProjectManifest(join(this.#root, 'project.aigame.json')).entry.scene, 'path'),
        );
        message = '已读取 Scene。';
        break;
      case 'scene.sockets.read': {
        const path = stringValue(
          args.path ?? readProjectManifest(join(this.#root, 'project.aigame.json')).entry.scene,
          'path',
        );
        const scene = this.#authoring.readScene(path);
        data = {
          path,
          scene,
          ...validateSceneSocketBindings(this.#root, scene),
        };
        message = '已读取场景挂点预览。';
        break;
      }
      case 'scene.object.pick': {
        const scene = this.#authoring.readScene(
          stringValue(args.scene ?? readProjectManifest(join(this.#root, 'project.aigame.json')).entry.scene, 'scene'),
        );
        const objectId = stringValue(args.objectId, 'objectId');
        const selected = scene.objects.find((object) => object.id === objectId);
        if (!selected)
          throw new ProjectError(
            'SCENE_OBJECT_NOT_FOUND',
            `对象不存在：${objectId}`,
          );
        data = { sceneId: scene.id, object: selected };
        message = `已选择 ${selected.name}。`;
        break;
      }
      case 'component.types': {
        const manifest = readProjectManifest(
          join(this.#root, 'project.aigame.json'),
        );
        data = capabilitiesForProject(
          this.#root,
          manifest.capabilities,
          this.#capabilityReferences,
          {components: sceneProjectComponents(this.#root, args.scene === undefined ? manifest.entry.scene : stringValue(args.scene, 'scene'))},
        ).flatMap((capability) => capability.components);
        assertDescriptorReturnBudget(data, 'component.types');
        message = '已读取可用 Component 类型。';
        break;
      }
      case 'runtime.sdk.describe':
        data = describeRuntimeSdk(this.#root);
        message = '已读取选定后端的 SDK 操作、成本与限制。';
        break;
      case 'resource.dependencies':
        data = this.#authoring.dependencies(stringValue(args.path, 'path'));
        message = '已读取资源依赖关系。';
        break;
      case 'resource.missing':
        data = this.#authoring.missingReferences();
        message = '已扫描项目缺失引用。';
        break;
      case 'prefab.overrides': {
        const scenePath = stringValue(
          args.scene ?? readProjectManifest(join(this.#root, 'project.aigame.json')).entry.scene,
          'scene',
        );
        const objectId = stringValue(args.objectId, 'objectId');
        const scene = JSON.parse(
          this.readText(scenePath).source,
        ) as SceneDocument;
        const instance = scene.objects.find((item) => item.id === objectId);
        if (!instance)
          throw new ProjectError(
            'PREFAB_INSTANCE_NOT_FOUND',
            `Scene 中不存在对象：${objectId}`,
          );
        const { path: prefabPath, sourceObjectId } = prefabInstanceSource(instance);
        const prefab = JSON.parse(this.readText(prefabPath).source) as {
          objects?: SceneDocument['objects'];
        };
        const sourceObject = prefab.objects?.find(
          (item) => item.id === sourceObjectId,
        );
        if (!sourceObject)
          throw new ProjectError(
            'PREFAB_SOURCE_MISSING',
            'Prefab 源对象已不存在。',
          );
        const normalized = (
          components: SceneDocument['objects'][number]['components'],
        ) =>
          components
            .filter((component) => component.type !== 'core:prefab-instance')
            .map((component) => ({
              type: component.type,
              enabled: component.enabled,
              data: component.data,
            }))
            .sort((left, right) => left.type.localeCompare(right.type));
        const overrides: Array<{
          field: string;
          source: unknown;
          instance: unknown;
        }> = [];
        if (instance.name !== sourceObject.name)
          overrides.push({
            field: 'name',
            source: sourceObject.name,
            instance: instance.name,
          });
        const sourceComponents = normalized(sourceObject.components);
        const instanceComponents = normalized(instance.components);
        if (
          JSON.stringify(sourceComponents) !==
          JSON.stringify(instanceComponents)
        )
          overrides.push({
            field: 'components',
            source: sourceComponents,
            instance: instanceComponents,
          });
        data = {
          scene: scenePath,
          objectId,
          prefabPath,
          sourceObjectId,
          overrides,
        };
        message =
          overrides.length === 0
            ? 'Prefab 实例没有覆盖。'
            : `检测到 ${overrides.length} 项 Prefab 覆盖。`;
        break;
      }
      case 'project.validate':
        data = this.#validate(
          stringValue(args.path ?? readProjectManifest(join(this.#root, 'project.aigame.json')).entry.scene, 'path'),
        );
        message = (data as { diagnostics?: unknown[] }).diagnostics?.length
          ? '场景结构检查通过；组件字段有待核对项，请查看 diagnostics。'
          : '项目入口场景验证通过。';
        break;
      case 'diagnostics.list':
        data = this.#languageService.diagnostics(
          args.path === undefined ? undefined : stringValue(args.path, 'path'),
        );
        message = `已读取项目源码诊断。`;
        break;
      case 'project.search': {
        const query = stringValue(args.query, 'query');
        data = this.#languageService.search(query);
        message = `已搜索“${query}”。`;
        break;
      }
      case 'project.references': {
        data = this.projectReferences(args);
        message = '已读取 Scene、Component、脚本、System 与 Event 双向引用。';
        break;
      }
      case 'project.replace': {
        const query = stringValue(args.query, 'query');
        const replacement = stringValue(
          args.replacement ?? '',
          'replacement',
          true,
        );
        const matches = this.#languageService.search(query);
        const paths = [...new Set(matches.map((match) => match.path))];
        const before = paths.map((path) => ({
          path,
          content: this.readText(path).source,
        }));
        const after = before.map((file) => ({
          path: file.path,
          content: file.content?.replaceAll(query, replacement) ?? '',
        }));
        if (matches.length > 0)
          this.#commitTextEdits(`替换“${query}”`, before, after);
        changed = matches.length > 0;
        data = { replacements: matches.length, files: after.map(file => file.path) };
        message = `已在 ${paths.length} 个文件替换 ${matches.length} 处。`;
        break;
      }
      case 'source-control.diff': {
        const path = stringValue(args.path, 'path');
        resolveWorkspacePath(this.#root, path, true);
        const after = existsSync(resolveWorkspacePath(this.#root, path))
          ? this.readText(path).source
          : '';
        const previous = spawnSync('git', ['show', `HEAD:${path}`], {
          cwd: this.#root,
          encoding: 'utf8',
          windowsHide: true,
          timeout: 5_000,
          maxBuffer: MAX_TEXT_BYTES,
        });
        const gitStatus = spawnSync(
          'git',
          ['status', '--porcelain=v1', '--untracked-files=all', '--', path],
          {
            cwd: this.#root,
            encoding: 'utf8',
            windowsHide: true,
            timeout: 5_000,
            maxBuffer: MAX_TEXT_BYTES,
          },
        );
        const statusCode =
          gitStatus.stdout.split(/\r?\n/u)[0]?.slice(0, 2) ?? '';
        data = {
          path,
          before: previous.status === 0 ? previous.stdout : '',
          after,
          gitStatus:
            parseGitStatus(gitStatus.stdout, false).get(path) ??
            (existsSync(resolveWorkspacePath(this.#root, path))
              ? 'clean'
              : 'deleted'),
          tracked: previous.status === 0,
          staged:
            statusCode.length === 2 &&
            statusCode[0] !== ' ' &&
            statusCode[0] !== '?',
          unstaged:
            statusCode === '??' ||
            (statusCode.length === 2 && statusCode[1] !== ' '),
        };
        message = `已读取 ${path} 的工作区 Diff。`;
        break;
      }
      case 'source-control.stage': {
        const path = stringValue(args.path, 'path');
        resolveWorkspacePath(this.#root, path, true);
        this.#runGit(['add', '-A', '--', path], 'SOURCE_CONTROL_STAGE_FAILED');
        changed = true;
        data = { path, staged: true };
        message = `已暂存 ${path}。`;
        break;
      }
      case 'source-control.unstage': {
        const path = stringValue(args.path, 'path');
        resolveWorkspacePath(this.#root, path, true);
        this.#runGit(
          ['restore', '--staged', '--', path],
          'SOURCE_CONTROL_UNSTAGE_FAILED',
        );
        changed = true;
        data = { path, staged: false };
        message = `已取消暂存 ${path}。`;
        break;
      }
      case 'source-control.restore': {
        const path = stringValue(args.path, 'path');
        resolveWorkspacePath(this.#root, path, true);
        const tracked = spawnSync(
          'git',
          ['ls-files', '--error-unmatch', '--', path],
          {
            cwd: this.#root,
            encoding: 'utf8',
            windowsHide: true,
            timeout: 5_000,
          },
        );
        if (tracked.status !== 0)
          throw new ProjectError(
            'SOURCE_CONTROL_RESTORE_UNTRACKED',
            '未跟踪文件不会被直接删除；请使用项目回收站。',
          );
        this.#runGit(
          ['restore', '--worktree', '--', path],
          'SOURCE_CONTROL_RESTORE_FAILED',
        );
        changed = true;
        data = { path, restored: true };
        message = `已将 ${path} 的工作区内容还原到索引版本。`;
        break;
      }
      case 'source-control.status': {
        const branch = this.#runGit(
          ['branch', '--show-current'],
          'SOURCE_CONTROL_STATUS_FAILED',
        ).trim();
        const porcelain = this.#runGit(
          ['status', '--porcelain=v1', '--branch', '--untracked-files=all'],
          'SOURCE_CONTROL_STATUS_FAILED',
        );
        const prefix = this.#runGit(['rev-parse', '--show-prefix'], 'SOURCE_CONTROL_STATUS_FAILED');
        const status = this.#runGit(
          ['--literal-pathspecs', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.'],
          'SOURCE_CONTROL_STATUS_FAILED',
        );
        data = {
          branch: branch || '(detached)',
          summary: porcelain,
          files: this.#listFiles(projectGitStatus(status, prefix)),
        };
        message = `已刷新 Git 状态：${branch || '(detached)'}`;
        break;
      }
      case 'source-control.commit': {
        const commitMessage = stringValue(args.message, 'message').trim();
        if (commitMessage.length > 200)
          throw new ProjectError(
            'SOURCE_CONTROL_MESSAGE_INVALID',
            '提交说明不能超过 200 字符。',
          );
        const staged = this.#runGit(
          ['diff', '--cached', '--name-only'],
          'SOURCE_CONTROL_COMMIT_FAILED',
        ).trim();
        if (!staged)
          throw new ProjectError(
            'SOURCE_CONTROL_NOTHING_STAGED',
            '没有已暂存的文件可提交。',
          );
        this.#runGit(
          ['commit', '-m', commitMessage],
          'SOURCE_CONTROL_COMMIT_FAILED',
        );
        const commit = this.#runGit(
          ['rev-parse', 'HEAD'],
          'SOURCE_CONTROL_COMMIT_FAILED',
        ).trim();
        changed = true;
        data = { commit, files: staged.split(/\r?\n/u).filter(Boolean) };
        message = `已创建提交 ${commit.slice(0, 8)}。`;
        break;
      }
      case 'source-control.history': {
        const count = Math.max(1, Math.min(100, Number(args.count ?? 30)));
        const output = this.#runGit(
          [
            'log',
            `-${count}`,
            '--date=iso-strict',
            '--format=%H%x1f%an%x1f%ad%x1f%s',
          ],
          'SOURCE_CONTROL_HISTORY_FAILED',
        );
        data = output
          .trim()
          .split(/\r?\n/u)
          .filter(Boolean)
          .map((line) => {
            const [commit, author, date, subject] = line.split('\u001f');
            return { commit, author, date, subject };
          });
        message = `已读取最近 ${Array.isArray(data) ? data.length : 0} 条提交。`;
        break;
      }
      case 'source-control.branch.list': {
        const current = this.#runGit(
          ['branch', '--show-current'],
          'SOURCE_CONTROL_BRANCH_FAILED',
        ).trim();
        const branches = this.#runGit(
          ['branch', '--format=%(refname:short)'],
          'SOURCE_CONTROL_BRANCH_FAILED',
        )
          .trim()
          .split(/\r?\n/u)
          .filter(Boolean);
        data = { current, branches };
        message = '已读取本地分支。';
        break;
      }
      case 'source-control.branch.create': {
        const name = stringValue(args.name, 'name');
        this.#runGit(
          ['check-ref-format', '--branch', name],
          'SOURCE_CONTROL_BRANCH_INVALID',
        );
        this.#runGit(['switch', '-c', name], 'SOURCE_CONTROL_BRANCH_FAILED');
        changed = true;
        data = { current: name };
        message = `已创建并切换到分支 ${name}。`;
        break;
      }
      case 'source-control.branch.switch': {
        const name = stringValue(args.name, 'name');
        this.#runGit(['switch', name], 'SOURCE_CONTROL_BRANCH_FAILED');
        changed = true;
        data = { current: name };
        message = `已切换到分支 ${name}。`;
        break;
      }
      case 'source-control.stash.list': {
        const output = this.#runGit(
          ['stash', 'list', '--format=%gd%x1f%H%x1f%s'],
          'SOURCE_CONTROL_STASH_FAILED',
        );
        data = output
          .trim()
          .split(/\r?\n/u)
          .filter(Boolean)
          .map((line) => {
            const [ref, commit, subject] = line.split('\u001f');
            return { ref, commit, subject };
          });
        message = '已读取 Stash。';
        break;
      }
      case 'source-control.stash.push': {
        const stashMessage = (
          typeof args.message === 'string'
            ? args.message
            : 'AI Game Studio work in progress'
        ).slice(0, 200);
        const output = this.#runGit(
          ['stash', 'push', '--include-untracked', '-m', stashMessage],
          'SOURCE_CONTROL_STASH_FAILED',
        );
        changed = true;
        data = { output: output.trim() };
        message = '已保存工作区到 Stash。';
        break;
      }
      case 'source-control.stash.pop': {
        const reference = typeof args.ref === 'string' ? args.ref : 'stash@{0}';
        const output = this.#runGit(
          ['stash', 'pop', reference],
          'SOURCE_CONTROL_STASH_CONFLICT',
        );
        changed = true;
        data = {
          output: output.trim(),
          files: this.#listFiles(
            parseGitStatus(
              this.#runGit(
                ['status', '--porcelain=v1', '-z', '--untracked-files=all'],
                'SOURCE_CONTROL_STATUS_FAILED',
              ),
            ),
          ),
        };
        message = `已应用 ${reference}；请检查冲突标记。`;
        break;
      }
      case 'source-control.remote.list': {
        const output = this.#runGit(
          ['remote', '-v'],
          'SOURCE_CONTROL_REMOTE_FAILED',
        );
        data = output
          .trim()
          .split(/\r?\n/u)
          .filter(Boolean)
          .map((line) => {
            const [name, url, direction] = line.split(/\s+/u);
            return { name, url, direction: direction?.replace(/[()]/gu, '') };
          });
        message = '已读取 Git 远端；凭据由 Git 凭据管理器处理。';
        break;
      }
      case 'source-control.remote.fetch': {
        const remote = typeof args.remote === 'string' ? args.remote : 'origin';
        this.#runGit(
          ['fetch', '--prune', remote],
          'SOURCE_CONTROL_FETCH_FAILED',
        );
        changed = true;
        data = { remote };
        message = `已从 ${remote} 获取远端状态。`;
        break;
      }
      case 'audit.list':
        data = this.#transactions.audit();
        message = '已读取项目事务审计。';
        break;
      case 'test.discover': {
        data = this.#listFiles()
          .filter((file) => file.kind === 'test')
          .map((file) => {
            let title = file.path;
            let ticks: number | null = null;
            try {
              const document = JSON.parse(
                readFileSync(
                  resolveWorkspacePath(this.#root, file.path),
                  'utf8',
                ),
              ) as {
                name?: string;
                ticks?: number;
              };
              title = document.name ?? file.path;
              ticks = Number.isSafeInteger(document.ticks)
                ? document.ticks!
                : null;
            } catch {
              // Invalid test files remain discoverable and fail when run.
            }
            return { path: file.path, title, ticks };
          });
        message = `发现 ${Array.isArray(data) ? data.length : 0} 个测试。`;
        break;
      }
      case 'capability.set': {
        const id = stringValue(args.id, 'id');
        if (!['2d', '3d', 'ui'].includes(id))
          throw new ProjectError(
            'CAPABILITY_UNKNOWN',
            `不可管理的内置能力：${id}`,
          );
        const enabled = args.enabled === true;
        const current = this.readText('project.aigame.json');
        const manifest = JSON.parse(current.source) as {
          capabilities?: string[];
        };
        const values = new Set(manifest.capabilities ?? []);
        if (enabled) values.add(id);
        else values.delete(id);
        manifest.capabilities = [...values];
        const content = `${JSON.stringify(manifest, null, 2)}\n`;
        this.#validateCandidate('project.aigame.json', content);
        this.#transactions.commit(
          `${enabled ? '启用' : '停用'}能力 ${id}`,
          [{ path: 'project.aigame.json', content: current.source }],
          [{ path: 'project.aigame.json', content }],
        );
        changed = true;
        data = { id, enabled, health: 'ready', requiresRestart: false };
        message = `已${enabled ? '启用' : '停用'} ${id} 能力。`;
        break;
      }
      case 'asset.local_audio.import':
      case 'asset.generated.import': {
        const sourcePath = stringValue(args.sourcePath, 'sourcePath');
        const expectedSha256 = stringValue(
          args.expectedSha256,
          'expectedSha256',
        );
        const outputName = stringValue(args.outputName, 'outputName');
        if (!/^[a-f0-9]{64}$/u.test(expectedSha256)) {
          throw new ProjectError(
            'GENERATED_ASSET_HASH_INVALID',
            '候选资源哈希格式无效。',
          );
        }
        const local = command === 'asset.local_audio.import'
          ? prepareLocalAudioImport(this.#modelInputProjectRoot, args, this.#modelInspectorPath)
          : null;
        let bytes: Buffer;
        if (local) {
          bytes = local.bytes;
        } else {
          const source = resolve(sourcePath);
          const normalizedSource = source.replaceAll('\\', '/');
          if (!normalizedSource.includes('/.aigame/local/asset-candidates/')) {
            throw new ProjectError(
              'GENERATED_ASSET_SOURCE_REJECTED',
              '只能从 Studio 的受控候选目录导入生成资源。',
            );
          }
          const sourceStats = statSync(source);
          if (!sourceStats.isFile() || sourceStats.size > 32 * 1024 * 1024) {
            throw new ProjectError(
              'GENERATED_ASSET_SOURCE_INVALID',
              '生成候选必须是小于 32 MiB 的普通文件。',
            );
          }
          bytes = readFileSync(source);
          const actualSha256 = createHash('sha256').update(bytes).digest('hex');
          if (actualSha256 !== expectedSha256) {
            throw new ProjectError(
              'GENERATED_ASSET_HASH_MISMATCH',
              '候选资源在审核后发生变化，已拒绝导入。',
            );
          }
        }
        const safeOutputName = basename(outputName).replace(
          /[^a-zA-Z0-9._-]+/gu,
          '-',
        );
        if (
          safeOutputName !== outputName ||
          !safeOutputName ||
          safeOutputName === '.' ||
          safeOutputName === '..'
        ) {
          throw new ProjectError(
            'GENERATED_ASSET_NAME_INVALID',
            '生成资源输出名必须是安全文件名。',
          );
        }
        const namespace = localProjectNamespace(
          readProjectManifest(join(this.#root, 'project.aigame.json')).id,
        );
        const stem = safeOutputName
          .replace(/\.[^.]+$/u, '')
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/gu, '-');
        const assetId = `${namespace}:asset/${stem}`;
        const targetPath = `assets/imported/${safeOutputName}`;
        const manifestPath = 'assets/asset-manifest.json';
        const provenancePath = `assets/provenance/${stem}.json`;
        const importSettingsPath = `assets/import-settings/${stem}.json`;
        const manifestSource = this.readText(manifestPath).source;
        const manifest = JSON.parse(manifestSource) as {
          assets: Array<Record<string, unknown>>;
        };
        const provenance = local ? {} : object(args.provenance, 'provenance');
        const allowedProvenance = local?.provenance ?? {
          schemaVersion: '1.0.0',
          type: 'generated',
          providerId: stringValue(provenance.providerId, 'providerId'),
          modelId: stringValue(provenance.modelId, 'modelId'),
          jobId: stringValue(provenance.jobId, 'jobId'),
          candidateId: stringValue(provenance.candidateId, 'candidateId'),
          reviewDecisionId: stringValue(
            provenance.reviewDecisionId,
            'reviewDecisionId',
          ),
          promptSha256: stringValue(provenance.promptSha256, 'promptSha256'),
          parametersSha256: stringValue(
            provenance.parametersSha256,
            'parametersSha256',
          ),
          candidateSha256: expectedSha256,
          artDirectionSkillId:
            typeof provenance.artDirectionSkillId === 'string'
              ? provenance.artDirectionSkillId
              : null,
          artDirectionSkillHash:
            typeof provenance.artDirectionSkillHash === 'string' &&
            /^[a-f0-9]{64}$/u.test(provenance.artDirectionSkillHash)
              ? provenance.artDirectionSkillHash
              : null,
          assetBriefId:
            typeof provenance.assetBriefId === 'string'
              ? provenance.assetBriefId
              : null,
          assetBriefHash:
            typeof provenance.assetBriefHash === 'string' &&
            /^[a-f0-9]{64}$/u.test(provenance.assetBriefHash)
              ? provenance.assetBriefHash
              : null,
          source: provenance.source === 'external-authoring-tool' ? 'external-authoring-tool' : 'provider-output',
          transformations: Array.isArray(provenance.transformations)
            ? structuredClone(provenance.transformations)
            : [],
          sourceHashes: Array.isArray(provenance.sourceHashes)
            ? provenance.sourceHashes.filter(
                (item): item is string =>
                  typeof item === 'string' && /^[a-f0-9]{64}$/u.test(item),
              )
            : [],
          derivedContentHashes: Array.isArray(provenance.derivedContentHashes)
            ? provenance.derivedContentHashes.filter(
                (item): item is string =>
                  typeof item === 'string' && /^[a-f0-9]{64}$/u.test(item),
              )
            : [expectedSha256],
          reviewedBy:
            provenance.reviewedBy === 'configured-policy'
              ? 'configured-policy'
              : 'human',
          reviewedAt: stringValue(provenance.reviewedAt, 'reviewedAt'),
          license:
            typeof provenance.license === 'string'
              ? provenance.license
              : 'provider-output',
          restrictions: Array.isArray(provenance.restrictions)
            ? provenance.restrictions.filter(
                (item): item is string => typeof item === 'string',
              )
            : [],
        };
        const importSettings =
          args.importSettings &&
          typeof args.importSettings === 'object' &&
          !Array.isArray(args.importSettings)
            ? structuredClone(args.importSettings as Record<string, unknown>)
            : {};
        const asset = {
          id: assetId,
          path: targetPath,
          kind: mimeFor(safeOutputName).startsWith('image/')
            ? 'image'
            : mimeFor(safeOutputName).startsWith('audio/')
              ? 'audio'
              : 'binary',
          mime: mimeFor(safeOutputName),
          bytes: bytes.length,
          sha256: expectedSha256,
          source: allowedProvenance,
          importSettings,
          provenancePath,
          status: 'ready',
        };
        const assetIndex = manifest.assets.findIndex(
          (item) => item.id === assetId,
        );
        if (assetIndex >= 0) manifest.assets[assetIndex] = asset;
        else manifest.assets.push(asset);
        const textState = (path: string): FileState => ({
          path,
          content: existsSync(resolveWorkspacePath(this.#root, path, true))
            ? readFileSync(resolveWorkspacePath(this.#root, path, true), 'utf8')
            : null,
        });
        const binaryState = (path: string): FileState => ({
          path,
          content: existsSync(resolveWorkspacePath(this.#root, path, true))
            ? readFileSync(
                resolveWorkspacePath(this.#root, path, true),
              ).toString('base64')
            : null,
          encoding: 'base64',
        });
        this.#transactions.commit(
          `事务导入${local ? '本地音频' : '生成资源'} ${assetId}`,
          [
            binaryState(targetPath),
            { path: manifestPath, content: manifestSource },
            textState(provenancePath),
            textState(importSettingsPath),
          ],
          [
            {
              path: targetPath,
              content: bytes.toString('base64'),
              encoding: 'base64',
            },
            {
              path: manifestPath,
              content: `${JSON.stringify(manifest, null, 2)}\n`,
            },
            {
              path: provenancePath,
              content: `${JSON.stringify(allowedProvenance, null, 2)}\n`,
            },
            {
              path: importSettingsPath,
              content: `${JSON.stringify(
                { schemaVersion: '1.0.0', assetId, ...importSettings },
                null,
                2,
              )}\n`,
            },
          ],
        );
        changed = true;
        data = asset;
        message = `已事务导入 ${assetId}`;
        break;
      }
      case 'animation.machine.write': {
        assertAnimationSourcePath(stringValue(args.path, 'path'));
        const plan = previewAnimationMachine(args, (path) =>
          existsSync(resolveWorkspacePath(this.#root, path))
            ? this.readText(path)
            : null,
        );
        this.#transactions.commit(
          '保存动画状态机',
          [{ path: plan.path, content: plan.prior }],
          [{ path: plan.path, content: plan.content }],
        );
        changed = true;
        data = { path: plan.path, valid: true };
        message = '已保存动画状态机。';
        break;
      }
      case 'animation.layer_stack.write': {
        assertAnimationSourcePath(stringValue(args.path, 'path'));
        const plan = previewAnimationLayerStack(args, (path) =>
          existsSync(resolveWorkspacePath(this.#root, path))
            ? this.readText(path)
            : null,
        );
        this.#transactions.commit(
          '保存动画分层',
          [{ path: plan.path, content: plan.prior }],
          [{ path: plan.path, content: plan.content }],
        );
        changed = true;
        data = { path: plan.path, valid: true };
        message = '已保存动画分层。';
        break;
      }
      case 'animation.sockets.write': {
        assertAnimationSourcePath(stringValue(args.path, 'path'));
        const plan = previewAnimationSockets(args, (path) =>
          existsSync(resolveWorkspacePath(this.#root, path))
            ? this.readText(path)
            : null,
        );
        this.#transactions.commit(
          '保存动画挂点',
          [{ path: plan.path, content: plan.prior }],
          [{ path: plan.path, content: plan.content }],
        );
        changed = true;
        data = { path: plan.path, valid: true };
        message = '已保存动画挂点。';
        break;
      }
      case 'animation.constraints.write': {
        assertAnimationSourcePath(stringValue(args.path, 'path'));
        const plan = previewAnimationConstraints(args, (path) =>
          existsSync(resolveWorkspacePath(this.#root, path))
            ? this.readText(path)
            : null,
        );
        this.#transactions.commit(
          '保存动画约束',
          [{ path: plan.path, content: plan.prior }],
          [{ path: plan.path, content: plan.content }],
        );
        changed = true;
        data = { path: plan.path, valid: true };
        message = '已保存动画约束。';
        break;
      }
      case 'animation.bone_lod.write': {
        const plan = previewAnimationBoneLod(args, (path) =>
          existsSync(resolveWorkspacePath(this.#root, path))
            ? this.readText(path)
            : null,
        );
        const guards = plan.guards.map((file) => ({
          path: file.path,
          content: file.source,
        }));
        this.#transactions.commit(
          '保存骨骼 LOD',
          [...guards, { path: plan.path, content: plan.prior }],
          [...guards, { path: plan.path, content: plan.content }],
        );
        changed = true;
        data = { path: plan.path, valid: true };
        message = '已保存骨骼 LOD 策略。';
        break;
      }
      case 'animation.lod.write': {
        assertAnimationSourcePath(stringValue(args.path, 'path'));
        const plan = previewAnimationLod(args, (path) =>
          existsSync(resolveWorkspacePath(this.#root, path))
            ? this.readText(path)
            : null,
        );
        const guards = plan.guards.map((file) => ({
          path: file.path,
          content: file.source,
        }));
        this.#transactions.commit(
          '保存动画 LOD',
          [...guards, { path: plan.path, content: plan.prior }],
          [...guards, { path: plan.path, content: plan.content }],
        );
        changed = true;
        data = { path: plan.path, valid: true };
        message = '已保存动画 LOD 策略。';
        break;
      }
      case 'animation.retarget.write': {
        assertAnimationSourcePath(stringValue(args.sourcePath, 'sourcePath'));
        assertAnimationSourcePath(stringValue(args.targetPath, 'targetPath'));
        const plan = previewAnimationRetarget(args, (path) =>
          existsSync(resolveWorkspacePath(this.#root, path))
            ? this.readText(path)
            : null,
        );
        this.#transactions.commit(
          '保存动画重定向',
          [{ path: plan.path, content: plan.prior }],
          [{ path: plan.path, content: plan.content }],
        );
        changed = true;
        data = { path: plan.path, valid: true };
        message = '已保存动画重定向映射。';
        break;
      }
      case 'animation.morph.write': {
        assertAnimationSourcePath(stringValue(args.sourcePath, 'sourcePath'));
        const plan = previewAnimationMorph(args, (path) =>
          existsSync(resolveWorkspacePath(this.#root, path))
            ? this.readText(path)
            : null,
        );
        const guards = plan.guards.map((file) => ({
          path: file.path,
          content: file.source,
        }));
        this.#transactions.commit(
          '保存变形动画',
          [...guards, { path: plan.path, content: plan.prior }],
          [...guards, { path: plan.path, content: plan.content }],
        );
        changed = true;
        data = { path: plan.path, valid: true };
        message = '已保存变形动画。';
        break;
      }
      case 'animation.morph.migrate': {
        assertAnimationSourcePath(stringValue(args.sourcePath, 'sourcePath'));
        const plan = previewAnimationMorphMigration(
          args,
          (path) =>
            existsSync(resolveWorkspacePath(this.#root, path))
              ? this.readText(path)
              : null,
          (ids) => scanAnimationReferences(this.#root, ids),
          true,
        );
        const candidates = new Map(
          plan.files.map((f) => [f.path, Buffer.from(f.content)]),
        );
        for (const file of plan.files)
          this.#validateCandidate(file.path, file.content, candidates);
        this.#transactions.commit(
          '迁移变形目标引用',
          plan.files.map((f) => ({ path: f.path, content: f.prior })),
          plan.files.map((f) => ({ path: f.path, content: f.content })),
        );
        changed = true;
        data = { path: plan.path, valid: true, references: plan.references };
        message = '已迁移变形目标和绑定引用。';
        break;
      }
      case 'animation.morph.retarget.write': {
        const plan = previewAnimationMorphRetarget(args, (path) =>
          existsSync(resolveWorkspacePath(this.#root, path))
            ? this.readText(path)
            : null,
        );
        const guards = plan.guards.map((f) => ({
          path: f.path,
          content: f.source,
        }));
        this.#transactions.commit(
          '保存表情重定向',
          [...guards, { path: plan.path, content: plan.prior }],
          [...guards, { path: plan.path, content: plan.content }],
        );
        changed = true;
        data = { path: plan.path, valid: true };
        message = '已保存表情重定向映射。';
        break;
      }
      case 'animation.events.write': {
        assertAnimationSourcePath(stringValue(args.path, 'path'));
        const plan = previewAnimationEvents(args, (path) =>
          existsSync(resolveWorkspacePath(this.#root, path))
            ? this.readText(path)
            : null,
        );
        this.#transactions.commit(
          '保存动画事件',
          [{ path: plan.path, content: plan.prior }],
          [{ path: plan.path, content: plan.content }],
        );
        changed = true;
        data = { path: plan.path, valid: true };
        message = '已保存动画事件。';
        break;
      }
      case 'environment.preset.apply': {
        if(this.#historyPersistence!=='memory')throw new ProjectError('ENVIRONMENT_CHANGESET_REQUIRED','AI 环境应用必须通过 ChangeSet 预览与确认。');
        const mutation=planEnvironmentApply(this.#root,args as unknown as import('../contracts/environment-preset.ts').EnvironmentApplyInput);
        this.#transactions.commit(mutation.label,mutation.before,mutation.after);
        changed=true;data=mutation.data;message=mutation.message;break;
      }
      case 'asset.library.install': {
        if (this.#historyPersistence !== 'memory')
          throw new ProjectError('ASSET_LIBRARY_CHANGESET_REQUIRED', '素材引入和版本切换必须通过 ChangeSet 预览与确认。');
        const mutation = planSharedAssetInstall(this.#root, this.#modelInputProjectRoot,
          args as unknown as import('../contracts/shared-assets.ts').SharedAssetInstallInput, this.#modelInspectorPath);
        this.#transactions.commit(mutation.label, mutation.before, mutation.after);
        changed = true;
        data = mutation.data;
        message = mutation.message;
        break;
      }
      case 'project.file.write': {
        const path = stringValue(args.path, 'path');
        const content = stringValue(args.content, 'content', true);
        if (!existsSync(resolveWorkspacePath(this.#root, path))) {
          throw new ProjectError(
            'WORKSPACE_FILE_NOT_FOUND',
            `文件不存在：${path}。新建文件请使用 project.file.create；更新已有文件使用 project.file.write 并提供 baseHash。`,
            { path, suggestedCommand: 'project.file.create' },
          );
        }
        // The physical spelling selects the same resource owner for aliases on
        // case-insensitive volumes. Validate each segment before resolving it.
        assertWorkspaceFilePaths(this.#root, [path]);
        const sourcePath = relative(
          realpathSync.native(this.#root),
          realpathSync.native(resolveWorkspacePath(this.#root, path)),
        ).replaceAll('\\', '/');
        const current =
          /^models\/.+\.model\.json$/u.test(sourcePath) &&
          statSync(resolveWorkspacePath(this.#root, sourcePath)).size > MODEL_LIMITS.sourceBytes
            ? readAuthoringDocument({kind:'authoring-document-read',requestId:randomUUID(),projectRoot:this.#root,path:sourcePath})
            : this.readText(path);
        const baseHash = stringValue(args.baseHash, 'baseHash');
        if (current.hash !== baseHash) {
          throw new ProjectError(
            'WORKSPACE_BASE_CHANGED',
            '文件已被其他操作修改，请重新载入后再保存。',
          );
        }
        this.#commitTextEdits(
          `保存 ${path}`,
          [{ path: sourcePath, content: current.source }],
          [{ path: sourcePath, content }],
        );
        changed = true;
        message = `已保存 ${path}`;
        break;
      }
      case 'project.file.create': {
        const path = stringValue(args.path, 'path');
        const content = stringValue(args.content ?? '', 'content', true);
        if (existsSync(resolveWorkspacePath(this.#root, path))) {
          throw new ProjectError(
            'WORKSPACE_FILE_EXISTS',
            `文件已存在：${path}`,
          );
        }
        this.#commitTextEdits(
          `创建 ${path}`,
          [{ path, content: null }],
          [{ path, content }],
        );
        changed = true;
        message = `已创建 ${path}`;
        break;
      }
      case 'project.file.rename': {
        const requestedFrom = stringValue(args.from, 'from');
        const to = this.#relative(resolveWorkspacePath(this.#root, stringValue(args.to, 'to')));
        if (hasModelTransactionFiles([{ path: requestedFrom }, { path: to }]))
          assertModelTransactionPaths(this.#root, [requestedFrom, to]);
        const bytes = this.#fileOperationBytes(requestedFrom, to);
        const from = relative(realpathSync.native(this.#root), realpathSync.native(resolveWorkspacePath(this.#root, requestedFrom))).replaceAll('\\', '/');
        if (existsSync(resolveWorkspacePath(this.#root, to))) {
          throw new ProjectError('WORKSPACE_FILE_EXISTS', `目标已存在：${to}`);
        }
        const move = prepareSceneFileMove(this.#root, from, to, bytes);
        if (move) {
          const candidates = new Map(move.after.map(file => [file.path, file.content === null ? null : Buffer.from(file.content)]));
          for (const file of move.after)
            if (file.content !== null) this.#validateCandidate(file.path, file.content, candidates);
          this.#transactions.commit(move.label, move.before, move.after);
          changed = true;
          message = move.message;
          break;
        }
        if (extname(to) === '.json' || this.#isSceneSource(to)) this.#validateFileDestination(to, bytes);
        const references = this.#authoring.planResourceMove(from, to);
        const candidates = new Map<string, Buffer | null>(references.after.map(file => [file.path, file.content === null ? null : Buffer.from(file.content)]));
        candidates.set(from, null);
        candidates.set(to, bytes);
        for (const file of references.after)
          if (file.content !== null) this.#validateCandidate(file.path, file.content, candidates);
        const source = bytes.toString('base64');
        this.#transactions.commit(
          `移动 ${from} → ${to}`,
          [
            { path: from, content: source, encoding: 'base64' },
            { path: to, content: null },
            ...references.before,
          ],
          [
            { path: from, content: null },
            { path: to, content: source, encoding: 'base64' },
            ...references.after,
          ],
        );
        changed = true;
        message = `已移动到 ${to}`;
        break;
      }
      case 'project.file.duplicate': {
        const from = stringValue(args.from, 'from');
        const target = resolveWorkspacePath(this.#root, stringValue(args.to, 'to'));
        const to = this.#relative(target);
        const bytes = this.#fileOperationBytes(from, to);
        if (existsSync(target)) {
          throw new ProjectError('WORKSPACE_FILE_EXISTS', `目标已存在：${to}`);
        }
        if (to.endsWith('.animation.json') || this.#isSceneSource(to)) this.#validateFileDestination(to, bytes);
        this.#transactions.commit(
          `复制 ${from} → ${to}`,
          [{ path: to, content: null }],
          [{ path: to, content: bytes.toString('base64'), encoding: 'base64' }],
        );
        changed = true;
        message = `已复制到 ${to}`;
        break;
      }
      case 'project.file.trash': {
        const path = this.#relative(resolveWorkspacePath(this.#root, stringValue(args.path, 'path')));
        assertRuntimeSourceTrash(this.#root, path);
        const source = this.#fileOperationBytes(path, path).toString('base64');
        const trashPath = projectTrashPath(path, randomUUID());
        this.#transactions.commit(
          `移到回收站 ${path}`,
          [
            { path, content: source, encoding: 'base64' },
            { path: trashPath, content: null },
          ],
          [
            { path, content: null },
            { path: trashPath, content: source, encoding: 'base64' },
          ],
        );
        changed = true;
        message = `已移到项目回收站：${trashPath}`;
        data = { sourcePath: path, trashPath };
        break;
      }
      case 'input.define_action': {
        const id = stringValue(args.id, 'id');
        const bindings = Array.isArray(args.bindings)
          ? args.bindings.map((value) => stringValue(value, 'binding'))
          : [];
        const { before, after } = defineInputAction(this.#root, id, bindings, this.readText('input/actions.json').source);
        this.#transactions.commit(`定义输入动作 ${id}`, before, after);
        changed = true;
        message = `已定义输入动作 ${id}`;
        break;
      }
      case 'collision.define_rule': {
        const path = 'physics/collision-layers.json';
        const existingSource = existsSync(
          resolveWorkspacePath(this.#root, path),
        )
          ? this.readText(path).source
          : '{"schemaVersion":"1.0.0","rules":[]}\n';
        const document = JSON.parse(existingSource) as {
          rules: Array<{ a: string; b: string; response: string }>;
        };
        document.rules ??= [];
        const a = stringValue(args.a, 'a');
        const b = stringValue(args.b, 'b');
        const response = stringValue(args.response, 'response');
        if (!['block', 'event', 'overlap', 'ignore'].includes(response)) {
          throw new ProjectError(
            'WORKSPACE_COLLISION_RESPONSE_INVALID',
            `不支持的碰撞响应：${response}`,
          );
        }
        const existing = document.rules.find(
          (rule) =>
            (rule.a === a && rule.b === b) || (rule.a === b && rule.b === a),
        );
        if (existing) existing.response = response;
        else document.rules.push({ a, b, response });
        const content = `${JSON.stringify(document, null, 2)}\n`;
        this.#transactions.commit(
          `定义碰撞 ${a} × ${b}`,
          [
            {
              path,
              content: existsSync(resolveWorkspacePath(this.#root, path))
                ? existingSource
                : null,
            },
          ],
          [{ path, content }],
        );
        changed = true;
        message = `已定义 ${a} × ${b} = ${response}`;
        break;
      }
      default:
        if (historyCommands.has(command)) {
          historyCommands.execute(command, args, {
            undo: () => this.#transactions.undo(),
            redo: () => this.#transactions.redo(),
          });
          changed = true;
          message =
            command === 'history.undo'
              ? '已撤销最近事务。'
              : '已重做最近事务。';
          break;
        }
        if (animationQueries.has(command)) {
          data = animationQueries.execute(command, args, {
            read: (path) =>
              existsSync(resolveWorkspacePath(this.#root, path))
                ? this.readText(path)
                : null,
            scanReferences: (ids) => scanAnimationReferences(this.#root, ids),
            imports: {
              inspect: (input) =>
                new AnimationImportService(
                  this.#root,
                  this.#modelInspectorPath,
                ).inspect(input).data,
              query: (input) =>
                queryAnimationImport(
                  this.#root,
                  input,
                  this.#modelInspectorPath,
                ),
              previewReimport: (input) =>
                new AnimationImportService(
                  this.#root,
                  this.#modelInspectorPath,
                ).previewReimport(input),
            },
          });
          message = '已读取动画源与 CPU 姿态。';
          break;
        }
        if (modelJobCommands.has(command)) {
          data = modelJobCommands.execute(command, args, {
            projectRoot: this.#root,
            signal: this.lifetimeSignal,
            getCurrentCompletion: this.#options.getModelCompletionContext,
          });
          message = '已处理模型构建任务。';
          break;
        }
        if ((MODEL_READ_COMMANDS as readonly string[]).includes(command)) {
          data = new ModelAuthoringService(this.#root).read(command, args);
          message = '已读取模型数据。';
          break;
        }
        if (command === 'model.resource.query') {
          data = new ModelResourceService(
            this.#root,
            this.#modelInspectorPath,
          ).query(args);
          message = '已校验模型资源状态和发布修订。';
          break;
        }
        if (command === 'model.resource.references') {
          data = queryModelResourceReferences(this.#root, args);
          message =
            '已按稳定资源 ID 查询场景与 Prefab 引用；请检查完整性诊断。';
          break;
        }
        if (command === 'model.context.references') {
          data = queryModelContextReferences(this.#root, args);
          message = '已读取模型的已保存资源身份与引用上下文。';
          break;
        }
        if (command === 'animation.import.reimport') {
          const mutation = new AnimationImportService(
            this.#root,
            this.#modelInspectorPath,
          ).reimport(args);
          this.#transactions.commit(
            mutation.label,
            mutation.before,
            mutation.after,
          );
          data = mutation.data;
          message = mutation.message;
          changed = true;
          break;
        }
        if (command === 'animation.import.create') {
          const service = new AnimationImportService(
            this.#root,
            this.#modelInspectorPath,
          );
          const mutation = service.create(args);
          this.#transactions.commit(
            mutation.label,
            mutation.before,
            mutation.after,
          );
          changed = true;
          data = mutation.data;
          message = mutation.message;
          break;
        }
        if (command === 'model.import.inspect') {
          data = new ModelImportService(
            this.#root,
            this.#modelInspectorPath,
            this.#modelInputProjectRoot,
          ).inspect(args);
          message = '已检查项目内暂存的模型源和依赖。';
          break;
        }
        if (command === 'model.import.query') {
          data = new ModelImportService(
            this.#root,
            this.#modelInspectorPath,
            this.#modelInputProjectRoot,
          ).query(args);
          message = '已从项目快照重新构建导入模型。';
          break;
        }
        if (
          command === 'model.import.preview_retire_inputs' ||
          command === 'model.import.retire_inputs'
        ) {
          const baseFingerprint = workspaceFingerprint(this.#root);
          const mutation = planImportInputRetirement(
            this.#root,
            args as unknown as Parameters<typeof planImportInputRetirement>[1],
          );
          let admission;
          if (command === 'model.import.retire_inputs') {
            const backend = nativeUiCompilerBackendV2({
              imageInspectorExecutable: this.#modelInspectorPath,
              uiFontPath: this.#options.uiFontPath,
            });
            admission = admitSharedAssetVersionCandidate(
              this.#root, mutation, baseFingerprint,
              { cacheRoot: this.#modelCandidateScratchRoot ?? tmpdir(),
                inspectorExecutable: backend.imageInspectorExecutable,
                uiFontPath: backend.uiFontPath },
              this.lifetimeSignal,
            );
            if (admission.capturedSourceHash !== mutation.baseFingerprint)
              throw new ProjectError('CHANGESET_BASE_CHANGED', '输入退休计划与完整编译来源不一致。');
            const bytes = (file: FileState) => file.content === null
              ? null : Buffer.from(file.content, file.encoding ?? 'utf8');
            const digest = (value: Buffer | null) => value === null
              ? null : createHash('sha256').update(value).digest('hex');
            const before = new Map(mutation.before.map(file => [file.path, digest(bytes(file))]));
            const files = mutation.after.flatMap(file => {
              const content = bytes(file);
              return before.get(file.path) === digest(content) ? [] : [{ path: file.path, content }];
            });
            this.#transactions.applyApprovedFiles(
              mutation.label, files, Object.fromEntries(before), baseFingerprint,
            );
            changed = true;
          } else if (workspaceFingerprint(this.#root) !== baseFingerprint) {
            throw new ProjectError('CHANGESET_BASE_CHANGED', '输入退休预览期间项目已变化。');
          }
          data = { ...mutation.data, ...(admission ? { admission } : {}), candidateAdmitted: !!admission };
          message = changed ? mutation.message : '已检查重复输入与来源保留计划，尚未写入或完成候选编译。';
          break;
        }
        if (
          command === 'model.import.edit' ||
          command === 'model.import.preview_edit'
        ) {
          const mutation = new ModelImportService(
            this.#root,
            this.#modelInspectorPath,
            this.#modelInputProjectRoot,
          ).edit(args);
          if (command === 'model.import.edit') {
            this.#transactions.commit(
              mutation.label,
              mutation.before,
              mutation.after,
            );
            changed = true;
          }
          data = mutation.data;
          message = changed
            ? mutation.message
            : '已预览导入模型覆盖层，尚未写入。';
          break;
        }
        if (
          command === 'model.import.reimport' ||
          command === 'model.import.preview_reimport'
        ) {
          const mutation = new ModelImportService(
            this.#root,
            this.#modelInspectorPath,
            this.#modelInputProjectRoot,
          ).reimport(args, command === 'model.import.preview_reimport');
          if (command === 'model.import.reimport') {
            this.#transactions.commit(
              mutation.label,
              mutation.before,
              mutation.after,
            );
            changed = true;
          }
          data = mutation.data;
          message = mutation.message;
          break;
        }
        if (
          command === 'model.import.duplicate' ||
          command === 'model.import.preview_duplicate'
        ) {
          const mutation = new ModelImportService(
            this.#root,
            this.#modelInspectorPath,
          ).duplicate(args);
          if (command === 'model.import.duplicate') {
            this.#transactions.commit(
              mutation.label,
              mutation.before,
              mutation.after,
            );
            changed = true;
          }
          data = mutation.data;
          message = changed ? mutation.message : '已预览独立副本，尚未写入。';
          break;
        }
        if (command === 'model.import.create') {
          const mutation = new ModelImportService(
            this.#root,
            this.#modelInspectorPath,
            this.#modelInputProjectRoot,
          ).create(args);
          this.#transactions.commit(
            mutation.label,
            mutation.before,
            mutation.after,
          );
          changed = true;
          data = mutation.data;
          message = mutation.message;
          break;
        }
        if (command === 'model.resource.bind') {
          const mutation = new ModelResourceService(
            this.#root,
            this.#modelInspectorPath,
          ).bind(args);
          const scene = mutation.after.find(
            (file) => file.path === args.scene,
          )!;
          this.#validateCandidate(scene.path, scene.content!);
          this.#transactions.commit(
            mutation.label,
            mutation.before,
            mutation.after,
          );
          changed = true;
          data = mutation.data;
          message = mutation.message;
          break;
        }
        if (command === 'model.resource.publish') {
          const mutation = new ModelResourceService(
            this.#root,
            this.#modelInspectorPath,
          ).publish(args);
          this.#transactions.commit(
            mutation.label,
            mutation.before,
            mutation.after,
          );
          changed = true;
          data = mutation.data;
          message = mutation.message;
          break;
        }
        if ((MODEL_MUTATING_COMMANDS as readonly string[]).includes(command)) {
          const mutation = new ModelAuthoringService(this.#root).mutate(
            command,
            args,
          );
          this.#transactions.commit(
            mutation.label,
            mutation.before,
            mutation.after,
          );
          changed = true;
          message = mutation.message;
          data = mutation.data;
          break;
        }
        if ((SCENE_AUTHORING_COMMANDS as readonly string[]).includes(command)) {
          const mutation = this.#authoring.mutate(command, args);
          const candidates = new Map(mutation.after.map(file => [file.path, file.content === null ? null : Buffer.from(file.content)]));
          for (const file of mutation.after) {
            if (file.content !== null)
              this.#validateCandidate(file.path, file.content, candidates);
          }
          this.#transactions.commit(
            mutation.label,
            mutation.before,
            mutation.after,
          );
          changed = true;
          message = mutation.message;
          data = mutation.data;
          break;
        }
        throw new ProjectError(
          'WORKSPACE_COMMAND_UNKNOWN',
          `未知 Studio 命令：${command}`,
        );
    }
    if (command === 'source-control.status')
      return { command, changed, message, data, refresh: 'files', files: (data as { files: WorkspaceFile[] }).files };
    return {
      command, changed, message, data,
      refresh: changed || STUDIO_MUTATING_COMMANDS.has(command) ||
        historyCommands.has(command) || command === 'project.refresh' ? 'authoring' : 'none',
    };
  }
  applyApprovedFiles(
    label: string,
    files: Array<{ path: string; content: Buffer | null }>,
    expectedHashes?: Record<string, string | null>,
    expectedBaseFingerprint?: string,
    identity?: TransactionIdentity,
    validateInputs?: () => void,
  ): string | null {
    return this.#transactions.applyApprovedFiles(
      label,
      files,
      expectedHashes,
      expectedBaseFingerprint,
      identity,
      validateInputs,
    );
  }

  withTransactionReceipts<T>(
    identities: TransactionIdentity[],
    reconcile: (receipts: Array<TransactionReceipt | null>) => T,
  ): T {
    return this.#transactions.withTransactionReceipts(identities, reconcile);
  }
  compensateTransaction(
    transactionId: string,
    identity?: TransactionIdentity,
  ): string {
    return this.#transactions.compensateTransaction(transactionId, identity);
  }

  captureExternalRuntimeObservation(input: {
    result: ProjectRuntimeResult;
    source: 'studio' | 'player';
    checkpointId: string;
    inputLogId?: string;
    viewport?: readonly [number, number];
    assetRoot?: string;
    rendererExecutablePath?: string;
    reachableAssetPaths?: ReadonlySet<string>;
    audioBuses?: Array<{ id: string; volume: number; muted: boolean }>;
  }): RuntimeObservation {
    return this.#runtimeObservations.captureResult(input.result, {
      source: input.source,
      checkpointId: input.checkpointId,
      sessionId: input.result.renderSnapshot.sessionId,
      generation: input.result.renderSnapshot.generation,
      ...(input.inputLogId ? { inputLogId: input.inputLogId } : {}),
      ...(input.viewport ? { viewport: input.viewport } : {}),
      ...(input.assetRoot ? { assetRoot: input.assetRoot } : {}),
      ...(input.rendererExecutablePath
        ? { rendererExecutablePath: input.rendererExecutablePath }
        : {}),
      ...(input.reachableAssetPaths
        ? { reachableAssetPaths: input.reachableAssetPaths }
        : {}),
      ...(input.audioBuses ? { audioBuses: input.audioBuses } : {}),
    });
  }

  captureExternalRuntimeSnapshot(input: {
    snapshot: ProjectRuntimeResult['renderSnapshot'];
    scene: SceneDocument;
    audioEvents?: ProjectRuntimeResult['audioEvents'];
    runtimeDiagnostics?: ProjectRuntimeResult['debugSnapshot']['payload']['diagnostics'];
    source: 'studio' | 'player';
    checkpointId: string;
    tick: number;
    stateHash: string;
    inputLogId?: string;
    viewport?: readonly [number, number];
    assetRoot?: string;
    rendererExecutablePath?: string;
    reachableAssetPaths?: ReadonlySet<string>;
    audioBuses?: Array<{ id: string; volume: number; muted: boolean }>;
  }): RuntimeObservation {
    return this.#runtimeObservations.capture({
      source: input.source,
      checkpointId: input.checkpointId,
      snapshot: input.snapshot,
      scene: input.scene,
      sessionId: input.snapshot.sessionId,
      generation: input.snapshot.generation,
      tick: input.tick,
      stateHash: input.stateHash,
      ...(input.inputLogId ? { inputLogId: input.inputLogId } : {}),
      ...(input.viewport ? { viewport: input.viewport } : {}),
      ...(input.assetRoot ? { assetRoot: input.assetRoot } : {}),
      ...(input.rendererExecutablePath
        ? { rendererExecutablePath: input.rendererExecutablePath }
        : {}),
      ...(input.reachableAssetPaths
        ? { reachableAssetPaths: input.reachableAssetPaths }
        : {}),
      ...(input.audioEvents ? { audioEvents: input.audioEvents } : {}),
      ...(input.runtimeDiagnostics
        ? { runtimeDiagnostics: input.runtimeDiagnostics }
        : {}),
      ...(input.audioBuses ? { audioBuses: input.audioBuses } : {}),
    });
  }

  compareRuntimeObservations(
    left: RuntimeObservation,
    right: RuntimeObservation,
  ) {
    return this.#runtimeObservations.compare(left, right);
  }

  #listFiles(git = this.#gitStatus.values()): WorkspaceFile[] {
    const jsonFiles = new Set<string>();
    const ai = new Map<string, WorkspaceFile['aiActivity']>();
    const changesRoot = join(this.#root, '.aigame', 'local', 'changes');
    if (existsSync(changesRoot)) {
      for (const name of readdirSync(changesRoot)) {
        try {
          const change = JSON.parse(
            readFileSync(join(changesRoot, name), 'utf8'),
          ) as {
            status?: string;
            files?: Array<{ path?: string }>;
          };
          const activity =
            change.status === 'approved'
              ? 'approved'
              : change.status === 'awaitingApproval'
                ? 'proposed'
                : null;
          if (activity) {
            for (const file of change.files ?? []) {
              if (file.path) ai.set(file.path, activity);
            }
          }
        } catch {
          // Invalid ChangeSets are reported by their own service; never hide files.
        }
      }
    }
    const walk = (directory: string): WorkspaceFile[] =>
      readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        if (entry.isDirectory() && EXCLUDED_DIRECTORIES.has(entry.name))
          return [];
        const path = join(directory, entry.name);
        if (entry.isDirectory()) return walk(path);
        const projectPath = this.#relative(path);
        let diagnosticCount = 0;
        if (extname(path).toLowerCase() === '.json') {
          jsonFiles.add(path);
          try {
            diagnosticCount = this.#jsonDiagnostics.read(path);
          } catch {
            diagnosticCount = 1;
          }
        }
        return [
          {
            path: projectPath,
            kind: kindFor(projectPath),
            size: statSync(path).size,
            gitStatus: git.get(projectPath) ?? 'clean',
            diagnosticCount,
            aiActivity: ai.get(projectPath) ?? 'none',
          },
        ];
      });
    const files = walk(this.#root).sort((left, right) =>
      left.path.localeCompare(right.path),
    );
    this.#jsonDiagnostics.retain(jsonFiles);
    return files;
  }

  #validate(path: string): unknown {
    const source = this.readText(
      this.#relative(resolveWorkspacePath(this.#root, path)),
    ).source;
    const scene = parseSceneDocument(source, path);
    const descriptors = sceneProjectComponents(this.#root, path);
    return {
      ...this.#validateSceneDocument(scene),
      diagnostics: sceneComponentFieldDiagnostics(scene, descriptors, path),
    };
  }

  #fileOperationBytes(from: string, destination: string): Buffer {
    assertWorkspaceFilePaths(this.#root, [from, destination]);
    const absolute = resolveWorkspacePath(this.#root, from);
    const info = statSync(absolute);
    const limit = destination.endsWith('.model.json') ? MODEL_LIMITS.sourceBytes : 32 * 1024 * 1024;
    if (!info.isFile() || info.size > limit)
      throw new ProjectError('WORKSPACE_FILE_MOVE_BUDGET', '文件超过目标格式的容量上限或不是普通文件。');
    const bytes = readFileSync(absolute);
    if (bytes.length !== info.size)
      throw new ProjectError('WORKSPACE_FILE_CHANGED', '准备操作期间文件已改变。');
    return bytes;
  }

  #commitTextEdits(label: string, before: AuthoringFileState[], after: AuthoringFileState[]): void {
    new MaterialAuthoringService(this.#root).planTextEdits(before, after);
    planComponentFieldDefaults(this.#root, before, after);
    const candidates = new Map(after.map(file => [
      file.path, file.content === null ? null : Buffer.from(file.content),
    ]));
    for (const file of after) {
      if (file.content !== null) this.#validateCandidate(file.path, file.content, candidates);
    }
    this.#transactions.commit(label, before, after);
  }

  #validateFileDestination(path: string, bytes: Buffer): void {
    const text = bytes.toString('utf8');
    if (!Buffer.from(text, 'utf8').equals(bytes))
      throw new ProjectError('WORKSPACE_FILE_NOT_TEXT', 'JSON 目标文件必须使用有效的 UTF-8 编码。');
    this.#validateCandidate(path, text);
  }

  #validateCandidate(
    requestedPath: string,
    content: string,
    candidateFiles?: ReadonlyMap<string, Buffer | null>,
  ): void {
    const path = this.#relative(resolveWorkspacePath(this.#root, requestedPath));
    if (path.endsWith('.animation.json')) {
      assertAnimationSourcePath(path);
      const source = parseAnimationSource(content);
      if (existsSync(resolveWorkspacePath(this.#root, path))) {
        const prior = parseAnimationSource(this.readText(path).source);
        const retained = new Set(
          source.skeletons.flatMap((s) => [s.id, ...s.bones.map((b) => b.id)]),
        );
        const removed = prior.skeletons
          .flatMap((s) => [s.id, ...s.bones.map((b) => b.id)])
          .filter((id) => !retained.has(id));
        if (removed.length) {
          const report = scanAnimationReferences(
            this.#root,
            removed,
            [path],
            candidateFiles,
          );
          if (!report.complete || report.references.length)
            throw new ProjectError(
              'ANIMATION_REFERENCE_IN_USE',
              '骨架删除需要完整且无外部引用的项目扫描。',
              { path, removedIds: removed, ...report },
            );
        }
      }
      if (source.skins.length)
        animationProjectDependencies(source, (dependencyPath) => {
          const absolute = resolveWorkspacePath(this.#root, dependencyPath);
          if (candidateFiles?.has(dependencyPath)) {
            const bytes = candidateFiles.get(dependencyPath);
            return bytes
              ? {
                  path: dependencyPath,
                  source: bytes.toString('utf8'),
                  hash: createHash('sha256').update(bytes).digest('hex'),
                }
              : null;
          }
          return existsSync(absolute) ? this.readText(dependencyPath) : null;
        });
      return;
    }
    if (path === MODEL_PREVIEW_SETTINGS_PATH) {
      assertModelTransactionPaths(this.#root, [path]);
      parseModelPreviewSettings(content);
      return;
    }
    if (path.endsWith('.material.json')) {
      assertModelTransactionPaths(this.#root, [path]);
      parseMaterialSource(content);
      return;
    }
    if (path.endsWith('.model.json')) {
      new ModelAuthoringService(this.#root).path(path);
      const dependencies = loadProjectMaterialDependencies(
        this.#root,
        [parseModelRecipe(content)],
        candidateFiles,
      );
      buildModelArtifact(content, { materialSources: dependencies.sources });
      return;
    }
    const scene = this.#isSceneSource(path, candidateFiles) ? parseSceneDocument(content, path) : undefined;
    if (!scene && extname(path) === '.json') JSON.parse(content);
    validateNativeAuthoringSource(this.#root, path, content, candidateFiles, !!scene);
    if (scene) {
      this.#validateSceneDocument(scene);
      return;
    }
    if (path === 'capabilities/components.json') {
      const custom = parseProjectComponents(content);
      const manifest = readProjectManifest(
        join(this.#root, 'project.aigame.json'),
      );
      const builtIn = new Set(
        capabilitiesFor(manifest.capabilities).flatMap((capability) =>
          capability.components.map((component) => component.type),
        ),
      );
      const collision = custom.find((component) => builtIn.has(component.type));
      if (collision)
        throw new ProjectError(
          'COMPONENT_TYPE_COLLISION',
          `项目 Component 与内置 type 冲突：${collision.type}`,
        );
      return;
    }
  }

  #isSceneSource(path: string, candidates?: ReadonlyMap<string, Buffer | null>): boolean {
    if (/\.(?:game|scene)\.json$/iu.test(path)) return true;
    const projectPath = 'project.aigame.json';
    if (path === projectPath) return false;
    // Entry scenes may use a custom filename. A multi-file edit selects its final manifest.
    try {
      const candidate = candidates?.get(projectPath);
      if (candidate === null) return false;
      const manifest = candidate === undefined
        ? readProjectManifest(join(this.#root, projectPath))
        : parseProjectManifest(candidate.toString('utf8'));
      const target = join(this.#root, path);
      const entry = join(this.#root, manifest.entry.scene);
      if (relative(target, entry) === '') return true;
      if (target.toLowerCase() !== entry.toLowerCase()) return false;
      // A macOS volume can resolve both spellings even when path.relative differs.
      const targetFile = statSync(target, { bigint: true });
      const entryFile = statSync(entry, { bigint: true });
      return targetFile.dev === entryFile.dev && targetFile.ino === entryFile.ino;
    } catch {
      // Other files can still be edited while an absent or invalid manifest is repaired.
      return false;
    }
  }

  #validateSceneDocument(scene: SceneDocument): {
    ok: true;
    kind: string;
    scene: string;
    objects: number;
  } {
    const ids = new Set<string>();
    for (const object of scene.objects) {
      if (ids.has(object.id))
        throw new ProjectError(
          'SCENE_ID_DUPLICATE',
          `对象 ID 重复：${object.id}`,
        );
      ids.add(object.id);
    }
    for (const object of scene.objects) {
      if (object.parentId && !ids.has(object.parentId))
        throw new ProjectError(
          'SCENE_PARENT_NOT_FOUND',
          `父对象不存在：${object.parentId}`,
        );
    }
    return {
      ok: true,
      kind: 'aigame/scene',
      scene: scene.id,
      objects: scene.objects.length,
    };
  }

  #runGit(args: string[], code: string): string {
    const result = spawnSync('git', args, {
      cwd: this.#root,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 10_000,
      maxBuffer: MAX_TEXT_BYTES,
    });
    if (result.status !== 0) {
      throw new ProjectError(
        code,
        result.stderr.trim() || result.stdout.trim() || 'Git 命令失败。',
        { args, status: result.status },
      );
    }
    return result.stdout;
  }

  #runtimeOptions(
    command: 'runtime.start' | 'test.run' | 'runtime.run_replay',
    args: Record<string, unknown>,
    scene: string,
  ): RunProjectOptions {
    let replay: Partial<RunProjectOptions> = {};
    let replayPath: string | null = null;
    let testFile: string | undefined;
    let assertions: RuntimeTestAssertion[] = [];
    if (command === 'runtime.run_replay') {
      replayPath = stringValue(
        args.replay ?? 'replays/smoke.input.json',
        'replay',
      );
    } else if (command === 'test.run') {
      const discovered = this.#listFiles().filter(
        (file) => file.kind === 'test',
      );
      if (args.test === undefined && discovered.length === 0)
        throw new ProjectError(
          'TEST_SUITE_EMPTY',
          '项目中没有可运行的测试；不会把零测试报告为通过。',
        );
      if (args.test === undefined && discovered.length > 1)
        throw new ProjectError(
          'TEST_SELECTION_REQUIRED',
          '项目包含多个测试，请由测试面板逐项运行或指定 test 路径。',
          { tests: discovered.map((file) => file.path) },
        );
      const testPath = stringValue(args.test ?? discovered[0]?.path, 'test');
      if (kindFor(testPath) !== 'test')
        throw new ProjectError(
          'TEST_FILE_NOT_RUNNABLE',
          '请选择 .test.json 测试定义；场景 fixture 不是可运行测试。',
        );
      testFile = testPath;
      if (!existsSync(resolveWorkspacePath(this.#root, testPath)))
        throw new ProjectError('TEST_FILE_MISSING', `测试不存在：${testPath}`);
      if (existsSync(resolveWorkspacePath(this.#root, testPath))) {
        const test = JSON.parse(
          readFileSync(resolveWorkspacePath(this.#root, testPath), 'utf8'),
        ) as Partial<Omit<RunProjectOptions, 'assertions'>> & {
          replay?: string;
          assertions?: unknown;
        };
        const {
          replay: testReplay,
          assertions: rawAssertions,
          ...testOptions
        } = test;
        replayPath = testReplay ?? null;
        replay = testOptions;
        assertions = parseRuntimeAssertions(rawAssertions);
      }
    } else if (args.replay !== undefined) {
      replayPath = stringValue(args.replay, 'replay');
    }
    if (replayPath) {
      if (!existsSync(resolveWorkspacePath(this.#root, replayPath)))
        throw new ProjectError(
          'SCRIPT_REPLAY_MISSING',
          `Replay 不存在：${replayPath}`,
        );
      replay = {
        ...replay,
        ...(JSON.parse(
          readFileSync(resolveWorkspacePath(this.#root, replayPath), 'utf8'),
        ) as Partial<RunProjectOptions>),
      };
    }
    const ticksValue =
      args.ticks ?? replay.ticks ?? (command === 'runtime.start' ? 60 : 1);
    const seedValue = args.seed ?? replay.seed ?? this.#runtime.seed;
    const ticks = integer(ticksValue, 'ticks');
    const seed = integer(seedValue, 'seed');
    if (ticks < 1 || seed < 0)
      throw new ProjectError(
        'SCRIPT_RUNTIME_RANGE_INVALID',
        'ticks 必须大于零，seed 必须为非负整数。',
      );
    return {
      ...replay,
      ...(command === 'test.run' ? { assertions, testFile } : {}),
      scene:
        args.scene === undefined && typeof replay.scene === 'string'
          ? replay.scene
          : scene,
      ticks,
      seed,
      commands: (args.commands ??
        replay.commands ??
        []) as RunProjectOptions['commands'],
      inputs: (args.inputs ??
        replay.inputs ??
        []) as RunProjectOptions['inputs'],
      saveReceiptInputs: (args.saveReceiptInputs ??
        replay.saveReceiptInputs) as RunProjectOptions['saveReceiptInputs'],
      controls: (args.controls ??
        replay.controls ??
        []) as RunProjectOptions['controls'],
      expectedHashes: (args.expectedHashes ??
        replay.expectedHashes ??
        []) as RunProjectOptions['expectedHashes'],
      breakpoints: this.#breakpoints,
      watches: this.#watches,
    };
  }

  #publishRuntime(): void {
    this.#runtimeObserver?.(structuredClone(this.#runtime));
    const publication = this.#runtimePublication;
    if (publication)
      publication.observer(publication.encoder.encode(this.#runtime));
  }

  #relative(path: string): string {
    return relative(this.#root, path).replaceAll('\\', '/');
  }
}

const ASYNC_RUNTIME_COMMANDS = new Set([
  ...SCRIPT_DEBUG_COMMANDS,...WORLD_COMMANDS,
  SCRIPT_DEBUG_PROGRESS_COMMAND,
  SCRIPT_DEBUG_SAVE_COMMAND,
  'runtime.read_costs',
  ...PLAYER_DIAGNOSTIC_COMMANDS,
  ...NATIVE_PREVIEW_COMMANDS,
  'capability.test.run',
  'runtime.switch_scene',
  'runtime.export_input_log',
  'runtime.start',
  'test.run',
  'runtime.run_replay',
  'runtime.resume',
  'runtime.restart',
  'runtime.advance_ticks',
  'runtime.step_tick',
  'runtime.navigate_checkpoint',
  'runtime.hot_reload',
]);
