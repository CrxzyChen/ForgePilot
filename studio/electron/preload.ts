import { subscribeFullRuntimeState } from './full-state-relay.ts';
import { RuntimePublicationBridgeDemand } from './runtime-publication-bridge-demand.ts';
import type { CopilotConversationBinding } from './copilot-conversation-binding.ts';
import type { RuntimePublicationDelivery } from '../workspace/native-runtime-controller-transport.ts';
import { subscribeRuntimePublications } from '../workspace/runtime-publication-subscription.ts';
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
import type { ChangeSetResourceModelReview } from './contracts.ts';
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
import type { StudioAssetJob } from '../contracts/commands/asset-jobs.ts';
import { contextBridge, ipcRenderer } from 'electron';
import type { CopilotProjectAttachment } from './copilot-project-input.ts';

import type { ModelTexturePreview } from '../model/model-types.ts';
import type {
  AnimationResourcePreview,
  AnimationImportInspectionRequest,
  AnimationResourcePreviewRequest,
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
import {
  IPC_CHANNELS,
  type AppInfo,
  type ProjectLoadProgress,
  type StudioCloseState,
  type StudioDesktopApi,
  type StudioWindowState,
} from './contracts.ts';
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

const invoke = <T>(
  channel: string,
  ...args: unknown[]
): Promise<CommandResult<T>> =>
  ipcRenderer.invoke(channel, ...args) as Promise<CommandResult<T>>;

const runtimePorts = new Set<string>();
const runtimeBridgeDemand = new RuntimePublicationBridgeDemand(
  async (active) => {
    const result = await invoke<void>(
      IPC_CHANNELS.workspaceRuntimeBridgeWatch,
      active,
    );
    if (!result.ok) throw Error(result.error.code);
  },
);
function listenRuntimePublication(
  receive: (update: RuntimePublicationDelivery) => void,
) {
  const handler = (
    _event: Electron.IpcRendererEvent,
    update: RuntimePublicationDelivery,
  ) => receive(update);
  ipcRenderer.on(IPC_CHANNELS.workspaceRuntimeState, handler);
  const release = runtimeBridgeDemand.acquire();
  return () => {
    ipcRenderer.removeListener(IPC_CHANNELS.workspaceRuntimeState, handler);
    release();
  };
}
ipcRenderer.on(
  IPC_CHANNELS.workspaceRuntimePortReady,
  (event, message: { id?: unknown }) => {
    if (
      typeof message?.id !== 'string' ||
      !runtimePorts.has(message.id) ||
      event.ports.length !== 1
    ) {
      for (const port of event.ports) port.close();
      return;
    }
    window.postMessage(
      { version: 'runtime-publication-port/1', kind: 'ready', id: message.id },
      '*',
      event.ports,
    );
  },
);
ipcRenderer.on(
  IPC_CHANNELS.workspaceRuntimePortClosed,
  (_event, message: { id?: unknown; reason?: unknown }) => {
    if (typeof message?.id !== 'string' || !runtimePorts.delete(message.id))
      return;
    window.postMessage(
      {
        version: 'runtime-publication-port/1',
        kind: 'closed',
        id: message.id,
        reason: String(message.reason),
      },
      '*',
    );
  },
);

const api: StudioDesktopApi = Object.freeze({
  externalArt: Object.freeze({
    getConfig: () =>
      invoke<ExternalArtConfig>(IPC_CHANNELS.externalArtGetConfig),
    saveConfig: (config: ExternalArtConfig) =>
      invoke<ExternalArtConfig>(IPC_CHANNELS.externalArtSaveConfig, config),
    browsePath: (kind: 'blender' | 'mpfb' | 'assets') =>
      invoke<string | null>(IPC_CHANNELS.externalArtBrowsePath, kind),
    probe: () => invoke<ExternalArtProbe>(IPC_CHANNELS.externalArtProbe),
    start: (input: { projectRoot: string; spec: MpfbCharacterSpec }) =>
      invoke<ExternalArtJob>(IPC_CHANNELS.externalArtStart, input),
    listJobs: (projectRoot: string) =>
      invoke<ExternalArtJob[]>(IPC_CHANNELS.externalArtListJobs, projectRoot),
    cancel: (input: { projectRoot: string; id: string }) =>
      invoke<ExternalArtJob>(IPC_CHANNELS.externalArtCancel, input),
  }),
  app: Object.freeze({
    getInfo: () => invoke<AppInfo>(IPC_CHANNELS.appGetInfo),
  }),
  window: Object.freeze({
    getState: () => invoke<StudioWindowState>(IPC_CHANNELS.windowGetState),
    minimize: () => invoke<StudioWindowState>(IPC_CHANNELS.windowMinimize),
    toggleMaximize: () =>
      invoke<StudioWindowState>(IPC_CHANNELS.windowToggleMaximize),
    close: () => invoke<null>(IPC_CHANNELS.windowClose),
    setCloseState: (state: StudioCloseState) =>
      invoke<null>(IPC_CHANNELS.windowSetCloseState, state),
    onState: (listener: (state: StudioWindowState) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, state: unknown) =>
        listener(state as StudioWindowState);
      ipcRenderer.on(IPC_CHANNELS.windowState, handler);
      return () =>
        ipcRenderer.removeListener(IPC_CHANNELS.windowState, handler);
    },
  }),
  projects: Object.freeze({
    chooseParentDirectory: () =>
      invoke<string | null>(IPC_CHANNELS.projectChooseParent),
    chooseExistingProject: () =>
      invoke<string | null>(IPC_CHANNELS.projectChooseExisting),
    create: (request: CreateProjectRequest) =>
      invoke<ProjectSummary>(IPC_CHANNELS.projectCreate, request),
    open: (path: string) =>
      invoke<ProjectSummary>(IPC_CHANNELS.projectOpen, path),
    close: () => invoke<null>(IPC_CHANNELS.projectClose),
    recent: () => invoke<string[]>(IPC_CHANNELS.projectRecent),
    doctor: () => invoke<DoctorReport>(IPC_CHANNELS.projectDoctor),
    current: () => invoke<ProjectSummary | null>(IPC_CHANNELS.projectCurrent),
    onProgress: (listener: (progress: ProjectLoadProgress) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, progress: unknown) =>
        listener(progress as ProjectLoadProgress);
      ipcRenderer.on(IPC_CHANNELS.projectProgress, handler);
      return () =>
        ipcRenderer.removeListener(IPC_CHANNELS.projectProgress, handler);
    },
  }),
  settings: Object.freeze({
    clearTemporaryFiles: () => invoke<{cleared: boolean}>(IPC_CHANNELS.settingsClearTemporaryFiles),
    get: (scope: StudioSettingsScope) =>
      invoke<StudioSettingsSnapshot>(IPC_CHANNELS.settingsGet, scope),
    update: (scope: StudioSettingsScope, patch: Record<string, unknown>) =>
      invoke<StudioSettingsSnapshot>(IPC_CHANNELS.settingsUpdate, scope, patch),
    reset: (scope: StudioSettingsScope) =>
      invoke<StudioSettingsSnapshot>(IPC_CHANNELS.settingsReset, scope),
    credentials: Object.freeze({
      providers: () =>
        invoke<CredentialProviderDefinition[]>(
          IPC_CHANNELS.credentialProviderList,
        ),
      list: () => invoke<CredentialSummary[]>(IPC_CHANNELS.credentialList),
      set: (input: {
        id?: string;
        provider: string;
        label: string;
        configuration?: Record<string, string>;
        secrets?: Record<string, string>;
      }) => invoke<CredentialSummary>(IPC_CHANNELS.credentialSet, input),
      remove: (id: string) =>
        invoke<boolean>(IPC_CHANNELS.credentialRemove, id),
      discoverModels: (input: {
        providerId: string;
        credentialId: string;
        refresh?: boolean;
      }) =>
        invoke<ProviderModelCatalog>(
          IPC_CHANNELS.credentialModelDiscover,
          input,
        ),
    }),
  }),
  codex: Object.freeze({
    importAttachment: (
      projectRoot: string,
      input: { name: string; base64: string },
    ) =>
      invoke<{ path: string; name: string; kind: 'image' | 'reference' }>(
        IPC_CHANNELS.codexImportAttachment,
        projectRoot,
        input,
      ),
    getState: () => invoke<CodexStudioState>(IPC_CHANNELS.codexGetState),
    loadOlderHistory: (binding: CopilotConversationBinding) =>
      invoke<CodexStudioState>(IPC_CHANNELS.codexLoadOlderHistory, binding),
    login: () => invoke<CodexStudioState>(IPC_CHANNELS.codexLogin),
    logout: () => invoke<CodexStudioState>(IPC_CHANNELS.codexLogout),
    decideApproval: (
      id: string | number,
      decision: 'accept' | 'decline',
      binding: CopilotConversationBinding,
    ) =>
      invoke<CodexStudioState>(
        IPC_CHANNELS.codexDecideApproval,
        id,
        decision,
        binding,
      ),
    startTurn: (
      mode: CodexTurnMode,
      prompt: string,
      attachments: readonly CopilotProjectAttachment[],
      goalTokenBudget: number | null,
      binding: import('./copilot-conversation-binding.ts').CopilotConversationBinding,
    ) =>
      invoke<CodexStudioState>(
        IPC_CHANNELS.codexStartTurn,
        mode,
        prompt,
        attachments,
        goalTokenBudget,
        binding,
      ),
    setModel: (model: string, binding: CopilotConversationBinding) =>
      invoke<CodexStudioState>(IPC_CHANNELS.codexSetModel, model, binding),
    refreshModels: (mode: 'manual' | 'if-stale' = 'manual') =>
      invoke<CodexStudioState>(IPC_CHANNELS.codexRefreshModels, mode),
    setReasoningEffort: (effort: string, binding: CopilotConversationBinding) =>
      invoke<CodexStudioState>(
        IPC_CHANNELS.codexSetReasoningEffort,
        effort,
        binding,
      ),
    setPermission: (
      permission: import('./development-execution-policy.ts').NativePermissionMode,
      binding: CopilotConversationBinding,
    ) =>
      invoke<CodexStudioState>(
        IPC_CHANNELS.codexSetPermission,
        permission,
        binding,
      ),
    retryTurn: (binding: CopilotConversationBinding) =>
      invoke<CodexStudioState>(IPC_CHANNELS.codexRetryTurn, binding),
    createConversation: (binding: CopilotConversationBinding) =>
      invoke<CodexStudioState>(IPC_CHANNELS.codexCreateConversation, binding),
    selectConversation: (
      threadId: string,
      binding: CopilotConversationBinding,
    ) =>
      invoke<CodexStudioState>(
        IPC_CHANNELS.codexSelectConversation,
        threadId,
        binding,
      ),
    setDevelopmentPolicy: (input: {
      projectRoot: string;
      mode: 'read-only' | 'manual' | 'project-auto';
      expectedRevision: number;
    }) =>
      invoke<CodexStudioState>(IPC_CHANNELS.codexSetDevelopmentPolicy, input),
    authorizeGoalChanges: (enabled: boolean) =>
      invoke<CodexStudioState>(IPC_CHANNELS.codexAuthorizeGoalChanges, enabled),
    setGoal: (objective: string, tokenBudget?: number | null) =>
      invoke<CodexStudioState>(
        IPC_CHANNELS.codexSetGoal,
        objective,
        tokenBudget,
      ),
    setGoalStatus: (
      status:
        | 'active'
        | 'paused'
        | 'blocked'
        | 'usageLimited'
        | 'budgetLimited'
        | 'complete',
      binding: CopilotConversationBinding,
    ) =>
      invoke<CodexStudioState>(
        IPC_CHANNELS.codexSetGoalStatus,
        status,
        binding,
      ),
    stopGoal: (binding: CopilotConversationBinding) =>
      invoke<CodexStudioState>(IPC_CHANNELS.codexStopGoal, binding),
    clearGoal: (binding: CopilotConversationBinding) =>
      invoke<CodexStudioState>(IPC_CHANNELS.codexClearGoal, binding),
    interruptTurn: (binding: CopilotConversationBinding) =>
      invoke<CodexStudioState>(IPC_CHANNELS.codexInterruptTurn, binding),
    onState: (listener: (state: CodexStudioState) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, state: unknown) =>
        listener(state as Parameters<typeof listener>[0]);
      ipcRenderer.on(IPC_CHANNELS.codexState, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.codexState, handler);
    },
  }),
  assetLibraries: Object.freeze({
    connections: () => invoke(IPC_CHANNELS.sharedAssetConnections),
    connect: (mode, expectedHash, libraryId) =>
      invoke(IPC_CHANNELS.sharedAssetConnect, mode, expectedHash, libraryId),
    disconnect: (libraryId, expectedHash) =>
      invoke(IPC_CHANNELS.sharedAssetDisconnect, libraryId, expectedHash),
    request: (libraryId, operation, input) =>
      invoke(IPC_CHANNELS.sharedAssetRequest, libraryId, operation, input),
    chooseSource: () => invoke(IPC_CHANNELS.sharedAssetSourceChoose),
    draftSource: (libraryId, input) =>
      invoke(IPC_CHANNELS.sharedAssetSourceDraft, libraryId, input),
    project: () => invoke(IPC_CHANNELS.sharedAssetProject),
    prepareImport: (libraryId, input) =>
      invoke(IPC_CHANNELS.sharedAssetPrepare, libraryId, input),
    prepareEnvironment: (input) =>
      invoke(IPC_CHANNELS.sharedEnvironmentPrepare, input),
    prepareEffect: (input) => invoke(IPC_CHANNELS.sharedEffectPrepare, input),
    previewEnvironment: (preset) =>
      invoke(IPC_CHANNELS.sharedEnvironmentPreview, preset),
    confirmImport: (token) => invoke(IPC_CHANNELS.sharedAssetConfirm, token),
    previewDelete: (libraryId) =>
      invoke(IPC_CHANNELS.sharedAssetDeletePreview, libraryId),
    confirmDelete: (token, name) =>
      invoke(IPC_CHANNELS.sharedAssetDeleteConfirm, token, name),
    cancel: (token) => invoke(IPC_CHANNELS.sharedAssetCancel, token),
  } satisfies import('../contracts/library-manager.ts').LibraryManagerApi),
  workspace: Object.freeze({
    snapshot: () => invoke<WorkspaceSnapshot>(IPC_CHANNELS.workspaceSnapshot),
    metadata: () =>
      invoke<WorkspaceMetadataSnapshot>(IPC_CHANNELS.workspaceMetadata),
    projectReferences: () =>
      invoke<
        import('../workspace/studio-language-service.ts').ProjectReferenceIndex
      >(IPC_CHANNELS.workspaceProjectReferences),
    sceneResourceContext: (path: string, projectRoot: string) =>
      invoke<
        import('../contracts/scene-resource-context.ts').SceneResourceContext
      >(IPC_CHANNELS.workspaceSceneResourceContext, path, projectRoot),
    sceneRenderPreview: (
      input: import('../contracts/scene-render-preview.ts').SceneRenderPreviewRequest,
      projectRoot: string,
    ) =>
      invoke<import('../contracts/scene-render-preview.ts').SceneRenderPreview>(
        IPC_CHANNELS.workspaceSceneRenderPreview,
        input,
        projectRoot,
      ),
    sceneRenderView: (
      input: import('../contracts/scene-render-preview.ts').SceneRenderViewRequest,
      projectRoot: string,
    ) =>
      invoke<import('../contracts/scene-render-preview.ts').SceneRenderPreview>(
        IPC_CHANNELS.workspaceSceneRenderView,
        input,
        projectRoot,
      ),
    sceneRenderSource: (
      input: import('../contracts/scene-render-preview.ts').SceneSourceRequest,
      projectRoot: string,
    ) =>
      invoke<import('../contracts/scene-render-preview.ts').SceneSourceResult>(
        IPC_CHANNELS.workspaceSceneRenderSource,
        input,
        projectRoot,
      ),
    sceneRenderTransform: (
      input: import('../contracts/scene-render-preview.ts').SceneTransformRequest,
      projectRoot: string,
    ) =>
      invoke<import('../contracts/scene-render-preview.ts').SceneRenderPreview>(
        IPC_CHANNELS.workspaceSceneRenderTransform,
        input,
        projectRoot,
      ),
    sceneRenderPick: (
      input: import('../contracts/scene-render-preview.ts').ScenePickRequest,
      projectRoot: string,
    ) =>
      invoke<import('../contracts/scene-render-preview.ts').ScenePickResult>(
        IPC_CHANNELS.workspaceSceneRenderPick,
        input,
        projectRoot,
      ),
    onSceneRenderRetired: (
      listener: (
        event: import('../contracts/scene-render-preview.ts').SceneRenderRetired,
      ) => void,
    ) => {
      const handler = (
        _event: Electron.IpcRendererEvent,
        value: import('../contracts/scene-render-preview.ts').SceneRenderRetired,
      ) => listener(value);
      ipcRenderer.on(IPC_CHANNELS.workspaceSceneRenderRetired, handler);
      return () => {
        ipcRenderer.removeListener(
          IPC_CHANNELS.workspaceSceneRenderRetired,
          handler,
        );
      };
    },
    readText: (path: string, projectRoot?: string) =>
      invoke<{ path: string; source: string; hash: string }>(
        IPC_CHANNELS.workspaceReadText,
        path,
        projectRoot,
      ),
    getState: () =>
      invoke<StudioWorkspaceState>(IPC_CHANNELS.workspaceGetState),
    setState: (state: StudioWorkspaceState) =>
      invoke<StudioWorkspaceState>(IPC_CHANNELS.workspaceSetState, state),
    execute: (command: string, input: Record<string, unknown> = {}, projectRoot?: string) =>
      invoke<WorkspaceCommandResult>(
        IPC_CHANNELS.workspaceExecute,
        command,
        input,
        projectRoot,
      ),
    controlRuntime: (
      projectRoot: string,
      command: import('./runtime-control-bridge.ts').StudioRuntimeControl,
      input: Record<string, unknown> = {},
    ) =>
      invoke<import('./runtime-control-bridge.ts').StudioRuntimeControlReceipt>(
        IPC_CHANNELS.workspaceRuntimeControl,
        projectRoot,
        command,
        input,
      ),
    subscribeNativeUi: async (
      projectRoot: string,
      token: string,
      listener: (
        value: import('../contracts/native-ui-view-v2.ts').NativeUiPresentationPublication,
      ) => void,
    ) => {
      const channel = IPC_CHANNELS.workspaceNativeUiState;
      const receive = (
        _event: unknown,
        message: {
          projectRoot: string;
          value: import('../contracts/native-ui-view-v2.ts').NativeUiPresentationPublication;
        },
      ) => {
        if (
          message.projectRoot !== projectRoot ||
          message.value.token !== token
        )
          return;
        if (message.value.version === 'native-ui-publication/2') {
          try {
            listener(message.value);
          } catch (error) {
            void invoke(
              IPC_CHANNELS.workspaceNativeUiWatch,
              projectRoot,
              token,
              false,
            );
            throw error;
          }
          void invoke(
            IPC_CHANNELS.workspaceNativeUiAck,
            projectRoot,
            token,
            message.value.sequence,
          );
        } else {
          try {
            listener(message.value);
          } finally {
            void invoke(
              IPC_CHANNELS.workspaceNativeUiAck,
              projectRoot,
              token,
              message.value.sequence,
            );
          }
        }
      };
      ipcRenderer.on(channel, receive);
      try {
        const watched = await invoke(
          IPC_CHANNELS.workspaceNativeUiWatch,
          projectRoot,
          token,
          true,
        );
        if (!watched.ok) throw Error(watched.error.message);
      } catch (error) {
        // A rejected IPC promise has no subscriber that can call unsubscribe.
        // Retire its callback before propagating either failure to the owner.
        ipcRenderer.removeListener(channel, receive);
        throw error;
      }
      return () => {
        ipcRenderer.removeListener(channel, receive);
        void invoke(
          IPC_CHANNELS.workspaceNativeUiWatch,
          projectRoot,
          token,
          false,
        );
      };
    },
    nativePreview: (
      projectRoot: string,
      command: string,
      input: Record<string, unknown> = {},
    ) =>
      invoke<import('../contracts/native-preview.ts').NativePreviewStatus>(
        IPC_CHANNELS.workspaceNativePreview,
        projectRoot,
        command,
        input,
      ),
    playerDiagnostic: (
      projectRoot: string,
      command: string,
      input: Record<string, unknown>,
    ) =>
      invoke<unknown>(
        IPC_CHANNELS.workspacePlayerDiagnostic,
        projectRoot,
        command,
        input,
      ),
    nativeUi: (
      projectRoot: string,
      command: string,
      input: Record<string, unknown>,
    ) =>
      invoke<unknown>(
        IPC_CHANNELS.workspaceNativeUi,
        projectRoot,
        command,
        input,
      ),
    nativeUiFontVerification: (
      projectRoot: string,
      token: string,
      id: string,
    ) =>
      invoke<
        import('../contracts/native-ui-presentation-resource-v2.ts').NativeUiFontVerificationV2
      >(IPC_CHANNELS.workspaceNativeUiFontVerification, projectRoot, token, id),
    nativeUiResource: async (
      projectRoot: string,
      token: string,
      id: string,
    ) => {
      const receipt = crypto.randomUUID();
      const reply = await invoke<
        import('../contracts/native-ui-presentation-resource-v2.ts').NativeUiPresentationResourceV2
      >(
        IPC_CHANNELS.workspaceNativeUiResource,
        projectRoot,
        token,
        id,
        receipt,
      );
      if (!reply.ok) return reply;
      try {
        const ack = await invoke<{ acknowledged: boolean }>(
          IPC_CHANNELS.workspaceNativeUiResourceReceived,
          receipt,
        );
        if (!ack.ok || !ack.value.acknowledged)
          throw Error('Resource receipt rejected.');
      } catch {
        reply.value.bytes.buffer.transfer(0);
        return {
          ok: false as const,
          error: {
            code: 'NATIVE_UI_RESOURCE_RECEIPT_FAILED',
            message: 'Resource reply receiver retired.',
          },
        };
      }
      return reply;
    },
    runtimeInput: (
      input: Parameters<StudioDesktopApi['workspace']['runtimeInput']>[0],
      expected: Parameters<StudioDesktopApi['workspace']['runtimeInput']>[1],
    ) =>
      invoke<
        Awaited<
          ReturnType<StudioDesktopApi['workspace']['runtimeInput']>
        > extends CommandResult<infer Value>
          ? Value
          : never
      >(IPC_CHANNELS.workspaceRuntimeInput, input, expected),
    onRuntimeState: (
      listener: (runtime: WorkspaceSnapshot['runtime']) => void,
    ) =>
      subscribeFullRuntimeState(listener, (publish) =>
        subscribeRuntimePublications(
          listenRuntimePublication,
          async () => {
            await runtimeBridgeDemand.ready();
            const result = await invoke<void>(
              IPC_CHANNELS.workspaceRuntimeRefresh,
            );
            if (!result.ok) throw Error('Runtime publication refresh failed');
          },
          publish,
        ),
      ),
    onRuntimePublication: listenRuntimePublication,
    refreshRuntimePublication: async () => {
      await runtimeBridgeDemand.ready();
      return invoke<void>(IPC_CHANNELS.workspaceRuntimeRefresh);
    },
    openRuntimePublicationPort: async (id: string, projectRoot: string) => {
      if (runtimePorts.size || !/^[0-9a-f-]{36}$/u.test(id))
        throw Error('RUNTIME_PORT_BUSY_OR_INVALID');
      runtimePorts.add(id);
      try {
        const result = await invoke<void>(
          IPC_CHANNELS.workspaceRuntimePortOpen,
          id,
          projectRoot,
        );
        if (!result.ok) runtimePorts.delete(id);
        return result;
      } catch (error) {
        runtimePorts.delete(id);
        throw error;
      }
    },
    closeRuntimePublicationPort: (id: string) => {
      runtimePorts.delete(id);
      return invoke<void>(IPC_CHANNELS.workspaceRuntimePortClose, id);
    },
    onExternalChange: (listener: (path: string) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, path: unknown) =>
        listener(String(path));
      ipcRenderer.on(IPC_CHANNELS.workspaceExternalChange, handler);
      return () =>
        ipcRenderer.removeListener(
          IPC_CHANNELS.workspaceExternalChange,
          handler,
        );
    },
    importAsset: () =>
      invoke<WorkspaceCommandResult | null>(IPC_CHANNELS.workspaceImportAsset),
    modelTexturePreview: (resourceId: string, expectedSha256: string) =>
      invoke<ModelTexturePreview>(
        IPC_CHANNELS.workspaceModelTexturePreview,
        resourceId,
        expectedSha256,
      ),
    nativeAudioResource: (
      path: string,
      expectedHash: string,
      projectRoot: string,
    ) =>
      invoke<import('./native-audio-resource.ts').NativeAudioResource>(
        IPC_CHANNELS.workspaceNativeAudioResource,
        path,
        expectedHash,
        projectRoot,
      ),
    nativeImageResource: (
      path: string,
      expectedHash: string,
      projectRoot: string,
    ) =>
      invoke<import('./native-image-resource.ts').NativeImageResource>(
        IPC_CHANNELS.workspaceNativeImageResource,
        path,
        expectedHash,
        projectRoot,
      ),
    animationUploadResource: (
      target: import('../contracts/native-player-animation-upload-source.ts').AnimationUploadSourceTarget,
      projectRoot: string,
      sessionId: string,
    ) =>
      invoke<import('./static-upload-resource.ts').AnimationUploadResource>(
        IPC_CHANNELS.workspaceAnimationUploadResource,
        target,
        projectRoot,
        sessionId,
      ),
    frameImageUploadResource: (
      target: import('../contracts/native-player-frame-image-source.ts').FrameImageSourceTarget,
      projectRoot: string,
    ) =>
      invoke<import('./static-upload-resource.ts').FrameImageUploadResource>(
        IPC_CHANNELS.workspaceFrameImageUploadResource,
        target,
        projectRoot,
      ),
    controllerUploadResource: (
      target: import('../contracts/native-player-controller-upload-source.ts').ControllerUploadSourceTarget,
      projectRoot: string,
    ) =>
      invoke<import('./static-upload-resource.ts').ControllerUploadResource>(
        IPC_CHANNELS.workspaceControllerUploadResource,
        target,
        projectRoot,
      ),
    meshUploadResource: (
      target: import('../contracts/native-player-mesh-upload-source.ts').MeshUploadResourceTarget,
      projectRoot: string,
    ) =>
      invoke<import('./static-upload-resource.ts').MeshUploadResource>(
        IPC_CHANNELS.workspaceMeshUploadResource,
        target,
        projectRoot,
      ),
    staticUploadResource: (
      target: import('../contracts/native-player-static-upload-source.ts').StaticUploadSourceTarget,
      projectRoot: string,
    ) =>
      invoke<import('./static-upload-resource.ts').StaticUploadResource>(
        IPC_CHANNELS.workspaceStaticUploadResource,
        target,
        projectRoot,
      ),
    assetPreview: (path: string, projectRoot?: string) =>
      invoke<{ path: string; dataUrl: string }>(
        IPC_CHANNELS.workspaceAssetPreview,
        path,
        projectRoot,
      ),
    animationResourcePreview: (input: AnimationResourcePreviewRequest) =>
      invoke<AnimationResourcePreview>(
        IPC_CHANNELS.workspaceAnimationResourcePreview,
        input,
      ),
    animationQuery: (input: AnimationQueryRequest) =>
      invoke<WorkspaceCommandResult>(
        IPC_CHANNELS.workspaceAnimationQuery,
        input,
      ),
    onAnimationQueryProgress: (
      listener: (event: AnimationQueryProgress) => void,
    ) => {
      const handler = (_event: unknown, progress: AnimationQueryProgress) =>
        listener(progress);
      ipcRenderer.on(IPC_CHANNELS.workspaceAnimationQueryProgress, handler);
      return () =>
        ipcRenderer.removeListener(
          IPC_CHANNELS.workspaceAnimationQueryProgress,
          handler,
        );
    },
    animationImportInspect: (input: AnimationImportInspectionRequest) =>
      invoke<WorkspaceCommandResult>(
        IPC_CHANNELS.workspaceAnimationImportInspect,
        input,
      ),
    modelResourcePreview: (input: ModelResourcePreviewRequest) =>
      invoke<ModelResourcePreview>(
        IPC_CHANNELS.workspaceModelResourcePreview,
        input,
      ),
    modelResourcePreviewCancel: (requestId: string) =>
      invoke<boolean>(
        IPC_CHANNELS.workspaceModelResourcePreviewCancel,
        requestId,
      ),
    onModelResourcePreviewProgress: (
      listener: (event: ModelResourcePreviewProgress) => void,
    ) => {
      const handler = (
        _event: Electron.IpcRendererEvent,
        progress: ModelResourcePreviewProgress,
      ) => listener(progress);
      ipcRenderer.on(
        IPC_CHANNELS.workspaceModelResourcePreviewProgress,
        handler,
      );
      return () =>
        ipcRenderer.removeListener(
          IPC_CHANNELS.workspaceModelResourcePreviewProgress,
          handler,
        );
    },
    modelImportSelect: (input: ModelImportSelectionRequest) =>
      invoke<ModelImportSelection | null>(
        IPC_CHANNELS.workspaceModelImportSelect,
        input,
      ),
    modelImportReimport: (input: ModelImportReimportRequest) =>
      invoke<ModelImportReimport>(
        IPC_CHANNELS.workspaceModelImportReimport,
        input,
      ),
    modelImportInspect: (input: ModelImportInspectionRequest) =>
      invoke<ModelImportInspection>(
        IPC_CHANNELS.workspaceModelImportInspect,
        input,
      ),
    onModelImportInspectProgress: (
      listener: (event: ModelImportInspectionProgress) => void,
    ) => {
      const handler = (
        _event: Electron.IpcRendererEvent,
        progress: ModelImportInspectionProgress,
      ) => listener(progress);
      ipcRenderer.on(IPC_CHANNELS.workspaceModelImportInspectProgress, handler);
      return () =>
        ipcRenderer.removeListener(
          IPC_CHANNELS.workspaceModelImportInspectProgress,
          handler,
        );
    },
    modelImportPreview: (input: ModelImportPreviewRequest) =>
      invoke<ModelImportPreview>(
        IPC_CHANNELS.workspaceModelImportPreview,
        input,
      ),
    cancelModelImportPreview: (requestId: string) =>
      invoke<boolean>(
        IPC_CHANNELS.workspaceModelImportPreviewCancel,
        requestId,
      ),
    onModelImportPreviewProgress: (
      listener: (event: ModelImportPreviewProgress) => void,
    ) => {
      const handler = (
        _event: Electron.IpcRendererEvent,
        progress: ModelImportPreviewProgress,
      ) => listener(progress);
      ipcRenderer.on(IPC_CHANNELS.workspaceModelImportPreviewProgress, handler);
      return () =>
        ipcRenderer.removeListener(
          IPC_CHANNELS.workspaceModelImportPreviewProgress,
          handler,
        );
    },
    assetJobs: Object.freeze({
      list: () => invoke<StudioAssetJob[]>(IPC_CHANNELS.assetJobList),
      submit: (
        input: Parameters<
          StudioDesktopApi['workspace']['assetJobs']['submit']
        >[0],
      ) => invoke<StudioAssetJob>(IPC_CHANNELS.assetJobSubmit, input),
      run: (id: string) => invoke<StudioAssetJob>(IPC_CHANNELS.assetJobRun, id),
      retry: (id: string) =>
        invoke<StudioAssetJob>(IPC_CHANNELS.assetJobRetry, id),
      cancel: (id: string) =>
        invoke<StudioAssetJob>(IPC_CHANNELS.assetJobCancel, id),
      providers: () =>
        invoke<
          import('../contracts/commands/asset-jobs.ts').AssetProviderHealth[]
        >(IPC_CHANNELS.assetProviderList),
      estimate: (input: {
        kind?: import('../contracts/commands/asset-jobs.ts').AssetJobKind;
        providerId: string;
        modelId?: string;
        variants?: number;
      }) =>
        invoke<{
          providerId: string;
          modelId: string;
          variants: number;
          currency: 'CNY';
          estimatedCostCny: number;
          costConfigured: boolean;
        }>(IPC_CHANNELS.assetProviderEstimate, input),
      prepareImportReview: (input: AssetImportReviewRequest) =>
        invoke<AssetImportReview>(IPC_CHANNELS.assetImportReviewPrepare, input),
      confirmImportReview: (input: AssetImportReviewConfirm) =>
        invoke<StudioAssetJob>(IPC_CHANNELS.assetImportReviewConfirm, input),
      cancelImportReview: (input: AssetImportReviewCancel) =>
        invoke<{ cancelled: boolean }>(
          IPC_CHANNELS.assetImportReviewCancel,
          input,
        ),
      preview: (id: string, candidateId: string) =>
        invoke<{
          candidate: StudioAssetJob['candidates'][number];
          dataUrl: string;
        }>(IPC_CHANNELS.assetCandidatePreview, id, candidateId),
      modelPreview: (input: AssetCandidateModelPreviewRequest) =>
        invoke<AssetCandidateModelPreview>(
          IPC_CHANNELS.assetCandidateModelPreview,
          input,
        ),
      reject: (id: string, candidateId: string, reason: string) =>
        invoke<StudioAssetJob>(
          IPC_CHANNELS.assetCandidateReject,
          id,
          candidateId,
          reason,
        ),
      regenerate: (id: string, candidateId: string, instruction: string) =>
        invoke<StudioAssetJob>(
          IPC_CHANNELS.assetCandidateRegenerate,
          id,
          candidateId,
          instruction,
        ),
      reconcile: (id: string, outcome: 'confirmed-not-run' | 'confirmed-run') =>
        invoke<StudioAssetJob>(IPC_CHANNELS.assetJobReconcile, id, outcome),
    }),
    builds: Object.freeze({
      androidStatus: () => invoke<import('../contracts/android-build.ts').AndroidBuildStatus>(IPC_CHANNELS.androidBuildStatus),
      androidSaveSdkVersions: (versions: import('../contracts/android-build.ts').AndroidSdkVersions, expectedConfigHash: string | null, source: import('../contracts/source-handoff.ts').SourceHandoff) =>
        invoke<import('../contracts/android-build.ts').AndroidBuildStatus>(IPC_CHANNELS.androidBuildSaveSdk, versions, expectedConfigHash, source),
      androidInstallSdkPackages: (source: import('../contracts/source-handoff.ts').SourceHandoff, expectedConfigHash: string | null) =>
        invoke<import('../contracts/android-build.ts').AndroidBuildStatus>(IPC_CHANNELS.androidBuildInstallSdk, source, expectedConfigHash),
      androidChooseTool: (tool: import('../contracts/android-build.ts').AndroidTool) =>
        invoke<import('../contracts/android-build.ts').AndroidBuildStatus>(IPC_CHANNELS.androidBuildChooseTool, tool),
      androidBuild: (source: import('../contracts/source-handoff.ts').SourceHandoff, expectedConfigHash?: string | null) =>
        invoke<import('../contracts/android-build.ts').AndroidBuildResult>(IPC_CHANNELS.androidBuildRun, source, expectedConfigHash),
      androidReveal: (id: string) => invoke<null>(IPC_CHANNELS.androidBuildReveal, id),
      verify: (profile: GameBuildProfile, expectedZipSha256: string) =>
        invoke<PackageVerification>(
          IPC_CHANNELS.gameBuildVerify,
          profile,
          expectedZipSha256,
        ),
      run: (profile: GameBuildProfile, source?: import('../contracts/source-handoff.ts').SourceHandoff) =>
        invoke<GameBuildReport>(IPC_CHANNELS.gameBuild, profile, source),
      readReport: (profile: GameBuildProfile) =>
        invoke<GameBuildReport>(IPC_CHANNELS.gameBuildReadReport, profile),
    }),
    changeSets: Object.freeze({
      requestApproval: (
        id: string,
        selectedOperationIds?: string[],
        requestId?: string,
      ) =>
        invoke<StudioChangeSet>(
          IPC_CHANNELS.changeSetRequestApproval,
          id,
          selectedOperationIds,
          requestId,
        ),
      onReviewRequested: (
        listener: Parameters<
          StudioDesktopApi['workspace']['changeSets']['onReviewRequested']
        >[0],
      ) => {
        const handler = (
          _event: Electron.IpcRendererEvent,
          request: import('./contracts.ts').WorkbenchReviewRequest | null,
        ) => listener(request);
        ipcRenderer.on(IPC_CHANNELS.changeSetReviewChanged, handler);
        return () =>
          ipcRenderer.removeListener(
            IPC_CHANNELS.changeSetReviewChanged,
            handler,
          );
      },
      review: Object.freeze({
        page: (input) =>
          invoke(IPC_CHANNELS.changeSetReviewAction, 'page', input),
        acknowledgePage: (input) =>
          invoke(IPC_CHANNELS.changeSetReviewAction, 'acknowledgePage', input),
        readFile: (input, requestId) =>
          invoke(
            IPC_CHANNELS.changeSetReviewAction,
            'readFile',
            input,
            requestId,
          ),
        confirmFile: (input) =>
          invoke(IPC_CHANNELS.changeSetReviewAction, 'confirmFile', input),
        complete: (input) =>
          invoke(IPC_CHANNELS.changeSetReviewAction, 'complete', input),
        approve: (input) =>
          invoke(IPC_CHANNELS.changeSetReviewAction, 'approve', input),
        cancel: (input) =>
          invoke(IPC_CHANNELS.changeSetReviewAction, 'cancel', input),
      } satisfies StudioDesktopApi['workspace']['changeSets']['review']),
      readResourceReview: (
        input: ChangeSetFileReviewInput,
        requestId: string,
      ) =>
        invoke<ChangeSetResourceReview>(
          IPC_CHANNELS.changeSetReadResourceReview,
          input,
          requestId,
        ),
      readResourceModelReview: (
        input: ChangeSetFileReviewInput,
        requestId: string,
      ) =>
        invoke<ChangeSetResourceModelReview>(
          IPC_CHANNELS.changeSetReadResourceModelReview,
          input,
          requestId,
        ),
      readFileReview: (input: ChangeSetFileReviewInput, requestId: string) =>
        invoke<ChangeSetFileReview>(
          IPC_CHANNELS.changeSetReadFileReview,
          input,
          requestId,
        ),
      proposeRollback: (
        input: Parameters<
          StudioDesktopApi['workspace']['changeSets']['proposeRollback']
        >[0],
      ) =>
        invoke<StudioChangeSet>(IPC_CHANNELS.changeSetProposeRollback, input),
      onChanged: (listener: (notification: ChangeSetRefresh) => void) => {
        const handler = (
          _event: Electron.IpcRendererEvent,
          notification: ChangeSetRefresh,
        ) => listener(notification);
        ipcRenderer.on(IPC_CHANNELS.changeSetChanged, handler);
        return () =>
          ipcRenderer.removeListener(IPC_CHANNELS.changeSetChanged, handler);
      },
      list: () => invoke<StudioChangeSet[]>(IPC_CHANNELS.changeSetList),
      readSelected: (input: { projectRoot: string; ids: string[] }) =>
        invoke<SelectedChangeSet[]>(IPC_CHANNELS.changeSetReadSelected, input),
      propose: (
        input: Parameters<
          StudioDesktopApi['workspace']['changeSets']['propose']
        >[0],
        requestId?: string,
      ) =>
        invoke<StudioChangeSet>(
          IPC_CHANNELS.changeSetPropose,
          input,
          requestId,
        ),
      approve: (
        id: string,
        selectedOperationIds: string[],
        requestId?: string,
      ) =>
        invoke<StudioChangeSet>(
          IPC_CHANNELS.changeSetApprove,
          id,
          selectedOperationIds,
          requestId,
        ),
      reject: (
        id: string,
        feedback?: { proposalHash: string; reason: string },
      ) => invoke<StudioChangeSet>(IPC_CHANNELS.changeSetReject, id, feedback),
      recordRejectionFeedback: (
        id: string,
        feedback: { proposalHash: string; reason: string },
      ) =>
        invoke<StudioChangeSet>(
          IPC_CHANNELS.changeSetRejectionFeedback,
          id,
          feedback,
        ),
      apply: (id: string) =>
        invoke<StudioChangeSet>(IPC_CHANNELS.changeSetApply, id),
      test: (id: string) =>
        invoke<StudioChangeSet>(IPC_CHANNELS.changeSetTest, id),
      rollback: (id: string) =>
        invoke<StudioChangeSet>(IPC_CHANNELS.changeSetRollback, id),
    }),
  }),
});

contextBridge.exposeInMainWorld('aiGameStudio', api);
