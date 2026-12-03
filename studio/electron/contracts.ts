import type { NativeUiPresentationPublication } from '../contracts/native-ui-view-v2.ts';
import type { CopilotConversationBinding } from './copilot-conversation-binding.ts';
import type { RuntimePublicationDelivery } from '../workspace/native-runtime-controller-transport.ts';
import type { CommandResult } from '../contracts/commands/result.ts';
import type {
  ExternalArtConfig,
  ExternalArtProbe,
  ExternalArtJob,
  MpfbCharacterSpec,
} from '../contracts/external-art.ts';
import type {
  AssetCandidateModelPreview,
  AssetCandidateModelPreviewRequest,
} from '../contracts/asset-candidate-preview.ts';
import type {
  AssetImportReview,
  AssetImportReviewRequest,
  AssetImportReviewConfirm,
  AssetImportReviewCancel,
} from '../contracts/asset-import-review.ts';
import type { ChangeSetResourceReview } from '../contracts/changeset-resource-review.ts';
export type ChangeSetResourceModelReview =
  import('../workspace/changesets/preview-protocol.ts').ChangeSetResourceModelGeometryOutput['review'];
import type {
  AnimationQueryRequest,
  AnimationQueryProgress,
} from '../contracts/commands/animation-queries.ts';
import type {
  StudioChangeSet,
  ChangeSetFileReviewInput,
  ChangeSetFileReview,
} from '../contracts/commands/changesets.ts';
import type {
  ChangeSetRefresh,
  SelectedChangeSet,
} from '../contracts/changeset-refresh.ts';
import type {
  AssetJobKind,
  AssetProviderHealth,
  StudioAssetJob,
} from '../contracts/commands/asset-jobs.ts';
import type {
  AnimationImportInspectionRequest,
  AnimationResourcePreviewRequest,
  AnimationResourcePreview,
} from './model-import-preview-requests.ts';
import type { ModelTexturePreview } from '../model/model-types.ts';
import type { CopilotProjectAttachment } from './copilot-project-input.ts';
import type {
  ModelImportPreview,
  ModelImportPreviewRequest,
  ModelImportPreviewProgress,
  ModelImportInspection,
  ModelImportSelection,
  ModelImportSelectionRequest,
  ModelImportInspectionRequest,
  ModelImportReimportRequest,
  ModelImportReimport,
  ModelImportInspectionProgress,
  ModelResourcePreview,
  ModelResourcePreviewRequest,
  ModelResourcePreviewProgress,
} from './model-import-preview-requests.ts';
import type {
  CreateProjectRequest,
  DoctorReport,
  ProjectSummary,
} from '../contracts/project.ts';
import type {
  CodexStudioState,
  CodexTurnMode,
} from './codex-process-manager.ts';
import type {
  WorkspaceCommandResult,
  WorkspaceSnapshot,
  WorkspaceMetadataSnapshot,
  StudioWorkspaceState,
} from '../workspace/workspace-types.ts';
import type { ProjectReferenceIndex } from '../workspace/studio-language-service.ts';

import type {
  GameBuildProfile,
  GameBuildReport,
} from '../workspace/studio-game-build-service.ts';
import type {
  StudioSettingsScope,
  StudioSettingsSnapshot,
} from '../settings/studio-settings-service.ts';
import type { CredentialSummary } from '../settings/credential-vault-service.ts';
import type { PackageVerification } from '../workspace/game-package-verification.ts';
import type { CredentialProviderDefinition } from '../settings/credential-provider-definitions.ts';
import type { ProviderModelCatalog } from '../settings/provider-model-catalog-service.ts';
import type { ThreadGoalStatus } from '../../generated/codex-app-server/v2/ThreadGoalStatus.ts';

export type WorkbenchReviewRequest =
  import('./workbench-review-flow.ts').WorkbenchReviewRequest;
export type WorkbenchReviewHost =
  import('./workbench-change-review.ts').WorkbenchChangeReview;
export type WorkbenchReviewFile =
  import('./workbench-change-review.ts').WorkbenchReviewFile;
export const IPC_CHANNELS = {
  externalArtGetConfig: 'studio:external-art:get-config',
  externalArtSaveConfig: 'studio:external-art:save-config',
  externalArtBrowsePath: 'studio:external-art:browse-path',
  externalArtProbe: 'studio:external-art:probe',
  externalArtStart: 'studio:external-art:start',
  externalArtListJobs: 'studio:external-art:list-jobs',
  externalArtCancel: 'studio:external-art:cancel',
  sharedAssetRequest: 'studio:shared-assets:request',
  sharedAssetConnections: 'studio:shared-assets:connections',
  sharedAssetConnect: 'studio:shared-assets:connect',
  sharedAssetDisconnect: 'studio:shared-assets:disconnect',
  sharedAssetSourceChoose: 'studio:shared-assets:source-choose',
  sharedAssetSourceDraft: 'studio:shared-assets:source-draft',
  sharedAssetProject: 'studio:shared-assets:project',
  sharedAssetPrepare: 'studio:shared-assets:prepare',
  sharedEnvironmentPrepare: 'studio:shared-assets:environment-prepare',
  sharedEffectPrepare: 'studio:shared-assets:effect-prepare',
  sharedEnvironmentPreview: 'studio:shared-assets:environment-preview',
  sharedAssetConfirm: 'studio:shared-assets:confirm',
  sharedAssetDeletePreview: 'studio:shared-assets:delete-preview',
  sharedAssetDeleteConfirm: 'studio:shared-assets:delete-confirm',
  sharedAssetCancel: 'studio:shared-assets:cancel',
  changeSetRequestApproval: 'studio:changeset:request-approval',
  changeSetReviewChanged: 'studio:changeset:review-changed',
  changeSetReviewAction: 'studio:changeset:review-action',
  appGetInfo: 'studio:app:get-info',
  windowGetState: 'studio:window:get-state',
  windowMinimize: 'studio:window:minimize',
  windowToggleMaximize: 'studio:window:toggle-maximize',
  windowClose: 'studio:window:close',
  windowSetCloseState: 'studio:window:set-close-state',
  windowState: 'studio:window:state',
  projectChooseParent: 'studio:project:choose-parent',
  projectChooseExisting: 'studio:project:choose-existing',
  projectCreate: 'studio:project:create',
  projectOpen: 'studio:project:open',
  projectClose: 'studio:project:close',
  projectRecent: 'studio:project:recent',
  projectDoctor: 'studio:project:doctor',
  projectCurrent: 'studio:project:current',
  projectProgress: 'studio:project:progress',
  settingsGet: 'studio:settings:get',
  settingsClearTemporaryFiles: 'studio:settings:clear-temporary-files',
  settingsUpdate: 'studio:settings:update',
  settingsReset: 'studio:settings:reset',
  credentialList: 'studio:credential:list',
  credentialSet: 'studio:credential:set',
  credentialRemove: 'studio:credential:remove',
  credentialProviderList: 'studio:credential-provider:list',
  credentialModelDiscover: 'studio:credential-model:discover',
  codexGetState: 'studio:codex:get-state',
  codexLoadOlderHistory: 'studio:codex:load-older-history',
  codexLogin: 'studio:codex:login',
  codexLogout: 'studio:codex:logout',
  codexDecideApproval: 'studio:codex:decide-approval',
  codexStartTurn: 'studio:codex:start-turn',
  codexImportAttachment: 'studio:codex:import-attachment',
  codexSetModel: 'studio:codex:set-model',
  codexRefreshModels: 'studio:codex:refresh-models',
  codexSetReasoningEffort: 'studio:codex:set-reasoning-effort',
  codexSetPermission: 'studio:codex:set-permission',
  codexSetDevelopmentPolicy: 'studio:codex:set-development-policy',
  codexRetryTurn: 'studio:codex:retry-turn',
  codexCreateConversation: 'studio:codex:create-conversation',
  codexSelectConversation: 'studio:codex:select-conversation',
  codexSetGoal: 'studio:codex:set-goal',
  codexAuthorizeGoalChanges: 'studio:codex:authorize-goal-changes',
  codexSetGoalStatus: 'studio:codex:set-goal-status',
  codexStopGoal: 'studio:codex:stop-goal',
  codexClearGoal: 'studio:codex:clear-goal',
  codexInterruptTurn: 'studio:codex:interrupt-turn',
  codexState: 'studio:codex:state',
  workspaceSnapshot: 'studio:workspace:snapshot',
  workspaceMetadata: 'studio:workspace:metadata',
  workspaceProjectReferences: 'studio:workspace:project-references',
  workspaceReadText: 'studio:workspace:read-text',
  workspaceSceneResourceContext: 'studio:workspace:scene-resource-context',
  workspaceSceneRenderPreview: 'studio:workspace:scene-render-preview',
  workspaceSceneRenderView: 'studio:workspace:scene-render-view',
  workspaceSceneRenderPick: 'studio:workspace:scene-render-pick',
  workspaceSceneRenderTransform: 'studio:workspace:scene-render-transform',
  workspaceSceneRenderSource: 'studio:workspace:scene-render-source',
  workspaceSceneRenderRetired: 'studio:workspace:scene-render-retired',
  workspaceGetState: 'studio:workspace:get-state',
  workspaceSetState: 'studio:workspace:set-state',
  workspaceExecute: 'studio:workspace:execute',
  workspaceRuntimeControl: 'studio:workspace:runtime-control',
  workspacePlayerDiagnostic: 'studio:workspace:player-diagnostic',
  workspaceNativePreview: 'studio:workspace:native-preview',
  workspaceNativeUi: 'studio:workspace:native-ui',
  workspaceNativeUiResource: 'studio:workspace:native-ui-resource',
  workspaceNativeUiResourceReceived:
    'studio:workspace:native-ui-resource-received',
  workspaceNativeUiFontVerification:
    'studio:workspace:native-ui-font-verification',
  workspaceNativeUiState: 'studio:workspace:native-ui-state',
  workspaceNativeUiWatch: 'studio:workspace:native-ui-watch',
  workspaceNativeUiAck: 'studio:workspace:native-ui-ack',
  workspaceRuntimeInput: 'studio:workspace:runtime-input',
  workspaceRuntimeState: 'studio:workspace:runtime-state',
  workspaceRuntimeBridgeWatch: 'studio:workspace:runtime-bridge-watch',
  workspaceRuntimeRefresh: 'studio:workspace:runtime-refresh',
  workspaceRuntimePortOpen: 'studio:workspace:runtime-port-open',
  workspaceRuntimePortClose: 'studio:workspace:runtime-port-close',
  workspaceRuntimePortReady: 'studio:workspace:runtime-port-ready',
  workspaceRuntimePortClosed: 'studio:workspace:runtime-port-closed',
  workspaceExternalChange: 'studio:workspace:external-change',
  workspaceImportAsset: 'studio:workspace:import-asset',
  workspaceAssetPreview: 'studio:workspace:asset-preview',
  workspaceAnimationUploadResource:
    'studio:workspace:animation-upload-resource',
  workspaceFrameImageUploadResource:
    'studio:workspace:frame-image-upload-resource',
  workspaceControllerUploadResource:
    'studio:workspace:controller-upload-resource',
  workspaceMeshUploadResource: 'studio:workspace:mesh-upload-resource',
  workspaceStaticUploadResource: 'studio:workspace:static-upload-resource',
  workspaceNativeAudioResource: 'studio:workspace:native-audio-resource',
  workspaceNativeImageResource: 'studio:workspace:native-image-resource',
  workspaceAnimationResourcePreview:
    'studio:workspace:animation-resource-preview',
  workspaceAnimationImportInspect: 'studio:workspace:animation-import-inspect',
  workspaceAnimationQuery: 'studio:workspace:animation-query',
  workspaceAnimationQueryProgress: 'studio:workspace:animation-query-progress',
  workspaceModelResourcePreview: 'studio:workspace:model-resource-preview',
  workspaceModelResourcePreviewProgress:
    'studio:workspace:model-resource-preview-progress',
  workspaceModelResourcePreviewCancel:
    'studio:workspace:model-resource-preview-cancel',
  workspaceModelTexturePreview: 'studio:workspace:model-texture-preview',
  workspaceModelImportPreview: 'studio:workspace:model-import-preview',
  workspaceModelImportInspect: 'studio:workspace:model-import-inspect',
  workspaceModelImportReimport: 'studio:workspace:model-import-reimport',
  workspaceModelImportSelect: 'studio:workspace:model-import-select',
  workspaceModelImportInspectProgress:
    'studio:workspace:model-import-inspect-progress',
  workspaceModelImportPreviewCancel:
    'studio:workspace:model-import-preview-cancel',
  workspaceModelImportPreviewProgress:
    'studio:workspace:model-import-preview-progress',
  changeSetList: 'studio:changeset:list',
  changeSetReadSelected: 'studio:changeset:read-selected',
  changeSetReadFileReview: 'studio:changeset:read-file-review',
  changeSetReadResourceReview: 'studio:changeset:read-resource-review',
  changeSetReadResourceModelReview:
    'studio:changeset:read-resource-model-review',
  changeSetPropose: 'studio:changeset:propose',
  changeSetProposeRollback: 'studio:changeset:propose-rollback',
  changeSetApprove: 'studio:changeset:approve',
  changeSetReject: 'studio:changeset:reject',
  changeSetRejectionFeedback: 'studio:changeset:rejection-feedback',
  changeSetChanged: 'studio:changeset:changed',
  changeSetApply: 'studio:changeset:apply',
  changeSetTest: 'studio:changeset:test',
  changeSetRollback: 'studio:changeset:rollback',
  assetJobList: 'studio:asset-job:list',
  assetJobSubmit: 'studio:asset-job:submit',
  assetJobRun: 'studio:asset-job:run',
  assetJobRetry: 'studio:asset-job:retry',
  assetJobCancel: 'studio:asset-job:cancel',
  assetProviderList: 'studio:asset-provider:list',
  assetProviderEstimate: 'studio:asset-provider:estimate',
  assetImportReviewPrepare: 'studio:asset-import-review:prepare',
  assetImportReviewConfirm: 'studio:asset-import-review:confirm',
  assetImportReviewCancel: 'studio:asset-import-review:cancel',
  assetCandidatePreview: 'studio:asset-candidate:preview',
  assetCandidateModelPreview: 'studio:asset-candidate:model-preview',
  assetCandidateReject: 'studio:asset-candidate:reject',
  assetCandidateRegenerate: 'studio:asset-candidate:regenerate',
  assetJobReconcile: 'studio:asset-job:reconcile',
  gameBuild: 'studio:game-build:run',
  androidBuildStatus: 'studio:android-build:status',
  androidBuildSaveSdk: 'studio:android-build:save-sdk',
  androidBuildInstallSdk: 'studio:android-build:install-sdk',
  androidBuildChooseTool: 'studio:android-build:choose-tool',
  androidBuildRun: 'studio:android-build:run',
  androidBuildReveal: 'studio:android-build:reveal',
  gameBuildReadReport: 'studio:game-build:read-report',
  gameBuildVerify: 'studio:game-build:verify-package',
} as const;

export type AppInfo = {
  name: string;
  version: string;
  platform: string;
  electron: string;
  rendererRecovery: {
    count: number;
    reason: string;
    recoveredAt: string;
  } | null;
};

export type StudioWindowState = {
  maximized: boolean;
  fullScreen: boolean;
};

export type StudioCloseState = {
  dirtyDocuments: number;
  runtimeActive: boolean;
  buildActive: boolean;
  agentActive: boolean;
};

export type ProjectLoadProgress = {
  operation: 'create' | 'open';
  stage: 'choosing' | 'validating' | 'workspace' | 'codex' | 'finalizing';
  message: string;
  path: string | null;
};

export type StudioDesktopApi = {
  externalArt: {
    getConfig(): Promise<CommandResult<ExternalArtConfig>>;
    saveConfig(
      config: ExternalArtConfig,
    ): Promise<CommandResult<ExternalArtConfig>>;
    browsePath(
      kind: 'blender' | 'mpfb' | 'assets',
    ): Promise<CommandResult<string | null>>;
    probe(): Promise<CommandResult<ExternalArtProbe>>;
    start(input: {
      projectRoot: string;
      spec: MpfbCharacterSpec;
    }): Promise<CommandResult<ExternalArtJob>>;
    listJobs(projectRoot: string): Promise<CommandResult<ExternalArtJob[]>>;
    cancel(input: {
      projectRoot: string;
      id: string;
    }): Promise<CommandResult<ExternalArtJob>>;
  };
  app: {
    getInfo(): Promise<CommandResult<AppInfo>>;
  };
  window: {
    getState(): Promise<CommandResult<StudioWindowState>>;
    minimize(): Promise<CommandResult<StudioWindowState>>;
    toggleMaximize(): Promise<CommandResult<StudioWindowState>>;
    close(): Promise<CommandResult<null>>;
    setCloseState(state: StudioCloseState): Promise<CommandResult<null>>;
    onState(listener: (state: StudioWindowState) => void): () => void;
  };
  projects: {
    chooseParentDirectory(): Promise<CommandResult<string | null>>;
    chooseExistingProject(): Promise<CommandResult<string | null>>;
    create(
      request: CreateProjectRequest,
    ): Promise<CommandResult<ProjectSummary>>;
    open(path: string): Promise<CommandResult<ProjectSummary>>;
    close(): Promise<CommandResult<null>>;
    recent(): Promise<CommandResult<string[]>>;
    doctor(): Promise<CommandResult<DoctorReport>>;
    current(): Promise<CommandResult<ProjectSummary | null>>;
    onProgress(listener: (progress: ProjectLoadProgress) => void): () => void;
  };
  settings: {
    clearTemporaryFiles(): Promise<CommandResult<{ cleared: boolean }>>;
    get(
      scope: StudioSettingsScope,
    ): Promise<CommandResult<StudioSettingsSnapshot>>;
    update(
      scope: StudioSettingsScope,
      patch: Record<string, unknown>,
    ): Promise<CommandResult<StudioSettingsSnapshot>>;
    reset(
      scope: StudioSettingsScope,
    ): Promise<CommandResult<StudioSettingsSnapshot>>;
    credentials: {
      providers(): Promise<CommandResult<CredentialProviderDefinition[]>>;
      list(): Promise<CommandResult<CredentialSummary[]>>;
      set(input: {
        id?: string;
        provider: string;
        label: string;
        configuration?: Record<string, string>;
        secrets?: Record<string, string>;
      }): Promise<CommandResult<CredentialSummary>>;
      remove(id: string): Promise<CommandResult<boolean>>;
      discoverModels(input: {
        providerId: string;
        credentialId: string;
        refresh?: boolean;
      }): Promise<CommandResult<ProviderModelCatalog>>;
    };
  };
  codex: {
    importAttachment(
      projectRoot: string,
      input: { name: string; base64: string },
    ): Promise<
      CommandResult<{ path: string; name: string; kind: 'image' | 'reference' }>
    >;
    getState(): Promise<CommandResult<CodexStudioState>>;
    loadOlderHistory(
      binding: CopilotConversationBinding,
    ): Promise<CommandResult<CodexStudioState>>;
    login(): Promise<CommandResult<CodexStudioState>>;
    logout(): Promise<CommandResult<CodexStudioState>>;
    decideApproval(
      id: string | number,
      decision: 'accept' | 'decline',
      binding: CopilotConversationBinding,
    ): Promise<CommandResult<CodexStudioState>>;
    startTurn(
      mode: CodexTurnMode,
      prompt: string,
      attachments: readonly CopilotProjectAttachment[],
      goalTokenBudget: number | null,
      binding: import('./copilot-conversation-binding.ts').CopilotConversationBinding,
    ): Promise<CommandResult<CodexStudioState>>;
    setModel(
      model: string,
      binding: CopilotConversationBinding,
    ): Promise<CommandResult<CodexStudioState>>;
    setReasoningEffort(
      effort: string,
      binding: CopilotConversationBinding,
    ): Promise<CommandResult<CodexStudioState>>;
    refreshModels(
      mode?: 'manual' | 'if-stale',
    ): Promise<CommandResult<CodexStudioState>>;
    setPermission(
      permission: import('./development-execution-policy.ts').NativePermissionMode,
      binding: CopilotConversationBinding,
    ): Promise<CommandResult<CodexStudioState>>;
    setDevelopmentPolicy(input: {
      projectRoot: string;
      mode: 'read-only' | 'manual' | 'project-auto';
      expectedRevision: number;
    }): Promise<CommandResult<CodexStudioState>>;
    retryTurn(
      binding: CopilotConversationBinding,
    ): Promise<CommandResult<CodexStudioState>>;
    createConversation(
      binding: CopilotConversationBinding,
    ): Promise<CommandResult<CodexStudioState>>;
    selectConversation(
      threadId: string,
      binding: CopilotConversationBinding,
    ): Promise<CommandResult<CodexStudioState>>;
    setGoal(
      objective: string,
      tokenBudget?: number | null,
    ): Promise<CommandResult<CodexStudioState>>;
    authorizeGoalChanges(
      enabled: boolean,
    ): Promise<CommandResult<CodexStudioState>>;
    setGoalStatus(
      status: ThreadGoalStatus,
      binding: CopilotConversationBinding,
    ): Promise<CommandResult<CodexStudioState>>;
    stopGoal(
      binding: CopilotConversationBinding,
    ): Promise<CommandResult<CodexStudioState>>;
    clearGoal(
      binding: CopilotConversationBinding,
    ): Promise<CommandResult<CodexStudioState>>;
    interruptTurn(
      binding: CopilotConversationBinding,
    ): Promise<CommandResult<CodexStudioState>>;
    onState(listener: (state: CodexStudioState) => void): () => void;
  };
  assetLibraries: import('../contracts/library-manager.ts').LibraryManagerApi;
  workspace: {
    snapshot(): Promise<CommandResult<WorkspaceSnapshot>>;
    metadata(): Promise<CommandResult<WorkspaceMetadataSnapshot>>;
    projectReferences(): Promise<CommandResult<ProjectReferenceIndex>>;
    sceneResourceContext(
      path: string,
      projectRoot: string,
    ): Promise<
      CommandResult<
        import('../contracts/scene-resource-context.ts').SceneResourceContext
      >
    >;
    sceneRenderPreview(
      input: import('../contracts/scene-render-preview.ts').SceneRenderPreviewRequest,
      projectRoot: string,
    ): Promise<
      CommandResult<
        import('../contracts/scene-render-preview.ts').SceneRenderPreview
      >
    >;
    sceneRenderView(
      input: import('../contracts/scene-render-preview.ts').SceneRenderViewRequest,
      projectRoot: string,
    ): Promise<
      CommandResult<
        import('../contracts/scene-render-preview.ts').SceneRenderPreview
      >
    >;
    sceneRenderSource(
      input: import('../contracts/scene-render-preview.ts').SceneSourceRequest,
      projectRoot: string,
    ): Promise<
      CommandResult<
        import('../contracts/scene-render-preview.ts').SceneSourceResult
      >
    >;
    sceneRenderTransform(
      input: import('../contracts/scene-render-preview.ts').SceneTransformRequest,
      projectRoot: string,
    ): Promise<
      CommandResult<
        import('../contracts/scene-render-preview.ts').SceneRenderPreview
      >
    >;
    sceneRenderPick(
      input: import('../contracts/scene-render-preview.ts').ScenePickRequest,
      projectRoot: string,
    ): Promise<
      CommandResult<
        import('../contracts/scene-render-preview.ts').ScenePickResult
      >
    >;
    onSceneRenderRetired(
      listener: (
        event: import('../contracts/scene-render-preview.ts').SceneRenderRetired,
      ) => void,
    ): () => void;
    readText(
      path: string,
      projectRoot?: string,
    ): Promise<CommandResult<{ path: string; source: string; hash: string }>>;
    getState(): Promise<CommandResult<StudioWorkspaceState>>;
    setState(
      state: StudioWorkspaceState,
    ): Promise<CommandResult<StudioWorkspaceState>>;
    execute(
      command: string,
      input?: Record<string, unknown>,
      projectRoot?: string,
    ): Promise<CommandResult<WorkspaceCommandResult>>;
    controlRuntime(
      projectRoot: string,
      command: import('./runtime-control-bridge.ts').StudioRuntimeControl,
      input?: Record<string, unknown>,
    ): Promise<
      CommandResult<
        import('./runtime-control-bridge.ts').StudioRuntimeControlReceipt
      >
    >;
    subscribeNativeUi(
      this: void,
      projectRoot: string,
      token: string,
      listener: (value: NativeUiPresentationPublication) => void,
    ): Promise<() => void>;
    nativePreview(
      projectRoot: string,
      command: string,
      input?: Record<string, unknown>,
    ): Promise<
      CommandResult<
        import('../contracts/native-preview.ts').NativePreviewStatus
      >
    >;
    playerDiagnostic(
      projectRoot: string,
      command: string,
      input: Record<string, unknown>,
    ): Promise<CommandResult<unknown>>;
    nativeUi(
      projectRoot: string,
      command: string,
      input: Record<string, unknown>,
    ): Promise<CommandResult<unknown>>;
    nativeUiResource(
      projectRoot: string,
      token: string,
      id: string,
    ): Promise<
      CommandResult<
        import('../contracts/native-ui-presentation-resource-v2.ts').NativeUiPresentationResourceV2
      >
    >;
    nativeUiFontVerification(
      projectRoot: string,
      token: string,
      id: string,
    ): Promise<
      CommandResult<
        import('../contracts/native-ui-presentation-resource-v2.ts').NativeUiFontVerificationV2
      >
    >;
    runtimeInput(
      input: {
        tick?: number;
        action: string;
        value: number;
        source: 'keyboard' | 'pointer' | 'gamepad' | 'replay' | 'automation';
      },
      expected?: { projectRoot: string; sessionId: string; generation: number },
    ): Promise<
      CommandResult<{
        tick: number;
        action: string;
        value: number;
        source: 'keyboard' | 'pointer' | 'gamepad' | 'replay' | 'automation';
      }>
    >;
    onRuntimeState(
      listener: (runtime: WorkspaceSnapshot['runtime']) => void,
    ): () => void;
    onRuntimePublication(
      listener: (update: RuntimePublicationDelivery) => void,
    ): () => void;
    refreshRuntimePublication(): Promise<CommandResult<void>>;
    openRuntimePublicationPort(
      id: string,
      projectRoot: string,
    ): Promise<CommandResult<void>>;
    closeRuntimePublicationPort(id: string): Promise<CommandResult<void>>;
    onExternalChange(listener: (path: string) => void): () => void;
    importAsset(): Promise<CommandResult<WorkspaceCommandResult | null>>;
    nativeAudioResource(
      path: string,
      expectedHash: string,
      projectRoot: string,
    ): Promise<
      CommandResult<import('./native-audio-resource.ts').NativeAudioResource>
    >;
    nativeImageResource(
      path: string,
      expectedHash: string,
      projectRoot: string,
    ): Promise<
      CommandResult<import('./native-image-resource.ts').NativeImageResource>
    >;
    animationUploadResource(
      target: import('../contracts/native-player-animation-upload-source.ts').AnimationUploadSourceTarget,
      projectRoot: string,
      sessionId: string,
    ): Promise<
      CommandResult<
        import('./static-upload-resource.ts').AnimationUploadResource
      >
    >;
    frameImageUploadResource(
      target: import('../contracts/native-player-frame-image-source.ts').FrameImageSourceTarget,
      projectRoot: string,
    ): Promise<
      CommandResult<
        import('./static-upload-resource.ts').FrameImageUploadResource
      >
    >;
    controllerUploadResource(
      target: import('../contracts/native-player-controller-upload-source.ts').ControllerUploadSourceTarget,
      projectRoot: string,
    ): Promise<
      CommandResult<
        import('./static-upload-resource.ts').ControllerUploadResource
      >
    >;
    meshUploadResource(
      target: import('../contracts/native-player-mesh-upload-source.ts').MeshUploadResourceTarget,
      projectRoot: string,
    ): Promise<
      CommandResult<import('./static-upload-resource.ts').MeshUploadResource>
    >;
    staticUploadResource(
      target: import('../contracts/native-player-static-upload-source.ts').StaticUploadSourceTarget,
      projectRoot: string,
    ): Promise<
      CommandResult<import('./static-upload-resource.ts').StaticUploadResource>
    >;
    assetPreview(
      path: string,
      projectRoot?: string,
    ): Promise<CommandResult<{ path: string; dataUrl: string }>>;
    modelTexturePreview(
      resourceId: string,
      expectedSha256: string,
    ): Promise<CommandResult<ModelTexturePreview>>;
    animationResourcePreview(
      input: AnimationResourcePreviewRequest,
    ): Promise<CommandResult<AnimationResourcePreview>>;
    animationImportInspect(
      input: AnimationImportInspectionRequest,
    ): Promise<CommandResult<WorkspaceCommandResult>>;
    animationQuery(
      input: AnimationQueryRequest,
    ): Promise<CommandResult<WorkspaceCommandResult>>;
    onAnimationQueryProgress(
      listener: (event: AnimationQueryProgress) => void,
    ): () => void;
    modelResourcePreview(
      input: ModelResourcePreviewRequest,
    ): Promise<CommandResult<ModelResourcePreview>>;
    modelResourcePreviewCancel(
      requestId: string,
    ): Promise<CommandResult<boolean>>;
    onModelResourcePreviewProgress(
      listener: (event: ModelResourcePreviewProgress) => void,
    ): () => void;
    modelImportInspect(
      input: ModelImportInspectionRequest,
    ): Promise<CommandResult<ModelImportInspection>>;
    modelImportReimport(
      input: ModelImportReimportRequest,
    ): Promise<CommandResult<ModelImportReimport>>;
    modelImportSelect(
      input: ModelImportSelectionRequest,
    ): Promise<CommandResult<ModelImportSelection | null>>;
    onModelImportInspectProgress(
      listener: (event: ModelImportInspectionProgress) => void,
    ): () => void;
    modelImportPreview(
      input: ModelImportPreviewRequest,
    ): Promise<CommandResult<ModelImportPreview>>;
    cancelModelImportPreview(
      requestId: string,
    ): Promise<CommandResult<boolean>>;
    onModelImportPreviewProgress(
      listener: (event: ModelImportPreviewProgress) => void,
    ): () => void;
    assetJobs: {
      list(): Promise<CommandResult<StudioAssetJob[]>>;
      submit(input: {
        kind: AssetJobKind;
        providerId?: string;
        credentialRef?: string;
        modelId?: string;
        parameters?: Record<string, string | number | boolean>;
        prompt: string;
        outputName: string;
        variants?: number;
      }): Promise<CommandResult<StudioAssetJob>>;
      run(id: string): Promise<CommandResult<StudioAssetJob>>;
      retry(id: string): Promise<CommandResult<StudioAssetJob>>;
      cancel(id: string): Promise<CommandResult<StudioAssetJob>>;
      providers(): Promise<CommandResult<AssetProviderHealth[]>>;
      estimate(input: {
        kind?: AssetJobKind;
        providerId: string;
        modelId?: string;
        variants?: number;
      }): Promise<
        CommandResult<{
          providerId: string;
          modelId: string;
          variants: number;
          currency: 'CNY';
          estimatedCostCny: number;
          costConfigured: boolean;
        }>
      >;
      prepareImportReview(
        input: AssetImportReviewRequest,
      ): Promise<CommandResult<AssetImportReview>>;
      confirmImportReview(
        input: AssetImportReviewConfirm,
      ): Promise<CommandResult<StudioAssetJob>>;
      cancelImportReview(
        input: AssetImportReviewCancel,
      ): Promise<CommandResult<{ cancelled: boolean }>>;
      preview(
        id: string,
        candidateId: string,
      ): Promise<
        CommandResult<{
          candidate: StudioAssetJob['candidates'][number];
          dataUrl: string;
        }>
      >;
      modelPreview(
        input: AssetCandidateModelPreviewRequest,
      ): Promise<CommandResult<AssetCandidateModelPreview>>;
      reject(
        id: string,
        candidateId: string,
        reason: string,
      ): Promise<CommandResult<StudioAssetJob>>;
      regenerate(
        id: string,
        candidateId: string,
        instruction: string,
      ): Promise<CommandResult<StudioAssetJob>>;
      reconcile(
        id: string,
        outcome: 'confirmed-not-run' | 'confirmed-run',
      ): Promise<CommandResult<StudioAssetJob>>;
    };
    builds: {
      androidStatus(): Promise<CommandResult<import('../contracts/android-build.ts').AndroidBuildStatus>>;
      androidSaveSdkVersions(versions: import('../contracts/android-build.ts').AndroidSdkVersions, expectedConfigHash: string | null,
        source: import('../contracts/source-handoff.ts').SourceHandoff): Promise<CommandResult<import('../contracts/android-build.ts').AndroidBuildStatus>>;
      androidInstallSdkPackages(source: import('../contracts/source-handoff.ts').SourceHandoff,
        expectedConfigHash: string | null): Promise<CommandResult<import('../contracts/android-build.ts').AndroidBuildStatus>>;
      androidChooseTool(tool: import('../contracts/android-build.ts').AndroidTool): Promise<CommandResult<import('../contracts/android-build.ts').AndroidBuildStatus>>;
      androidBuild(source: import('../contracts/source-handoff.ts').SourceHandoff, expectedConfigHash?: string | null): Promise<CommandResult<import('../contracts/android-build.ts').AndroidBuildResult>>;
      androidReveal(buildId: string): Promise<CommandResult<null>>;
      verify(
        profile: GameBuildProfile,
        expectedZipSha256: string,
      ): Promise<CommandResult<PackageVerification>>;
      run(profile: GameBuildProfile, source?: import('../contracts/source-handoff.ts').SourceHandoff): Promise<CommandResult<GameBuildReport>>;
      readReport(
        profile: GameBuildProfile,
      ): Promise<CommandResult<GameBuildReport>>;
    };
    changeSets: {
      requestApproval(
        id: string,
        selectedOperationIds?: string[],
        requestId?: string,
      ): Promise<CommandResult<StudioChangeSet>>;
      onReviewRequested(
        listener: (request: WorkbenchReviewRequest | null) => void,
      ): () => void;
      review: {
        page(input: {
          session: string;
          index: number;
        }): Promise<
          CommandResult<Awaited<ReturnType<WorkbenchReviewHost['page']>>>
        >;
        acknowledgePage(input: {
          session: string;
          index: number;
          nonce: string;
          fragmentHash: string;
        }): Promise<
          CommandResult<
            Awaited<ReturnType<WorkbenchReviewHost['acknowledgePage']>>
          >
        >;
        readFile(
          input: { session: string; path: string },
          requestId: string,
        ): Promise<CommandResult<WorkbenchReviewFile>>;
        confirmFile(input: {
          session: string;
          path: string;
          nonce: string;
        }): Promise<
          CommandResult<Awaited<ReturnType<WorkbenchReviewHost['confirmFile']>>>
        >;
        complete(input: {
          session: string;
          snapshotHash: string;
        }): Promise<
          CommandResult<Awaited<ReturnType<WorkbenchReviewHost['complete']>>>
        >;
        approve(input: {
          session: string;
          snapshotHash: string;
          receipt: string;
        }): Promise<CommandResult<StudioChangeSet>>;
        cancel(input: {
          session: string;
        }): Promise<
          CommandResult<{ canceled: boolean; approvalGranted: boolean }>
        >;
      };
      readFileReview(
        input: ChangeSetFileReviewInput,
        requestId: string,
      ): Promise<CommandResult<ChangeSetFileReview>>;
      readResourceReview(
        input: ChangeSetFileReviewInput,
        requestId: string,
      ): Promise<CommandResult<ChangeSetResourceReview>>;
      readResourceModelReview(
        input: ChangeSetFileReviewInput,
        requestId: string,
      ): Promise<CommandResult<ChangeSetResourceModelReview>>;
      proposeRollback(input: {
        id: string;
        expectedProposalHash: string;
        summary: string;
      }): Promise<CommandResult<StudioChangeSet>>;
      onChanged(listener: (notification: ChangeSetRefresh) => void): () => void;
      list(): Promise<CommandResult<StudioChangeSet[]>>;
      readSelected(input: {
        projectRoot: string;
        ids: string[];
      }): Promise<CommandResult<SelectedChangeSet[]>>;
      propose(
        input: {
          summary: string;
          operations: Array<{
            command: string;
            input?: Record<string, unknown>;
            description?: string;
          }>;
        },
        requestId?: string,
      ): Promise<CommandResult<StudioChangeSet>>;
      approve(
        id: string,
        selectedOperationIds: string[],
        requestId?: string,
      ): Promise<CommandResult<StudioChangeSet>>;
      reject(
        id: string,
        feedback?: { proposalHash: string; reason: string },
      ): Promise<CommandResult<StudioChangeSet>>;
      recordRejectionFeedback(
        id: string,
        feedback: { proposalHash: string; reason: string },
      ): Promise<CommandResult<StudioChangeSet>>;
      apply(id: string): Promise<CommandResult<StudioChangeSet>>;
      test(id: string): Promise<CommandResult<StudioChangeSet>>;
      rollback(id: string): Promise<CommandResult<StudioChangeSet>>;
    };
  };
};
