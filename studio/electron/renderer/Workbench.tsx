import {SCRIPT_DEBUG_WORLD} from '../../contracts/script-debug-world.ts';
import {AndroidBuildPanel} from './AndroidBuildPanel.tsx';
import {SCRIPT_DEBUG_SAVE_COMMAND} from '../../contracts/script-debug-save.ts';
import {SCRIPT_DEBUG_PROGRESS_COMMAND} from '../../contracts/script-debug-progress.ts';
import { useSourceHandoff } from './features/documents/use-source-handoff.ts';
import { SourceHandoffDialog } from './features/documents/SourceHandoffDialog.tsx';
import { sceneResourceRenderSelection } from '../../contracts/scene-resource-context.ts';
import { useNativePreview } from './use-native-preview.ts';
import {RuntimeDebugPanel} from './RuntimeDebugPanel.tsx';
import type {SourceBreakpointRequest} from './SourceDebugPanel.tsx';
import type {ScriptDebugView} from '../../contracts/script-debug.ts';
import {SAVE_EVOLUTION_SOURCE_DEBUG} from '../../contracts/save-evolution-debug.ts';
import {NativePreviewProblems} from './NativePreviewProblems.tsx';
import { prepareAnimationResourceDocument } from './animation-resource-document.ts';
import type {
  AnimationUploadSourceTarget,
  AnimationUploadSourceVerification,
} from '../../contracts/native-player-animation-upload-source.ts';
import { prepareFrameImageResourceDocument } from './frame-image-resource-document.ts';
import type {
  FrameImageSourceTarget,
  FrameImageSourceVerification,
} from '../../contracts/native-player-frame-image-source.ts';
import { prepareControllerResourceDocument } from './controller-resource-document.ts';
import type {
  ControllerUploadSourceTarget,
  ControllerUploadSourceVerification,
} from '../../contracts/native-player-controller-upload-source.ts';
import { useSceneResourceContext } from './use-scene-resource-context.ts';
import { useSceneComponentTypes } from './use-scene-component-types.ts';
import { SceneRenderPreview } from './SceneRenderPreview.tsx';
import type {
  MeshUploadComponentTarget,
  MeshUploadResourceTarget,
} from '../../contracts/native-player-mesh-upload-source.ts';
import { verifyMeshSourceDocument } from './mesh-source-document.ts';
import { StaticResourceView } from './StaticResourceView.tsx';
import {
  prepareStaticResourceDocument,
  prepareMeshResourceDocument,
  disposeStaticResourceDocument,
  type UploadResourceDocument,
} from './static-resource-document.ts';
import type { StaticUploadSourceTarget } from '../../contracts/native-player-static-upload-source.ts';
import {
  PlayerDiagnosticPanel,
  type StaticUploadTabSnapshot,
  type MeshUploadTabSnapshot,
  type ControllerUploadTabSnapshot,
  type FrameUploadTabSnapshot,
} from './PlayerDiagnosticPanel.tsx';
import type { UploadSourceTarget } from '../../contracts/native-player-upload-source.ts';
import { CompleteChangeReview } from './CompleteChangeReview.tsx';
import { ChangeSetRefreshQueue } from './changeset-refresh-queue.ts';
import {
  WorkbenchObservationDetails,
  WorkbenchRuntimeDebug,
} from './WorkbenchRuntimeDetails.tsx';
import { WorkbenchBottomNavigation } from './WorkbenchBottomNavigation.tsx';
import { createWorkbenchRuntimeStore } from './workbench-runtime-store.ts';
import {
  WorkbenchRuntimeView,
  WorkbenchRuntimePanelView,
  useWorkbenchRuntimeLifecycle,
} from './WorkbenchRuntimeView.tsx';
import { WorkbenchRuntimeEffects } from './WorkbenchRuntimeEffects.tsx';
import { StudioAudioControl } from './StudioAudioControl.tsx';
import { NativeUiDocumentPreview } from './NativeUiDocumentPreview.tsx';
import { NativeUiDocumentEditor } from './NativeUiDocumentEditor.tsx';
import { runtimeGameProjection } from './runtime-game-projection.ts';
import { subscribeWorkbenchRuntimePort } from './runtime-publication-port.ts';
import { ownWorkbenchRuntimeSubscription } from './workbench-project-close.ts';
import {
  createSettingsToolPanels,
  useSettingsSession,
  providerCatalogModels,
  type GenerationToolId,
} from './features/settings/index.ts';
import {
  AssetJobsPanel,
  useAssetJobsSession,
} from './features/asset-jobs/index.ts';
import { useCopilotSession, CopilotPanel } from './features/copilot/index.ts';
import {
  useDocumentSession,
  useDocumentSynchronization,
  type DocumentTab,
} from './features/documents/index.ts';
import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioAssetJob } from '../../contracts/commands/asset-jobs.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { validateChangeSetFileReview } from './changeset-file-review.ts';
import {
  changeSetResourceMime,
  type ChangeSetResourceReview as ResourceReview,
} from '../../contracts/changeset-resource-review.ts';
import { validateChangeSetResourceReview } from './changeset-resource-review.ts';
import { ChangeSetResourceReview } from './ChangeSetResourceReview.tsx';
import { AnimationWeightEditor } from './AnimationWeightEditor.tsx';
import { AnimationConstraintEditor } from './AnimationConstraintEditor.tsx';
import { AnimationMorphEditor } from './AnimationMorphEditor.tsx';
import { AnimationMorphRetargetEditor } from './AnimationMorphRetargetEditor.tsx';
import { AnimationCompressionEditor } from './AnimationCompressionEditor.tsx';
import { AnimationRetargetEditor } from './AnimationRetargetEditor.tsx';
import { AnimationSkeletonEditor } from './AnimationSkeletonEditor.tsx';
import { AnimationLayerEditor } from './AnimationLayerEditor.tsx';
import { AnimationMachineEditor } from './AnimationMachineEditor.tsx';
import {
  AnimationKeyEditor,
  type AnimationKeySelection,
} from './AnimationKeyEditor.tsx';
import { AnimationTimelinePose } from './AnimationTimelinePose.tsx';
import { useSceneSocketPreview } from './use-scene-socket-preview.ts';
import { SceneAnimationEditor } from './SceneAnimationEditor.tsx';
import { SceneSocketEditor } from './SceneSocketEditor.tsx';
import { animationTimelineView } from './animation-timeline-view.ts';
import { AnimationImportDialog } from './AnimationImportDialog.tsx';
import { ComponentFieldEditor } from './ComponentFieldEditor.tsx';
import { AudioPreviewControls } from './features/shared-assets/SharedAudioPreview.tsx';
import { AnimationSourceInspector } from './AnimationSourceInspector.tsx';
import { DirectionalShadowEditor } from './DirectionalShadowEditor.tsx';
import { AmbientLightEditor } from './AmbientLightEditor.tsx';
import {
  sameEditorRevision,
  type EditorBuffer,
} from './features/documents/index.ts';
import {
  Bot,
  Box,
  Boxes,
  Braces,
  Bug,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Cpu,
  File,
  FileCode2,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  GitBranch,
  Image,
  Import,
  Inspect,
  Lock,
  Unlock,
  Layers3,
  ListChecks,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Pause,
  Play,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  Square,
  TestTube2,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  memo,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';

import type { ProjectSummary } from '../../contracts/project.ts';
import type {
  DiffReviewPreferences,
  StudioDocumentKind,
  StudioWorkspaceState,
  WorkspaceFile,
  WorkspaceCommandResult,
  WorkspaceSnapshot,
} from '../../workspace/workspace-types.ts';
import type { CodexTurnMode } from '../codex-process-manager.ts';

import type { ProviderModelCatalog } from '../../settings/provider-model-catalog-service.ts';

import type {
  ProjectReferenceIndex,
  ProjectSearchMatch,
} from '../../workspace/studio-language-service.ts';
import { createProjectReferenceGraph } from '../../workspace/project-reference-graph.ts';

import type {
  PrefabDocument,
  SceneComponentDocument,
  SceneDocument,
} from '../../contracts/scene-documents.ts';
import type { ComponentDescriptor } from '../../capabilities/capability-registry.ts';
import type { ComponentField } from '../../contracts/component-definitions.ts';
import { WindowControls } from './WindowControls.tsx';
import { ProjectSourceModels } from './project-source-models.tsx';
import {
  DiffEditor,
  SourceEditor,
  type DiffReviewAction,
  type EditorDiagnostic,
} from './SourceEditor.tsx';
import { EngineViewport } from './EngineViewport.tsx';
import { ModelEditor } from './ModelEditor.tsx';
import {
  ModelImportDialog,
  type ModelReimportTarget,
} from './ModelImportDialog.tsx';
import {
  ModelResourceDialog,
  type ModelBindingTarget,
} from './ModelResourceDialog.tsx';
import { ModelPartsTree, ModelInspector } from './ModelPanels.tsx';
import {
  validControlSelection,
  type ControlSelection,
} from '../../model/control-selection.ts';
import {
  ImportedModelParts,
  ImportedModelInspector,
} from './ImportedModelPanels.tsx';
import type { ImportedModelSummary } from './ModelEditor.tsx';
import { ModelDraftClient } from './model-draft-client.ts';
import { loadModelMaterials } from './model-material-loader.ts';
import { MaterialEditor } from './MaterialEditor.tsx';
import { materialGenerationRequest } from './material-generation-request.ts';
import {
  editMaterialDraft,
  replayMaterialDraft,
  materialHistoryAvailable,
} from './material-draft-history.ts';
import { parseMaterialSource } from '../../model/material-source.ts';
import { parseModelRecipe } from '../../model/model-recipe.ts';
import { modelDocumentContext } from './model-document-context.ts';
import { toggleModelSelection } from './model-box-selection.ts';
import { ModelDocumentError } from '../../contracts/model-error.ts';
import { ChangeSetReviewDialog } from './ChangeSetReviewDialog.tsx';
import {
  applySceneTransformPreview,
  sceneTransformDeltaFromPointer,
  type SceneTransformPreview,
} from './scene-transform-preview.ts';

function stringValue(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}
import { projectEditorScene } from './scene-editor-projection.ts';
import { findSceneTransform, sceneTransformSpace } from '../../commands/scene-transform-target.ts';

type Props = {
  project: ProjectSummary;
  initialWorkspace: WorkspaceSnapshot;
  onClose: () => Promise<void>;
  onOpenLibrary: (refresh: () => Promise<void>) => void;
  onError: (message: string | null) => void;
};

type Activity = StudioWorkspaceState['activity'];
type RightPanel = StudioWorkspaceState['rightPanel'];
type BottomPanel = StudioWorkspaceState['bottomPanel'];
type SceneTool = 'select' | 'move' | 'rotate' | 'scale';
type TextPromptState = {
  title: string;
  label: string;
  value: string;
  multiline: boolean;
  confirmLabel: string;
};
type PopupPosition = {
  x: number;
  y: number;
};
type DocumentTabMenuState = PopupPosition & {
  path: string;
};
const defaultDiffReviewPreferences: DiffReviewPreferences = {
  viewMode: 'auto',
  ignoreTrimWhitespace: false,
  wordWrap: false,
  hideUnchangedRegions: true,
  contextLineCount: 3,
};
type TreeNode = {
  name: string;
  path: string;
  children: TreeNode[];
  file?: WorkspaceFile;
};
type GitDecorationStatus = NonNullable<WorkspaceFile['gitStatus']> | 'mixed';

const gitDecoration = {
  clean: { label: '无更改', badge: '' },
  modified: { label: '已修改', badge: 'M' },
  added: { label: '已新增', badge: 'A' },
  deleted: { label: '已删除', badge: 'D' },
  renamed: { label: '已重命名', badge: 'R' },
  untracked: { label: '未跟踪', badge: 'U' },
  conflicted: { label: '存在冲突', badge: '!' },
  mixed: { label: '包含多种更改', badge: '' },
} satisfies Record<GitDecorationStatus, { label: string; badge: string }>;

const activityItems: Array<{
  id: Activity;
  label: string;
  icon: typeof FolderOpen;
}> = [
  { id: 'explorer', label: '资源管理器', icon: FolderOpen },
  { id: 'search', label: '搜索', icon: Search },
  { id: 'source-control', label: '源代码管理', icon: GitBranch },
  { id: 'assets', label: '资源', icon: Image },
  { id: 'tests', label: '测试', icon: TestTube2 },
  { id: 'build', label: '构建', icon: Wrench },
  { id: 'extensions', label: '扩展与能力', icon: Boxes },
  { id: 'settings', label: '设置', icon: Settings },
];

// Runtime publications do not change navigation. Keep its controls and icons
// owned by the selected activity instead of rebuilding them for every Tick.
const ActivityBar = memo(function ActivityBar({ activity, onSelect }: {
  activity: Activity;
  onSelect: (activity: Activity) => void;
}) {
  return (
        <nav className="activity-bar" aria-label="主要工具">
          {activityItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                className={activity === item.id ? 'active' : ''}
                title={item.label}
                aria-label={item.label}
                aria-pressed={activity === item.id}
                onClick={() => onSelect(item.id)}
                onKeyDown={(event) => {
                  if (!['Enter', ' '].includes(event.key)) return;
                  event.preventDefault();
                  onSelect(item.id);
                }}
              >
                <Icon />
              </button>
            );
          })}
        </nav>
  );
});

const changeSetStatusLabels = {
  awaitingApproval: '待应用',
  approved: '已批准',
  applied: '已应用',
  tested: '已测试',
  failed: '失败',
  rolledBack: '已回滚',
  rejected: '已拒绝',
} satisfies Record<StudioChangeSet['status'], string>;

function unwrap<T>(result: CommandResult<T>): T {
  if (!result.ok)
    throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.value;
}

type ResourceDependencies = { referencedBy: string[]; references: string[] };

function resourcePathsLabel(result: ResourceDependencies | null | undefined, direction: keyof ResourceDependencies) {
  if (result === null) return '读取失败';
  if (result === undefined) return '读取中…';
  return result[direction].join('、') || '无';
}

function documentKind(file: WorkspaceFile): StudioDocumentKind {
  if (file.path.endsWith('.model.json') || file.path.endsWith('.import.json'))
    return 'model';
  if (file.kind === 'scene') return 'scene-2d';
  if (file.kind === 'prefab') return 'prefab';
  if (file.path.endsWith('.material.json')) return 'material';
  if (file.path.endsWith('.animation.json')) return 'animation';
  if (file.path.endsWith('.wgsl')) return 'material';
  if (file.kind === 'script' || /\.(?:json|md|toml|txt|ts)$/u.test(file.path))
    return 'code';
  if (file.kind === 'asset') return 'resource';
  return 'code';
}

function sceneWorld(scene: SceneDocument) {
  return {
    name: scene.name,
    entities: scene.objects,
  };
}

function fileIcon(file: WorkspaceFile) {
  if (file.kind === 'scene') return Layers3;
  if (file.kind === 'script') return FileCode2;
  if (file.kind === 'prefab') return Box;
  if (file.kind === 'asset') return Image;
  if (file.kind === 'test') return TestTube2;
  return File;
}

function buildTree(files: WorkspaceFile[]): TreeNode[] {
  const root: TreeNode = { name: '', path: '', children: [] };
  for (const file of files) {
    let parent = root;
    const segments = file.path.split('/');
    segments.forEach((segment, index) => {
      const path = segments.slice(0, index + 1).join('/');
      let node = parent.children.find(
        (candidate) => candidate.name === segment,
      );
      if (!node) {
        node = { name: segment, path, children: [] };
        parent.children.push(node);
      }
      if (index === segments.length - 1) node.file = file;
      parent = node;
    });
  }
  const sort = (nodes: TreeNode[]) => {
    nodes.sort((left, right) => {
      const leftFolder = left.children.length > 0 ? 0 : 1;
      const rightFolder = right.children.length > 0 ? 0 : 1;
      return leftFolder - rightFolder || left.name.localeCompare(right.name);
    });
    nodes.forEach((node) => sort(node.children));
  };
  sort(root.children);
  return root.children;
}

function treeGitStatus(node: TreeNode): GitDecorationStatus {
  if (node.file) return node.file.gitStatus ?? 'clean';
  const changed = new Set(
    node.children
      .map((child) => treeGitStatus(child))
      .filter((status) => status !== 'clean'),
  );
  if (changed.size === 0) return 'clean';
  return changed.size === 1
    ? (changed.values().next().value ?? 'clean')
    : 'mixed';
}

function componentDescriptor(
  descriptors: ComponentDescriptor[],
  type: unknown,
): ComponentDescriptor | undefined {
  return descriptors.find((descriptor) => descriptor.type === String(type));
}

function componentValue(
  component: SceneComponentDocument,
  field: string,
): unknown {
  return component.data[field];
}

function displayValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean')
    return `${value}`;
  if (value === null || value === undefined) return '';
  return JSON.stringify(value);
}


function authoringSnapshot(result: WorkspaceCommandResult): WorkspaceSnapshot {
  if (result.refresh !== 'authoring')
    throw new Error(`命令 ${result.command} 未交付所需的项目更新。`);
  return result.snapshot;
}

export function Workbench({
  project,
  initialWorkspace,
  onClose,
  onOpenLibrary,
  onError,
}: Props) {
  const initialSpace = initialWorkspace.scenes?.find(
    (scene) => scene.path === initialWorkspace.entryScene,
  )?.space;
  const defaultDocuments: DocumentTab[] = [
    {
      path: 'studio://overview',
      title: '项目概览',
      kind: 'overview',
      pinned: true,
    },
    {
      path: initialWorkspace.entryScene,
      title: initialWorkspace.entryScene.split('/').at(-1) ?? 'Scene',
      kind:
        initialSpace === '3d'
          ? 'scene-3d'
          : initialSpace === 'ui'
            ? 'ui'
            : 'scene-2d',
      pinned: false,
    },
  ];
  const [workspace, setWorkspace] = useState(initialWorkspace);
  const [runtimeStore] = useState(() => createWorkbenchRuntimeStore(initialWorkspace.runtime));
  const runtimeSubscription = useRef<ReturnType<typeof ownWorkbenchRuntimeSubscription> | null>(null);
  const runtimeLifecycle = useWorkbenchRuntimeLifecycle(runtimeStore);
  const nativePreview = useNativePreview(workspace.root);
  const [activity, setActivity] = useState<Activity>('explorer');
  const [rightPanel, setRightPanel] = useState<RightPanel>('inspector');
  const [bottomPanel, setBottomPanel] = useState<BottomPanel>('console');
  const {
    session: documentSession,
    documents,
    activeDocument,
    buffers,
    inspectorDraftPaths,
  } = useDocumentSession(defaultDocuments);
  const modelClient = useRef<ModelDraftClient | null>(null);
  const [modelBusy, setModelBusy] = useState(false);
  const modelBusyRef = useRef(false);
  const [modelError, setModelError] = useState<string | null>(null);
  const [modelImportOpen, setModelImportOpen] = useState(false);
  const [animationImportOpen, setAnimationImportOpen] = useState(false);
  const [modelReimportTarget, setModelReimportTarget] = useState<
    ModelReimportTarget | undefined
  >();
  const [modelBinding, setModelBinding] = useState<
    (ModelBindingTarget & { path: string; resourceId: string }) | null
  >(null);
  const [modelSelections, setModelSelections] = useState<
    Record<string, string[]>
  >({});
  const [modelHistory, setModelHistory] = useState<
    Record<string, { canUndo: boolean; canRedo: boolean }>
  >({});
  const [controlSelections, setControlSelections] = useState<
    Record<string, ControlSelection>
  >({});
  const [sweepPathSelections, setSweepPathSelections] = useState<
    Record<
      string,
      import('../../model/control-selection.ts').SweepPathSelection
    >
  >({});
  useEffect(() => () => modelClient.current?.dispose(), []);
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);
  const [selectedEntityIds, setSelectedEntityIds] = useState<string[]>([]);
  const [sceneTool, setSceneTool] = useState<SceneTool>('select');
  const [gizmoChoice, setGizmoChoice] = useState<{
    root: string; scene: string; objectId: string; componentId: string;
  } | null>(null);
  const [sceneTransformPreview, setSceneTransformPreview] =
    useState<SceneTransformPreview | null>(null);
  const [sceneTransformCommitCount, setSceneTransformCommitCount] = useState(0);
  const [sceneRenderMode, setSceneRenderMode] = useState<'edit' | 'engine'>('edit');
  const [collapsedFolders, setCollapsedFolders] = useState<string[]>([]);
  const [consoleLines, setConsoleLines] = useState<string[]>([
    `[studio] 已打开 ${project.manifest.name}`,
    `[project] ${project.root}`,
  ]);
  const [operationBusy, setBusy] = useState(false);
  const [projectClosing, setProjectClosing] = useState(false);
  const busy = operationBusy || projectClosing;
  const [changeReview, setChangeReview] = useState<StudioChangeSet | null>(
    null,
  );
  const [buildActive, setBuildActive] = useState(false);
  const [buildTarget,setBuildTarget] = useState<'desktop'|'android'>(project.manifest.defaultTarget==='aarch64-linux-android'?'android':'desktop');
  const [searchText, setSearchText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [searchResults, setSearchResults] = useState<ProjectSearchMatch[]>([]);
  const { session: copilotSession, codex } = useCopilotSession(project.root);
  const setCopilotMode = copilotSession.setMode;
  const {
    session: settingsSession,
    settingsScope,
    studioPreferences,
    agentPreferences,
    aiToolPreferences,
    credentials,
    assetRoutes,
  } = useSettingsSession();
  const setSettingsScope = settingsSession.setScope;
  const [leftWidth, setLeftWidth] = useState(244);
  const [rightWidth, setRightWidth] = useState(310);
  const [bottomHeight, setBottomHeight] = useState(190);
  const [runtimePreviewExpanded, setRuntimePreviewExpanded] = useState(false);
  const [outlineCollapsed, setOutlineCollapsed] = useState(false);
  const [filesCollapsed, setFilesCollapsed] = useState(false);
  const [diffReviewPreferences, setDiffReviewPreferences] =
    useState<DiffReviewPreferences>(defaultDiffReviewPreferences);
  const [resizeTarget, setResizeTarget] = useState<
    'left' | 'right' | 'bottom' | null
  >(null);
  const resizeTargetRef = useRef<'left' | 'right' | 'bottom' | null>(null);
  const resizeValuesRef = useRef({ leftWidth, rightWidth, bottomHeight });
  const workspaceRef = useRef<HTMLDivElement>(null);
  const sceneTransformCommitQueues = useRef(new Map<string, Promise<void>>());
  const [fileMenu, setFileMenu] = useState<{
    path: string;
    x: number;
    y: number;
  } | null>(null);
  const [documentTabMenu, setDocumentTabMenu] =
    useState<DocumentTabMenuState | null>(null);
  const [textPrompt, setTextPrompt] = useState<TextPromptState | null>(null);
  const textPromptResolver = useRef<((value: string | null) => void) | null>(
    null,
  );
  const [mainMenu, setMainMenu] = useState<
    'file' | 'edit' | 'view' | 'project' | 'run' | null
  >(null);
  const [mainMenuPosition, setMainMenuPosition] = useState<PopupPosition>({
    x: 0,
    y: 38,
  });
  const [testRuns, setTestRuns] = useState<
    Record<
      string,
      {
        status: 'idle' | 'running' | 'passed' | 'failed';
        baseResult: string | undefined;
        durationMs?: number;
        tick?: number;
        error?: string;
      }
    >
  >({});
  const currentTestRun = (path: string) => {
    const local = testRuns[path];
    const durable = workspace.testRuns?.[path];
    return local &&
      (local.status === 'running' ||
        !durable ||
        `${durable.testRunId}:${durable.completedAt}` === local.baseResult)
      ? local
      : (durable ?? local);
  };
  const testStatusLabel = (status?: string) =>
    ({
      running: '运行中',
      passed: '上次通过',
      failed: '上次失败',
      unavailable: '历史不可用',
    })[status ?? ''] ?? '暂无记录';
  const [gitWorkspace, setGitWorkspace] = useState<{
    branch: string;
    history: Array<{
      commit?: string;
      author?: string;
      date?: string;
      subject?: string;
    }>;
    branches: string[];
    remotes: Array<{ name?: string; url?: string; direction?: string }>;
    stashes: Array<{ ref?: string; subject?: string }>;
  }>({ branch: '', history: [], branches: [], remotes: [], stashes: [] });
  const [commitMessage, setCommitMessage] = useState('');
  const [editorDiagnostics, setEditorDiagnostics] = useState<
    Record<string, EditorDiagnostic[]>
  >({});
  const [editorNavigation, setEditorNavigation] = useState<{
    path: string;
    line: number;
    column: number;
    nonce: number;
  } | null>(null);
  const [sourceDebugView,setSourceDebugView]=useState<ScriptDebugView|null>(null);
  const [sourceBreakpointRequest,setSourceBreakpointRequest]=useState<SourceBreakpointRequest>();
  const [diffs, setDiffs] = useState<
    Record<
      string,
      {
        path: string;
        before: string;
        after: string;
        source: 'git' | 'changeset';
        context?: string;
        originalLabel: string;
        modifiedLabel: string;
        gitStatus?: WorkspaceFile['gitStatus'];
        tracked?: boolean;
        staged?: boolean;
        unstaged?: boolean;
        changeSetId?: string;
      }
    >
  >({});
  const [diffRestoreErrors, setDiffRestoreErrors] = useState<
    Record<string, string>
  >({});
  const [diffReadAttempt, setDiffReadAttempt] = useState(0);
  const [resourceDiffs, setResourceDiffs] = useState<Record<string,ResourceReview>>({});
  const [changeSets, setChangeSets] = useState<StudioChangeSet[]>([]);
  const changeSetRefresh = useRef<ChangeSetRefreshQueue | null>(null);
  const [buildReports, setBuildReports] = useState<
    Record<string, Record<string, unknown>>
  >({});
  const [packageFeedback, setPackageFeedback] = useState({
    status: 'idle',
    text: '先构建，再验证已有 ZIP；验证不会自动重建。',
  });
  const [sceneDocuments, setSceneDocuments] = useState<
    Record<string, SceneDocument>
  >({});
  const pendingApprovalCount = codex?.pendingApprovals.length ?? 0;
  const {
    session: assetJobsSession,
    assetProviders,
    assetJobDraft,
  } = useAssetJobsSession(
    activity === 'assets',
    settingsSession.applyAssetRouting,
    onError,
  );
  const setAssetJobView = assetJobsSession.setView;
  const setAssetJobDraft = assetJobsSession.updateDraft;
  const setAssetJobManualModel = assetJobsSession.setManualModel;
  const refreshAssetJobs = assetJobsSession.refresh;
  const [animationPlayhead, setAnimationPlayhead] = useState(0);
  const [animationKeyEditing, setAnimationKeyEditing] = useState(false);
  const [animationKeySelection, setAnimationKeySelection] =
    useState<AnimationKeySelection | null>(null);
  const [animationClipId, setAnimationClipId] = useState('');
  const [selectedPrefabObjectId, setSelectedPrefabObjectId] = useState<
    string | null
  >(null);
  const [prefabOverrideResult, setPrefabOverrideResult] = useState<{
    key: string;
    overrides: Array<{ field: string; source: unknown; instance: unknown }>;
  }>({ key: '', overrides: [] });

  const [assetPreviews, setAssetPreviews] = useState<Record<string, string>>(
    {},
  );
  const [staticResourceDocument, setStaticResourceDocument] = useState<(UploadResourceDocument & { projectRoot: string }) | null>(null);
  const staticResourceRef = useRef<(UploadResourceDocument & { projectRoot: string }) | null>(null);
  const frameUploadTabCache=useRef<FrameUploadTabSnapshot|null>(null);
  const frameUploadCache=useMemo(()=>({get:()=>frameUploadTabCache.current,set:(value:FrameUploadTabSnapshot|null)=>{frameUploadTabCache.current=value;}}),[]);
  const controllerUploadTabCache=useRef<ControllerUploadTabSnapshot|null>(null);
  const controllerUploadCache=useMemo(()=>({get:()=>controllerUploadTabCache.current,set:(value:ControllerUploadTabSnapshot|null)=>{controllerUploadTabCache.current=value;}}),[]);
  const meshUploadTabCache = useRef<MeshUploadTabSnapshot | null>(null);
  const meshUploadCache = useMemo(() => ({get:()=>meshUploadTabCache.current,set:(value:MeshUploadTabSnapshot|null)=>{meshUploadTabCache.current=value;}}),[]);
  const staticUploadTabCache = useRef<StaticUploadTabSnapshot | null>(null);
  const staticUploadCache = useMemo(() => ({
    get: () => staticUploadTabCache.current,
    set: (value: StaticUploadTabSnapshot | null) => { staticUploadTabCache.current = value; },
  }), []);
  const [staticResourcePaths, setStaticResourcePaths] = useState<ReadonlySet<string>>(new Set());
  const staticResourceLife = useRef({ alive: true, root: workspace.root });
  staticResourceLife.current.root = workspace.root;
  useEffect(() => {
    const life = staticResourceLife.current, resource = staticResourceRef, tabCache = staticUploadTabCache, meshCache = meshUploadTabCache, controllerCache = controllerUploadTabCache, frameCache = frameUploadTabCache;
    life.alive = true;
    setStaticResourceDocument(null);
    setStaticResourcePaths(new Set());
    return () => {
      life.alive = false;
      disposeStaticResourceDocument(resource.current);
      resource.current = null;
      tabCache.current = null;
      meshCache.current = null;
      controllerCache.current = null;
      frameCache.current = null;
    };
  }, [workspace.root]);
  const [resourceDependencies, setResourceDependencies] = useState<
    Partial<Record<string, ResourceDependencies | null>>
  >({});
  const [missingResources, setMissingResources] = useState<
    Array<{ path: string; referencedBy: string[] }>
  >([]);
  const [referenceIndex, setReferenceIndex] =
    useState<ProjectReferenceIndex | null>(null);

  const requestText = (
    title: string,
    initialValue = '',
    options: {
      label?: string;
      multiline?: boolean;
      confirmLabel?: string;
    } = {},
  ) =>
    new Promise<string | null>((resolve) => {
      textPromptResolver.current?.(null);
      textPromptResolver.current = resolve;
      setTextPrompt({
        title,
        label: options.label ?? title,
        value: initialValue,
        multiline: options.multiline ?? false,
        confirmLabel: options.confirmLabel ?? '确定',
      });
    });

  const resolveTextPrompt = (value: string | null) => {
    const resolve = textPromptResolver.current;
    textPromptResolver.current = null;
    setTextPrompt(null);
    resolve?.(value);
  };

  useEffect(
    () => () => {
      textPromptResolver.current?.(null);
      textPromptResolver.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!resizeTargetRef.current)
      resizeValuesRef.current = { leftWidth, rightWidth, bottomHeight };
  }, [leftWidth, rightWidth, bottomHeight]);

  // Snapshot refreshes recreate file DTOs even when navigation is unchanged.
  // Compare their content only on a new file array, never on ordinary ticks.
  const treeSource = useMemo(() => JSON.stringify(workspace.files), [workspace.files]);
  const tree = useMemo(
    () => buildTree(JSON.parse(treeSource) as WorkspaceFile[]),
    [treeSource],
  );
  const activeTab =
    documents.find((document) => document.path === activeDocument) ?? null;
  const activeBuffer = activeTab ? buffers[activeTab.path] : undefined;
  const isNativeUiDocument = useMemo(() => {
    if (!activeBuffer?.savedSource || !activeTab?.path.endsWith('.json')) return false;
    try { return JSON.parse(activeBuffer.savedSource)?.version === 'native-ui-document/1'; }
    catch { return false; }
  }, [activeBuffer?.savedSource, activeTab?.path]);
  const isNativeUiDocument2 = useMemo(() => {
    if (!activeBuffer?.savedSource || !activeTab?.path.endsWith('.json')) return false;
    try { return JSON.parse(activeBuffer.savedSource)?.version === 'native-ui-document/2'; }
    catch { return false; }
  }, [activeBuffer?.savedSource, activeTab?.path]);
  const [uiEditHistory,setUiEditHistory] = useState<{path:string;command:'undo'|'redo';nonce:number}>();
  const [importedPreview, setImportedPreview] = useState<{
    path: string;
    model: ImportedModelSummary;
  } | null>(null);
  const activeImport = useMemo(() => {
    if (
      activeTab?.kind !== 'model' ||
      !activeTab.path.endsWith('.import.json') ||
      !activeBuffer
    )
      return undefined;
    let importId = '',
      resourceId = '';
    try {
      const value = JSON.parse(activeBuffer.source);
      if (value.kind === 'imported-mesh' && typeof value.importId === 'string')
        importId = value.importId;
      if (typeof value.resourceId === 'string') resourceId = value.resourceId;
    } catch {
      /* worker returns a structured invalid-import diagnostic */
    }
    return { importId, resourceId, descriptorHash: activeBuffer.baseHash };
  }, [activeTab, activeBuffer]);
  const activeImportSummary =
    importedPreview && importedPreview.path === activeTab?.path
      ? importedPreview.model
      : null;
  const activeModel = useMemo(() => {
    if (activeTab?.kind !== 'model' || !activeBuffer) return null;
    try {
      return parseModelRecipe(activeBuffer.source);
    } catch {
      return null;
    }
  }, [activeTab?.kind, activeBuffer]);
  const activeModelSelection = useMemo(() => {
    const valid = new Set(
      activeModel?.parts.map((part) => part.id) ??
        activeImportSummary?.nodes.map((node) => node.id) ??
        [],
    );
    return (activeTab ? (modelSelections[activeTab.path] ?? []) : []).filter(
      (id) => valid.has(id),
    );
  }, [activeModel, activeTab, modelSelections, activeImportSummary]);
  const activeFile = activeTab
    ? workspace.files.find((file) => file.path === activeTab.path)
    : undefined;
  const [runtimeInputFailure, setRuntimeInputFailure] = useState<{
    identity: string;
    message: string;
  } | null>(null);
  const runtimeInputIdentity = `${workspace.root}:${runtimeLifecycle.sessionId}:${runtimeLifecycle.generation}`;
  const runtimeInputError = runtimeInputFailure?.identity === runtimeInputIdentity
    ? runtimeInputFailure.message : null;
  const dirtyPaths = [...new Set([
    ...inspectorDraftPaths,
    ...Object.entries(buffers).filter(([, buffer]) => buffer.source !== buffer.savedSource).map(([path]) => path),
  ])];
  const activeSceneDocument = activeTab
    ? sceneDocuments[activeTab.path]
    : undefined;
  const sceneObjectsById = useMemo(
    () => new Map(activeSceneDocument?.objects.map(object => [object.id, object])),
    [activeSceneDocument],
  );
  const gizmoTarget = (objectId: string) => {
    const object = sceneObjectsById.get(objectId);
    const choice = gizmoChoice?.root === workspace.root &&
      gizmoChoice.scene === activeTab?.path && gizmoChoice.objectId === objectId
      ? gizmoChoice.componentId : undefined;
    const component = findSceneTransform(object, choice) ?? findSceneTransform(object);
    const space = component && sceneTransformSpace(component.type);
    return component && space ? { componentId: component.id, space } : undefined;
  };
  const activeWorld = activeSceneDocument
    ? sceneWorld(activeSceneDocument)
    : undefined;
  const previewedSceneDocument = useMemo(
    () =>
      activeSceneDocument &&
      sceneTransformPreview?.scenePath === activeTab?.path
        ? applySceneTransformPreview(activeSceneDocument, sceneTransformPreview)
        : activeSceneDocument,
    [activeSceneDocument, activeTab?.path, sceneTransformPreview],
  );
  const [socketPreviewRefresh, setSocketPreviewRefresh] = useState(0);
  const nativeSceneFrame = activeTab?.kind === 'scene-3d' && sceneRenderMode === 'engine';
  const sceneResourceContext=useSceneResourceContext(workspace.root,activeTab?.path,activeSceneDocument,socketPreviewRefresh);
  const resourceScenePreview=useMemo(()=>{
    if(nativeSceneFrame)return{snapshot:null,status:sceneResourceContext.status,error:sceneResourceContext.error};
    if(!previewedSceneDocument||sceneResourceContext.status!=='ready')return{snapshot:null,status:sceneResourceContext.status,error:sceneResourceContext.error};
    try{return{snapshot:projectEditorScene({scene:previewedSceneDocument,nativeResources:sceneResourceContext.data.resources,nativeSelectedRender:sceneResourceRenderSelection(sceneResourceContext.data)?.version==='native-scene-render/1',nativeRenderSelection:sceneResourceRenderSelection(sceneResourceContext.data)}),status:'ready' as const,error:undefined};}
    catch(reason){return{snapshot:null,status:'error' as const,error:String(reason)};}
  },[nativeSceneFrame,previewedSceneDocument,sceneResourceContext.status,sceneResourceContext.data,sceneResourceContext.error]);
  const authoredSceneProjection=resourceScenePreview.snapshot;
  const socketPreview = useSceneSocketPreview(
    !nativeSceneFrame ? activeTab?.path : undefined,
    !nativeSceneFrame ? activeSceneDocument : undefined,
    !nativeSceneFrame ? authoredSceneProjection : null,
    socketPreviewRefresh,
  );
  const scenePreview=resourceScenePreview.status==='ready'?socketPreview:resourceScenePreview;
  const activeSceneProjection = scenePreview.snapshot;
  const projectedAssetPaths = useMemo(
    () => (authoredSceneProjection?.payload.resources ?? [])
      .map((resource) => resource.projectPath)
      .filter((path, index, values) => values.indexOf(path) === index),
    [authoredSceneProjection],
  );
  const selectedEntity = activeWorld?.entities.find(
    (entity) => entity.id === selectedEntityId,
  );
  const prefabOverrideKey =
    activeTab?.kind.startsWith('scene') && selectedEntity?.prefab
      ? `${activeTab.path}:${selectedEntity.id}:${selectedEntity.prefab}`
      : '';
  const prefabOverrides =
    prefabOverrideResult.key === prefabOverrideKey
      ? prefabOverrideResult.overrides
      : [];
  const referenceGraph = useMemo(() => referenceIndex ? createProjectReferenceGraph(referenceIndex) : null, [referenceIndex]);
  const selectedReferenceSymbols = useMemo(() => selectedEntityId && activeTab?.path
    ? referenceGraph?.objectLinks(activeTab.path, selectedEntityId) ?? [] : [],
  [referenceGraph, selectedEntityId, activeTab?.path]);
  const componentTypes = useSceneComponentTypes(workspace, activeSceneDocument ? activeTab?.path : undefined, onError);
  const activePrefab = (() => {
    if (activeTab?.kind !== 'prefab' || !activeBuffer) return null;
    try {
      const value = JSON.parse(activeBuffer.source) as PrefabDocument;
      return Array.isArray(value.objects) ? value : null;
    } catch {
      return null;
    }
  })();
  const activeMaterial = (() => {
    if (activeTab?.kind !== 'material' || !activeBuffer) return null;
    try {
      const value = JSON.parse(activeBuffer.source) as Record<string, unknown>;
      return value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : null;
    } catch {
      return null;
    }
  })();
  const activeAnimation = (() => {
    if (activeTab?.kind !== 'animation' || !activeBuffer) return null;
    try {
      const value = JSON.parse(activeBuffer.source) as Record<string, unknown>;
      return value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : null;
    } catch {
      return null;
    }
  })();

  const updateStructuredDocument = (patch: Record<string, unknown>) => {
    if (!activeTab || !activeBuffer) return;
    try {
      const document = JSON.parse(activeBuffer.source) as Record<
        string,
        unknown
      >;
      const source = `${JSON.stringify({ ...document, ...patch }, null, 2)}\n`;
      documentSession.updateBuffers((current) => ({
        ...current,
        [activeTab.path]: { ...activeBuffer, source },
      }));
    } catch {
      onError('先修复 JSON 语法，才能使用可视化编辑器。');
    }
  };

  const appendConsole = (line: string) =>
    setConsoleLines((current) => [...current.slice(-199), line]);

  const selectEntity = (id: string | null, additive = false) => {
    if (!id) {
      if (!additive) {
        setSelectedEntityIds([]);
        setSelectedEntityId(null);
      }
      return;
    }
    setSelectedEntityIds((current) =>
      additive
        ? current.includes(id)
          ? current.filter((candidate) => candidate !== id)
          : [...current, id]
        : [id],
    );
    setSelectedEntityId(id);
    setRightPanel('inspector');
  };

  const guarded = async (
    operation: () => Promise<void>,
    reportError?: (message: string | null) => void,
  ) => {
    setBusy(true);
    onError(null);
    reportError?.(null);
    try {
      await operation();
    } catch (reason) {
      const message = String(reason);
      onError(message);
      reportError?.(message);
      appendConsole(`[error] ${message}`);
      setBottomPanel('problems');
    } finally {
      setBusy(false);
    }
  };

  const execute = async (
    command: string,
    input: Record<string, unknown> = {},
  ) => {
    const requestedRuntime = runtimeStore.getSnapshot();
    const result = unwrap(
      await window.aiGameStudio.workspace.execute(command, input, workspace.root),
    );
    switch (result.refresh) {
      case 'authoring': setWorkspace(result.snapshot); break;
      case 'runtime': runtimeStore.publish(result.runtime, requestedRuntime); break;
      case 'files': setWorkspace((current) => ({ ...current, files: result.files })); break;
      case 'none': break;
    }
    if (result.changed && (command === 'history.undo' || command === 'history.redo')) {
      // History can restore any Scene or one of its resource dependencies. The
      // cached Scene is derived data; reread on demand instead of displaying it
      // against the restored authoritative files.
      setSceneDocuments({});
      setSceneTransformPreview(null);
      setSocketPreviewRefresh((value) => value + 1);
    }
    appendConsole(
      `[${result.changed ? 'change' : 'command'}] ${result.message}`,
    );
    return result;
  };

  const editModel = useCallback(
    async (command: 'edit' | 'undo' | 'redo', operations?: unknown[]) => {
      if (!activeTab || !activeBuffer || modelBusyRef.current) return false;
      const path = activeTab.path,
        source = activeBuffer.source,
        sourceHash = activeBuffer.baseHash;
      modelBusyRef.current = true;
      const operation = documentSession.beginValidation(path, sourceHash);
      let validatedSource: string | null = null;
      setModelBusy(true);
      setModelError(null);
      try {
        modelClient.current ??= new ModelDraftClient(
          undefined,
          async (sources, request, signal) => {
            const extraIds = Array.isArray(request.operations)
              ? request.operations.flatMap((operation: unknown) => {
                  if (!operation || typeof operation !== 'object') return [];
                  const op = operation as {
                    kind?: string;
                    material?: { sourceMaterialId?: unknown };
                  };
                  return op.kind === 'material.set' &&
                    typeof op.material?.sourceMaterialId === 'string'
                    ? [op.material.sourceMaterialId]
                    : [];
                })
              : [];
            if (
              !extraIds.length &&
              !sources.some((text) =>
                parseModelRecipe(text).materials.some(
                  (material) => material.sourceMaterialId,
                ),
              )
            )
              return new Map();
            const snapshot = unwrap(
              await window.aiGameStudio.workspace.snapshot(),
            );
            return loadModelMaterials(
              sources,
              snapshot.assets,
              async (path) =>
                unwrap(await window.aiGameStudio.workspace.readText(path))
                  .source,
              signal,
              extraIds,
            );
          },
        );
        const result = await modelClient.current.run({
          path,
          source,
          sourceHash,
          command,
          operations,
        });
        if (
          documentSession.generation(path) !== operation.generation ||
          documentSession.getSnapshot().buffers[path]?.source !== source ||
          documentSession.getSnapshot().buffers[path]?.baseHash !== sourceHash
        )
          throw new Error('模型在校验期间已改变；未应用旧结果，请重新操作。');
        documentSession.updateBuffers((current) => {
          const latest = current[path];
          if (
            !latest ||
            latest.source !== source ||
            latest.baseHash !== sourceHash
          )
            return current;
          return { ...current, [path]: { ...latest, source: result.source } };
        });
        validatedSource = result.source;
        setModelHistory((current) => ({
          ...current,
          [path]: { canUndo: result.canUndo, canRedo: result.canRedo },
        }));
        return true;
      } catch (error) {
        setModelError(
          error instanceof ModelDocumentError
            ? `${error.diagnostic.code} ${error.diagnostic.path} · ${error.diagnostic.message}`
            : String(error),
        );
        return false;
      } finally {
        documentSession.finishValidation(operation, validatedSource);
        modelBusyRef.current = false;
        setModelBusy(false);
      }
    },
    [activeTab, activeBuffer, documentSession],
  );
  const controlPart = activeModel?.parts.find(
    (part) => part.id === activeModelSelection.at(-1),
  );
  const activeControlSelection =
    controlPart?.geometry.kind === 'controlMesh' && activeTab
      ? validControlSelection(
          controlPart.geometry.mesh,
          controlPart.id,
          controlSelections[activeTab.path],
        )
      : null;
  const selectControl = (selection: ControlSelection) => {
    if (activeTab && selection.partId === activeModelSelection.at(-1))
      setControlSelections((current) => ({
        ...current,
        [activeTab.path]: selection,
      }));
  };
  const selectSweepPath = (
    selection: import('../../model/control-selection.ts').SweepPathSelection,
  ) => {
    if (activeTab && selection.partId === activeModelSelection.at(-1))
      setSweepPathSelections((current) => ({
        ...current,
        [activeTab.path]: selection,
      }));
  };
  const modelActions =
    // Shared path identity is scoped to the model document, not a viewport handle.
    activeModel && activeTab
      ? {
          recipe: activeModel,
          controlSelection:
            activeTab &&
            controlSelections[activeTab.path]?.partId === controlPart?.id
              ? controlSelections[activeTab.path]
              : null,
          onControlSelect: selectControl,
          pathSelection: activeTab ? sweepPathSelections[activeTab.path] : null,
          onPathSelect: selectSweepPath,
          assets: workspace.assets,
          onCreateMaterial: async (
            material: import('../../contracts/material-source.ts').MaterialSource,
          ) => {
            const manifest = unwrap(
              await window.aiGameStudio.workspace.readText(
                'assets/asset-manifest.json',
              ),
            );
            await execute('material.create', {
              path: `assets/materials/${material.materialId.slice('material:'.length)}.material.json`,
              material,
              expectedSourceHash: null,
              expectedManifestHash: manifest.hash,
            });
            return material.materialId;
          },
          selected: activeModelSelection.at(-1) ?? null,
          selectedIds: activeModelSelection,
          onSelectMany: (ids: string[]) =>
            setModelSelections((current) => ({
              ...current,
              [activeTab.path]: ids,
            })),
          disabled: busy || modelBusy,
          onSelect: (id: string, additive = false) =>
            setModelSelections((current) => ({
              ...current,
              [activeTab.path]: additive
                ? toggleModelSelection(current[activeTab.path] ?? [], id)
                : [id],
            })),
          onEdit: (operations: unknown[]) => editModel('edit', operations),
        }
      : null;

  const loadSceneDocument = async (path: string) => {
    const value = unwrap(await window.aiGameStudio.workspace.readText(path));
    const scene = JSON.parse(value.source) as SceneDocument;
    setSceneDocuments((current) => ({ ...current, [path]: scene }));
    return scene;
  };
  const refreshViewportResources = () =>
    void guarded(async () => {
      setSocketPreviewRefresh((value) => value + 1);
      setWorkspace(unwrap(await window.aiGameStudio.workspace.snapshot()));
      if (activeTab?.kind.startsWith('scene'))
        await loadSceneDocument(activeTab.path);
    });

  const runAuthoring = async (
    command: string,
    input: Record<string, unknown> = {},
  ) => {
    const scene =
      typeof input.scene === 'string'
        ? input.scene
        : activeTab?.kind.startsWith('scene')
          ? activeTab.path
          : (workspace.activeScene ?? workspace.entryScene);
    const result = await execute(command, { ...input, scene });
    if (authoringSnapshot(result).files.some((file) => file.path === scene)) {
      await loadSceneDocument(scene);
    }
    return result;
  };

  const queueSceneTransformCommit = (
    scenePath: string,
    objectId: string,
    tool: Exclude<SceneTool, 'select'>,
    delta: SceneTransformPreview['delta'],
    expectedSourceHash?: string,
    componentId?: string,
  ) => {
    const previous =
      sceneTransformCommitQueues.current.get(scenePath) ?? Promise.resolve();
    setSceneTransformCommitCount((count) => count + 1);
    const commit = previous
      .catch(() => undefined)
      .then(async () => {
        const result = await execute(`scene.transform.${tool}`, {
          scene: scenePath,
          objectId,
          delta,
          ...(componentId === undefined ? {} : {componentId}),
          ...(expectedSourceHash?{expectedSourceHash}:{}),
        });
        if (
          sceneTransformCommitQueues.current.get(scenePath) === commit &&
          authoringSnapshot(result).files.some((file) => file.path === scenePath)
        ) {
          await loadSceneDocument(scenePath);
        }
      })
      .catch(async (reason: unknown) => {
        const message = String(reason);
        onError(message);
        appendConsole(`[error] ${message}`);
        setBottomPanel('problems');
        if (sceneTransformCommitQueues.current.get(scenePath) === commit) {
          await loadSceneDocument(scenePath).catch(() => undefined);
        }
        if(expectedSourceHash)throw reason;
      })
      .finally(() => {
        setSceneTransformCommitCount((count) => Math.max(0, count - 1));
        if (sceneTransformCommitQueues.current.get(scenePath) === commit) {
          sceneTransformCommitQueues.current.delete(scenePath);
        }
      });
    sceneTransformCommitQueues.current.set(scenePath, commit);
    return commit;
  };

  const createScene = () =>
    void guarded(async () => {
      const name = await requestText('新建 Scene', 'New Scene', {
        label: 'Scene 名称',
        confirmLabel: '下一步',
      });
      if (!name?.trim()) return;
      const normalizedName = name.trim();
      const suggested = `scenes/${normalizedName.toLowerCase().replace(/[^a-z0-9_-]+/gu, '-') || 'scene'}.scene.json`;
      const path = await requestText('新建 Scene', suggested, {
        label: 'Scene 项目相对路径',
        confirmLabel: '创建',
      });
      if (!path?.trim()) return;
      const normalizedPath = path.trim();
      const defaultSpace = project.manifest.capabilities.includes('3d')
        ? '3d'
        : project.manifest.capabilities.includes('2d')
          ? '2d'
          : 'mixed';
      const result = await runAuthoring('scene.create', {
        path: normalizedPath,
        name: normalizedName,
        space: defaultSpace,
      });
      const file = authoringSnapshot(result).files.find(
        (candidate) => candidate.path === normalizedPath,
      );
      if (file) await openFile(file);
    });

  const addSceneObject = () =>
    void guarded(async () => {
      if (!activeTab?.kind.startsWith('scene')) {
        throw new Error('请先打开一个 Scene，再添加对象。');
      }
      const existingNames = new Set(
        (activeWorld?.entities ?? []).map((entity) => entity.name),
      );
      let suggestedName = 'Game Object';
      let suffix = 2;
      while (existingNames.has(suggestedName)) {
        suggestedName = `Game Object ${suffix}`;
        suffix += 1;
      }
      const name = await requestText('添加对象', suggestedName, {
        label: '对象名称',
        confirmLabel: '创建',
      });
      if (!name?.trim()) return;
      const result = await runAuthoring('scene.object.create', {
        scene: activeTab.path,
        name: name.trim(),
        parentId: selectedEntityId,
      });
      const created = result.data as { id?: string };
      if (created.id) {
        setSelectedEntityId(created.id);
        setSelectedEntityIds([created.id]);
        setRightPanel('inspector');
        appendConsole(`[scene] 已创建 ${created.id}`);
      }
    });

  const addComponent = (type: string) => {
    if (!selectedEntity || !activeTab?.kind.startsWith('scene')) return;
    void guarded(async () => {
      await runAuthoring('scene.component.add', {
        scene: activeTab.path,
        objectId: selectedEntity.id,
        type,
      });
    });
  };

  const chooseModelResource = (componentId: string) => {
    if (busy || !selectedEntity || !activeTab?.kind.startsWith('scene')) return;
    const scene = activeTab.path,
      objectId = selectedEntity.id;
    void guarded(async () => {
      const resources = workspace.assets.flatMap((asset) => {
        const source = asset.source as Record<string, unknown> | undefined;
        return asset.kind === 'mesh' &&
          typeof asset.id === 'string' &&
          (source?.type === 'model-recipe' ||
            source?.type === 'imported-mesh') &&
          typeof source.path === 'string'
          ? [{ id: asset.id, path: source.path }]
          : [];
      });
      if (!resources.length)
        throw new Error('尚无已发布模型。请先在模型编辑器中发布资源。');
      const saved = unwrap(await window.aiGameStudio.workspace.readText(scene));
      if (
        sceneDocuments[scene] &&
        JSON.stringify(JSON.parse(saved.source)) !==
          JSON.stringify(sceneDocuments[scene])
      )
        throw new Error('场景已改变，请刷新场景后再绑定模型。');
      const current = selectedEntity.components.find(
        (item) => item.id === componentId,
      );
      const resource =
        resources.find(
          (item) => item.id === current?.data.mesh,
        ) ?? resources[0];
      setModelBinding({
        scene,
        objectId,
        componentId,
        expectedSceneHash: saved.hash,
        resources,
        path: resource.path,
        resourceId: resource.id,
      });
    });
  };

  const updateComponent = async (
    componentId: string,
    field: string,
    value: unknown,
  ) => {
    if (!selectedEntity || !activeTab?.kind.startsWith('scene'))
      throw Error('请选择场景对象后再编辑组件。');
    const scene = activeTab.path;
    const original = activeSceneDocument?.objects
      .find((object) => object.id === selectedEntity.id)?.components
      .find((component) => component.id === componentId);
    if (!original) throw Error('组件源数据不可用，请重新打开场景。');
    try {
      await runAuthoring('scene.component.update', {
        scene,
        objectId: selectedEntity.id,
        componentId,
        data: { [field]: value },
        expectedData: original.data,
      });
    } catch (reason) {
      // Refresh the displayed source without discarding or resubmitting its draft.
      // Keep the original write error if the scene has also been removed/closed.
      await loadSceneDocument(scene).catch(() => undefined);
      throw reason;
    }
  };

  const applySceneGizmo = (axis: 'x' | 'y' | 'z', direction: -1 | 1) => {
    if (
      sceneTool === 'select' ||
      !activeTab?.kind.startsWith('scene') ||
      selectedEntityIds.length === 0
    )
      return;
    const command = `scene.transform.${sceneTool}`;
    void guarded(async () => {
      for (const objectId of selectedEntityIds) {
        const target = gizmoTarget(objectId);
        if (!target) return;
        const step = direction * (sceneTool === 'scale' ? 0.1 : 1);
        const delta = sceneTool === 'rotate' && target.space !== '3d'
          ? direction * 15
          : {
              x: axis === 'x' ? step : 0,
              y: axis === 'y' ? step : 0,
              ...(target.space === '3d' ? { z: axis === 'z' ? step : 0 } : {}),
            };
        await runAuthoring(command, {
          scene: activeTab.path,
          objectId,
          componentId: target.componentId,
          delta,
        });
      }
    });
  };

  const createPrefab = () =>
    void guarded(async () => {
      if (!selectedEntity || !activeTab?.kind.startsWith('scene')) return;
      const name = await requestText('创建 Prefab', selectedEntity.name, {
        label: 'Prefab 名称',
        confirmLabel: '下一步',
      });
      if (!name?.trim()) return;
      const normalizedName = name.trim();
      const path = await requestText(
        '创建 Prefab',
        `prefabs/${normalizedName.toLowerCase().replace(/[^a-z0-9_-]+/gu, '-')}.prefab.json`,
        { label: 'Prefab 项目相对路径', confirmLabel: '创建' },
      );
      if (!path?.trim()) return;
      await runAuthoring('prefab.create', {
        scene: activeTab.path,
        objectId: selectedEntity.id,
        objectIds: selectedEntityIds.includes(selectedEntity.id)
          ? selectedEntityIds
          : [selectedEntity.id],
        name: normalizedName,
        path: path.trim(),
      });
    });

  const instantiatePrefab = () =>
    void guarded(async () => {
      if (!activeTab?.kind.startsWith('scene')) return;
      const path = await requestText(
        '实例化 Prefab',
        'prefabs/example.prefab.json',
        { label: 'Prefab 项目相对路径', confirmLabel: '实例化' },
      );
      if (!path?.trim()) return;
      await runAuthoring('prefab.instantiate', {
        scene: activeTab.path,
        objectId: selectedEntityId ?? activeWorld?.entities[0]?.id,
        path: path.trim(),
        parentId: selectedEntityId,
      });
    });

  const renameActiveScene = () =>
    void guarded(async () => {
      if (!activeSceneDocument || !activeTab?.kind.startsWith('scene')) return;
      const name = await requestText('重命名 Scene', activeSceneDocument.name, {
        label: 'Scene 名称',
        confirmLabel: '重命名',
      });
      if (!name?.trim() || name.trim() === activeSceneDocument.name) return;
      await runAuthoring('scene.rename', {
        scene: activeTab.path,
        name: name.trim(),
      });
    });

  const duplicateActiveScene = (withRuntime = false) =>
    void guarded(async () => {
      if (!activeSceneDocument || !activeTab?.kind.startsWith('scene')) return;
      if (withRuntime && dirtyPaths.length) throw new Error('请先保存未保存的文档，再复制运行场景。');
      const defaultPath = activeTab.path.replace(/(\.[^./]+)$/u, '-copy$1');
      const path = await requestText('复制 Scene', defaultPath, {
        label: '目标项目相对路径',
        confirmLabel: '下一步',
      });
      if (!path?.trim()) return;
      const name = await requestText(
        '复制 Scene',
        `${activeSceneDocument.name} Copy`,
        { label: '新 Scene 名称', confirmLabel: withRuntime ? '下一步' : '复制' },
      );
      if (!name?.trim()) return;
      const normalizedPath = path.trim();
      let runtime: {version: 'native-scene-source/1'; sceneId: string; manifest: string} | undefined;
      if (withRuntime) {
        const sceneId = await requestText('复制运行场景', `${activeSceneDocument.id}-copy`, {label: '新场景语义 ID', confirmLabel: '下一步'});
        if (!sceneId?.trim()) return;
        const manifest = await requestText('复制运行场景', 'scripts/scene-copy.json', {label: '新运行清单路径（复制已保存配置）', confirmLabel: '复制'});
        if (!manifest?.trim()) return;
        runtime = {version: 'native-scene-source/1', sceneId: sceneId.trim(), manifest: manifest.trim()};
      }
      const result = await runAuthoring('scene.duplicate', {
        scene: activeTab.path,
        path: normalizedPath,
        name: name.trim(),
        ...(runtime ? {runtime} : {}),
      });
      const file = authoringSnapshot(result).files.find(
        (candidate) => candidate.path === normalizedPath,
      );
      if (file) await openFile(file);
    });

  const trashActiveScene = () => {
    if (!activeTab?.kind.startsWith('scene')) return;
    if (!window.confirm(`将 Scene “${activeTab.path}”移到项目回收站？`)) return;
    void guarded(async () => {
      await runAuthoring('scene.trash', { scene: activeTab.path });
      closeDocument(activeTab.path);
    });
  };

  const setStartupScene = () => {
    if (!activeTab?.kind.startsWith('scene')) return;
    void guarded(async () => {
      await runAuthoring('scene.set_startup', { scene: activeTab.path });
    });
  };

  const mutateObject = (
    objectId: string,
    command: string,
    input: Record<string, unknown> = {},
  ) => {
    if (!activeTab?.kind.startsWith('scene')) return;
    void guarded(async () => {
      await runAuthoring(command, {
        scene: activeTab.path,
        objectId,
        ...input,
      });
      if (command === 'scene.object.trash') {
        setSelectedEntityId(null);
        setSelectedEntityIds((current) =>
          current.filter((candidate) => candidate !== objectId),
        );
      }
    });
  };

  const mutateSelectedObject = (
    command: string,
    input: Record<string, unknown> = {},
  ) => {
    if (!selectedEntity) return;
    mutateObject(selectedEntity.id, command, input);
  };

  const removeComponent = (componentId: string) => {
    if (!window.confirm('移除这个 Component？该语义事务可以撤销。')) return;
    mutateSelectedObject('scene.component.remove', { componentId });
  };

  const applyPrefab = (mode: 'apply' | 'revert') => {
    mutateSelectedObject(`prefab.${mode}`);
  };

  const reimportActiveResource = () => {
    if (activeTab?.kind !== 'resource') return;
    void guarded(async () => {
      await execute('resource.reimport', { path: activeTab.path });
      const preview = unwrap(
        await window.aiGameStudio.workspace.assetPreview(activeTab.path),
      );
      setAssetPreviews((current) => ({
        ...current,
        [activeTab.path]: preview.dataUrl,
      }));
    });
  };

  const configureActiveResource = () =>
    void guarded(async () => {
      if (activeTab?.kind !== 'resource') return;
      const asset = workspace.assets.find(
        (candidate) => candidate.path === activeTab.path,
      );
      const source = await requestText(
        '资源导入设置',
        JSON.stringify(
          asset?.importSettings ?? { colorSpace: 'srgb' },
          null,
          2,
        ),
        {
          label: 'JSON 对象',
          multiline: true,
          confirmLabel: '应用',
        },
      );
      if (!source?.trim()) return;
      await runAuthoring('resource.set_import_settings', {
        path: activeTab.path,
        settings: JSON.parse(source) as Record<string, unknown>,
      });
    });

  const scanMissingResources = () =>
    void guarded(async () => {
      const result = await execute('resource.missing');
      setMissingResources(
        (result.data ?? []) as Array<{
          path: string;
          referencedBy: string[];
        }>,
      );
    });

  const repairMissingResource = (missingPath: string) =>
    void guarded(async () => {
      const replacementPath = await requestText(
        '修复缺失资源',
        '',
        { label: `替换 ${missingPath} 的现有文件（项目相对路径）`, confirmLabel: '替换' },
      );
      if (!replacementPath?.trim()) return;
      await runAuthoring('resource.repair_reference', {
        missingPath,
        replacementPath: replacementPath.trim(),
      });
      scanMissingResources();
    });

  const refreshCredentialModels = async (
    providerId: string,
    credentialId: string,
    refresh = false,
  ): Promise<ProviderModelCatalog | undefined> => {
    if (!providerId || !credentialId) return undefined;
    const catalog = await settingsSession.discoverModels(
      providerId,
      credentialId,
      refresh,
    );
    if (!catalog) return undefined;
    setAssetJobDraft((current) => {
      if (
        current.providerId !== providerId ||
        current.credentialRef !== credentialId ||
        current.modelId ||
        assetJobsSession.getSnapshot().assetJobManualModel
      )
        return current;
      const capability = current.kind;
      const first = providerCatalogModels(
        catalog,
        providerId,
        credentialId,
        capability,
      )[0];
      return first ? { ...current, modelId: first.id } : current;
    });
    return catalog;
  };

  const submitAssetJob = () =>
    void guarded(async () => {
      const credentialRef = credentials.some(
        (credential) =>
          credential.id === assetJobDraft.credentialRef &&
          credential.provider === assetJobDraft.providerId,
      )
        ? assetJobDraft.credentialRef
        : credentials.find(
            (credential) => credential.provider === assetJobDraft.providerId,
          )?.id;
      await assetJobsSession.actionsForCurrentLifetime().submit(credentialRef);
    });

  const runAssetJob = (job: StudioAssetJob, retry = false) =>
    void guarded(async () => {
      await assetJobsSession.actionsForCurrentLifetime().run(job.id, retry);
    });

  const onAssetImported = async () => {
    const actions = assetJobsSession.actionsForCurrentLifetime();
    const [changes, snapshot] = await Promise.all([
      window.aiGameStudio.workspace.changeSets.list(),
      window.aiGameStudio.workspace.snapshot(),
    ]);
    if (!actions.current()) return;
    setChangeSets(unwrap(changes));
    setWorkspace(unwrap(snapshot));
    await refreshAssetJobs();
  };

  const rejectAssetCandidate = (jobId: string, candidateId: string) =>
    void guarded(async () => {
      const actions = assetJobsSession.actionsForCurrentLifetime();
      const reason = await requestText('拒绝候选', '', {
        label: '拒绝原因',
        confirmLabel: '拒绝',
      });
      if (!reason?.trim()) return;
      await actions.reject(jobId, candidateId, reason.trim());
    });

  const regenerateAssetCandidate = (jobId: string, candidateId: string) =>
    void guarded(async () => {
      const actions = assetJobsSession.actionsForCurrentLifetime();
      const instruction = await requestText('重新生成候选', '', {
        label: '修改要求',
        confirmLabel: '创建新任务',
      });
      if (!instruction?.trim()) return;
      await actions.regenerate(jobId, candidateId, instruction.trim());
    });

  const runProjectSearch = () =>
    void guarded(async () => {
      const result = await execute('project.search', { query: searchText });
      setSearchResults((result.data ?? []) as ProjectSearchMatch[]);
    });

  const runTest = async (path: string) => {
    const previous = workspace.testRuns?.[path];
    const baseResult = previous
      ? `${previous.testRunId}:${previous.completedAt}`
      : undefined;
    setTestRuns((current) => ({
      ...current,
      [path]: { status: 'running', baseResult },
    }));
    try {
      const result = await execute('test.run', { test: path });
      const runtime = result.data as {
        status?: string;
        tick?: number;
        durationMs?: number;
      };
      if (runtime.status === 'failed') throw new Error(result.message);
      setTestRuns((current) => ({
        ...current,
        [path]: {
          status: 'passed',
          baseResult,
          durationMs: runtime.durationMs ?? 0,
          tick: runtime.tick,
        },
      }));
    } catch (reason) {
      setTestRuns((current) => ({
        ...current,
        [path]: {
          status: 'failed',
          baseResult,
          durationMs: 0,
          error: String(reason),
        },
      }));
      throw reason;
    }
  };

  const runAllTests = () =>
    void guarded(async () => {
      const discovery = await execute('test.discover');
      const tests = (discovery.data ?? []) as Array<{ path: string }>;
      if (tests.length === 0)
        throw new Error('TEST_SUITE_EMPTY: 项目中没有测试。');
      setBottomPanel('tests');
      for (const test of tests) await runTest(test.path);
    });

  const refreshGitWorkspace = () =>
    void guarded(async () => {
      const [status, history, branches, remotes, stashes] = await Promise.all([
        execute('source-control.status'),
        execute('source-control.history'),
        execute('source-control.branch.list'),
        execute('source-control.remote.list'),
        execute('source-control.stash.list'),
      ]);
      const statusData = status.data as { branch?: string };
      const branchData = branches.data as { branches?: string[] };
      setGitWorkspace({
        branch: statusData.branch ?? '',
        history: (history.data ?? []) as typeof gitWorkspace.history,
        branches: branchData.branches ?? [],
        remotes: (remotes.data ?? []) as typeof gitWorkspace.remotes,
        stashes: (stashes.data ?? []) as typeof gitWorkspace.stashes,
      });
    });

  const replaceProjectSearch = () => {
    if (
      !window.confirm(
        `替换项目中全部 ${searchResults.length} 处“${searchText}”？该事务可以撤销。`,
      )
    )
      return;
    void guarded(async () => {
      await documentSession.replaceText(searchText, replaceText, async () => {
        const result = await execute('project.replace', {
          query: searchText,
          replacement: replaceText,
        });
        const { files } = result.data as { files: string[] };
        setSearchResults([]);
        return files;
      }, async path => unwrap(await window.aiGameStudio.workspace.readText(path, workspace.root)));
    });
  };

  const openSearchResult = async (match: ProjectSearchMatch) => {
    const file = workspace.files.find(
      (candidate) => candidate.path === match.path,
    );
    if (!file) return;
    await openFile(file);
    setEditorNavigation({
      path: match.path,
      line: match.line,
      column: match.column,
      nonce: (editorNavigation?.nonce ?? 0) + 1,
    });
  };

  const openDiff = (path: string) =>
    void guarded(async () => {
      const result = await execute('source-control.diff', { path });
      const diff = result.data as {
        path: string;
        before: string;
        after: string;
        gitStatus: WorkspaceFile['gitStatus'];
        tracked: boolean;
        staged: boolean;
        unstaged: boolean;
      };
      const documentPath = `studio://diff/${path}`;
      setDiffs((current) => ({
        ...current,
        [documentPath]: {
          ...diff,
          source: 'git',
          originalLabel: 'HEAD',
          modifiedLabel: '工作区',
        },
      }));
      documentSession.updateDocuments((current) =>
        current.some((item) => item.path === documentPath)
          ? current
          : [
              ...current,
              {
                path: documentPath,
                title: `${path.split('/').at(-1) ?? path} (Diff)`,
                kind: 'diff',
                pinned: false,
              },
            ],
      );
      documentSession.activateDocument(documentPath);
    });

  const openChangeSetDiff = (change: StudioChangeSet, path: string) => {
    const file = change.files.find((candidate) => candidate.path === path);
    if (!file) return;
    const documentPath = `studio://changeset/${change.id}/${path}`;
    setResourceDiffs({});
    setDiffs((current) => {
      if (!current[documentPath]) return current;
      const next = { ...current }; delete next[documentPath]; return next;
    });
    setDiffReadAttempt(value => value + 1);
    documentSession.updateDocuments((current) =>
      current.some((item) => item.path === documentPath)
        ? current
        : [
            ...current,
            {
              path: documentPath,
              title: `${path.split('/').at(-1) ?? path} (AI Diff)`,
              kind: 'diff',
              pinned: false,
            },
          ],
    );
    documentSession.activateDocument(documentPath);
  };

  // Closed tabs must not keep large review strings alive in Workbench state.
  useEffect(() => {
    const paths = new Set(documents.filter(document => document.kind === 'diff').map(document => document.path));
    const prune = <T,>(current: Record<string, T>): Record<string, T> => {
      if (Object.keys(current).every(path => paths.has(path))) return current;
      return Object.fromEntries(Object.entries(current).filter(([path]) => paths.has(path)));
    };
    setDiffs(prune);
    setDiffRestoreErrors(prune);
  }, [documents]);

  // Resource bytes and media URLs are retained only by the active review.
  useEffect(()=>{
    setResourceDiffs(current=>{
      const active=activeTab?.kind==='diff'?current[activeTab.path]:undefined;
      if(active && Object.keys(current).length===1)return current;
      return active?{[activeTab!.path]:active}:Object.keys(current).length?{}:current;
    });
  },[activeTab?.path,activeTab?.kind]);

  const activeDiff = activeTab?.kind === 'diff' ? diffs[activeTab.path] ?? resourceDiffs[activeTab.path] : undefined;
  useEffect(() => {
    if (activeTab?.kind !== 'diff' || activeDiff) return;
    const documentPath = activeTab.path;
    const controller = new AbortController();
    const requestId = crypto.randomUUID();
    let cancelled = false;
    let fileReadStarted = false;
    setDiffRestoreErrors(current => {
      if (!current[documentPath]) return current;
      const next = { ...current }; delete next[documentPath]; return next;
    });

    const restoreDiff = async () => {
      try {
        if (documentPath.startsWith('studio://diff/')) {
          const path = documentPath.slice('studio://diff/'.length);
          const result = unwrap(
            await window.aiGameStudio.workspace.execute('source-control.diff', {
              path,
            }),
          );
          if (cancelled) return;
          const diff = result.data as {
            path: string;
            before: string;
            after: string;
            gitStatus: WorkspaceFile['gitStatus'];
            tracked: boolean;
            staged: boolean;
            unstaged: boolean;
          };
          setDiffs((current) => ({
            ...current,
            [documentPath]: {
              ...diff,
              source: 'git',
              originalLabel: 'HEAD',
              modifiedLabel: '工作区',
            },
          }));
        } else if (documentPath.startsWith('studio://changeset/')) {
          const remainder = documentPath.slice('studio://changeset/'.length);
          const separator = remainder.indexOf('/');
          if (separator < 1) throw new Error('ChangeSet Diff 地址无效。');
          const changeSetId = remainder.slice(0, separator);
          const path = remainder.slice(separator + 1);
          const changes = unwrap(
            await window.aiGameStudio.workspace.changeSets.list(),
          );
          if (cancelled) return;
          setChangeSets(changes);
          const change = changes.find(
            (candidate) => candidate.id === changeSetId,
          );
          const file = change?.files.find(
            (candidate) => candidate.path === path,
          );
          if (!change || !file)
            throw new Error('原 ChangeSet 已不存在，无法恢复此 Diff。');
          fileReadStarted = true;
          if(changeSetResourceMime(path)) {
            const response=await window.aiGameStudio.workspace.changeSets.readResourceReview({id:change.id,proposalHash:change.proposalHash,path},requestId);
            if(cancelled)return;
            const resource=await validateChangeSetResourceReview(change,path,unwrap(response),controller.signal);
            if(cancelled)return;
            setResourceDiffs({[documentPath]:resource});
            return;
          }
          const response = await window.aiGameStudio.workspace.changeSets.readFileReview(
            { id: change.id, proposalHash: change.proposalHash, path }, requestId,
          );
          if (cancelled) return;
          if (!response.ok && response.error.code === 'CHANGESET_REVIEW_BINARY')
            throw new Error('此文件是二进制资源，无法显示为文本差异；尚未完成资源内容审阅。');
          const content = await validateChangeSetFileReview(change, path, unwrap(response), controller.signal);
          if (cancelled) return;
          setDiffs((current) => ({
            ...current,
            [documentPath]: {
              path,
              before: content.before,
              after: content.after,
              source: 'changeset',
              changeSetId,
              context: change.summary,
              originalLabel: '变更前',
              modifiedLabel: '变更后',
            },
          }));
        } else {
          throw new Error('无法识别此 Diff 文档。');
        }
        setDiffRestoreErrors((current) => {
          if (!current[documentPath]) return current;
          const next = { ...current };
          delete next[documentPath];
          return next;
        });
      } catch (reason) {
        if (!cancelled)
          setDiffRestoreErrors((current) => ({
            ...current,
            [documentPath]: String(reason),
          }));
      }
    };

    void restoreDiff();
    return () => {
      cancelled = true;
      controller.abort();
      if (fileReadStarted)
        void window.aiGameStudio.workspace.cancelModelImportPreview(requestId);
    };
  }, [activeTab?.path, activeTab?.kind, activeDiff, diffReadAttempt, project.root]);

  const runChangeSetAction = (
    change: StudioChangeSet,
    action: 'test' | 'rollback',
  ) =>
    void guarded(async () => {
      if (action === 'test')
        unwrap(await window.aiGameStudio.workspace.changeSets.test(change.id));
      else
        unwrap(
          await window.aiGameStudio.workspace.changeSets.rollback(change.id),
        );
      const [changes, snapshot] = await Promise.all([
        window.aiGameStudio.workspace.changeSets.list(),
        window.aiGameStudio.workspace.snapshot(),
      ]);
      setChangeSets(unwrap(changes));
      setWorkspace(unwrap(snapshot));
      appendConsole(`[changeset] ${action} ${change.id}`);
    });

  const runGitReviewAction = (
    documentPath: string,
    path: string,
    action: 'stage' | 'unstage' | 'restore',
  ) => {
    if (
      action === 'restore' &&
      !window.confirm(
        `还原 ${path} 的未暂存修改？\n\n该操作会用 Git 索引版本覆盖当前工作区内容。`,
      )
    )
      return;
    void guarded(async () => {
      await execute(`source-control.${action}`, { path });
      const refreshed = await execute('source-control.diff', { path });
      const diff = refreshed.data as {
        path: string;
        before: string;
        after: string;
        gitStatus: WorkspaceFile['gitStatus'];
        tracked: boolean;
        staged: boolean;
        unstaged: boolean;
      };
      if (diff.before === diff.after) {
        closeDocument(documentPath);
      } else {
        setDiffs((current) => ({
          ...current,
          [documentPath]: {
            ...diff,
            source: 'git',
            originalLabel: 'HEAD',
            modifiedLabel: '工作区',
          },
        }));
      }
      appendConsole(`[git] ${action} ${path}`);
    });
  };

  const diffReviewActions = (
    documentPath: string,
    diff: (typeof diffs)[string],
  ): DiffReviewAction[] => {
    if (diff.source === 'git') {
      const actions: DiffReviewAction[] = [];
      if (diff.staged)
        actions.push({
          id: 'unstage',
          label: '取消暂存',
          title: '将此文件从 Git 暂存区移回工作区',
          onInvoke: () =>
            runGitReviewAction(documentPath, diff.path, 'unstage'),
        });
      else if (diff.gitStatus !== 'clean')
        actions.push({
          id: 'stage',
          label: '暂存',
          title: '暂存此文件的全部工作区变更',
          tone: 'positive',
          onInvoke: () => runGitReviewAction(documentPath, diff.path, 'stage'),
        });
      if (diff.tracked && diff.unstaged)
        actions.push({
          id: 'restore',
          label: '还原',
          title: '丢弃此文件尚未暂存的工作区变更',
          tone: 'danger',
          onInvoke: () =>
            runGitReviewAction(documentPath, diff.path, 'restore'),
        });
      return actions;
    }

    const change = changeSets.find(
      (candidate) => candidate.id === diff.changeSetId,
    );
    if (!change) return [];
    if (['applied', 'failed'].includes(change.status))
      return [
        {
          id: 'test',
          label: '测试',
          title: '运行项目验证与回放测试',
          onInvoke: () => runChangeSetAction(change, 'test'),
        },
        {
          id: 'rollback',
          label: '回滚',
          title: '回滚整个 ChangeSet',
          tone: 'danger',
          onInvoke: () => {
            if (window.confirm(`回滚整个 ChangeSet？\n\n${change.summary}`))
              runChangeSetAction(change, 'rollback');
          },
        },
      ];
    if (change.status === 'tested')
      return [
        {
          id: 'rollback',
          label: '回滚',
          title: '回滚整个 ChangeSet',
          tone: 'danger',
          onInvoke: () => {
            if (window.confirm(`回滚整个 ChangeSet？\n\n${change.summary}`))
              runChangeSetAction(change, 'rollback');
          },
        },
      ];
    return [];
  };

  const openBuildReport = (
    profile: 'development' | 'release' | 'Android',
    report: Record<string, unknown>,
  ) => {
    const path = `studio://build-report/${profile}`;
    setBuildReports((current) => ({ ...current, [path]: report }));
    documentSession.updateDocuments((current) =>
      current.some((item) => item.path === path)
        ? current
        : [
            ...current,
            {
              path,
              title: `${profile} Build Report`,
              kind: 'build-report',
              pinned: false,
            },
          ],
    );
    documentSession.activateDocument(path);
  };

  const [uploadNavigation, setUploadNavigation] = useState<UploadSourceTarget | MeshUploadComponentTarget | null>(null);
  useEffect(() => {
    if (!uploadNavigation || activeTab?.path !== uploadNavigation.source.path || selectedEntityId !== uploadNavigation.objectId) return;
    const component = document.querySelector<HTMLElement>(`[data-inspector-component="${CSS.escape(uploadNavigation.componentId)}"]`);
    const fieldName = 'field' in uploadNavigation ? uploadNavigation.field : null;
    const field = fieldName === null ? component : component?.querySelector<HTMLElement>(`[data-component-field="${CSS.escape(fieldName)}"]`);
    if (field) { field.scrollIntoView({ block: 'center' }); field.querySelector<HTMLElement>('input:not([type="color"]):not(:disabled),select:not(:disabled),textarea:not(:disabled)')?.focus({ preventScroll: true }); }
  }, [uploadNavigation, activeTab?.path, selectedEntityId]);

  const openStaticUploadResource = async (target: StaticUploadSourceTarget | MeshUploadResourceTarget, ownerCurrent: () => boolean) => {
    const path = target.resource.path, root = workspace.root;
    const generation = documentSession.generation(path);
    const current = () => ownerCurrent() && staticResourceLife.current.alive && staticResourceLife.current.root === root && documentSession.isCurrent(path, generation);
    const assertClean = () => {
      const buffer = documentSession.getSnapshot().buffers[path];
      if (buffer && buffer.source !== buffer.savedSource) throw Error('STATIC_UPLOAD_RESOURCE_DIRTY: 请先保存或取消此文件的草稿。');
    };
    if (!current()) return;
    assertClean();
    const prepared = 'category' in target
      ? await prepareStaticResourceDocument(unwrap(await window.aiGameStudio.workspace.staticUploadResource(target, root)), target, current)
      : await prepareMeshResourceDocument(unwrap(await window.aiGameStudio.workspace.meshUploadResource(target, root)), target, current);
    if (!prepared) return;
    let installed = false;
    try {
      if (!current()) return;
      assertClean();
      const previous = staticResourceRef.current;
      const document = { ...prepared, projectRoot: root };
      staticResourceRef.current = document;
      setStaticResourceDocument(document);
      setStaticResourcePaths(paths => new Set([...paths, path]));
      documentSession.updateDocuments(documents => documents.some(d => d.path === path)
        ? documents.map(d => d.path === path ? { ...d, kind: 'resource' as const } : d)
        : [...documents, { path, title: path.split('/').at(-1) ?? path, kind: 'resource', pinned: false }]);
      documentSession.activateDocument(path);
      installed = true;
      disposeStaticResourceDocument(previous);
    } finally { if (!installed) disposeStaticResourceDocument(prepared); }
  };
  const openFrameImageResource = async (target: FrameImageSourceTarget, receipt: FrameImageSourceVerification, ownerCurrent: () => boolean) => {
    const path = receipt.resolved.path, root = workspace.root;
    const generation = documentSession.generation(path);
    const current = () => ownerCurrent() && staticResourceLife.current.alive && staticResourceLife.current.root === root && documentSession.isCurrent(path, generation);
    const assertClean = () => {
      const buffer = documentSession.getSnapshot().buffers[path];
      if (buffer && buffer.source !== buffer.savedSource) throw Error('STATIC_UPLOAD_RESOURCE_DIRTY: 请先保存或取消此文件的草稿。');
    };
    if (!current()) return;
    assertClean();
    const prepared=await prepareFrameImageResourceDocument(unwrap(await window.aiGameStudio.workspace.frameImageUploadResource(target,root)),target,receipt,current);
    if (!prepared) return;
    let installed = false;
    try {
      if (!current()) return;
      assertClean();
      const previous = staticResourceRef.current;
      const document = { ...prepared, projectRoot: root };
      staticResourceRef.current = document;
      setStaticResourceDocument(document);
      setStaticResourcePaths(paths => new Set([...paths, path]));
      documentSession.updateDocuments(documents => documents.some(d => d.path === path)
        ? documents.map(d => d.path === path ? { ...d, kind: 'resource' as const } : d)
        : [...documents, { path, title: path.split('/').at(-1) ?? path, kind: 'resource', pinned: false }]);
      documentSession.activateDocument(path);
      installed = true;
      disposeStaticResourceDocument(previous);
    } finally { if (!installed) disposeStaticResourceDocument(prepared); }
  };
  const openAnimationUploadResource = async (target: AnimationUploadSourceTarget, receipt: AnimationUploadSourceVerification, ownerCurrent: () => boolean) => {
    const path = receipt.resolved.path, root = workspace.root;
    const generation = documentSession.generation(path);
    const current = () => ownerCurrent() && staticResourceLife.current.alive && staticResourceLife.current.root === root && documentSession.isCurrent(path, generation);
    const assertClean = () => {
      const buffer = documentSession.getSnapshot().buffers[path];
      if (buffer && buffer.source !== buffer.savedSource) throw Error('STATIC_UPLOAD_RESOURCE_DIRTY: 请先保存或取消此文件的草稿。');
    };
    if (!current()) return;
    assertClean();
    const prepared=await prepareAnimationResourceDocument(unwrap(await window.aiGameStudio.workspace.animationUploadResource(target,root,receipt.sessionId)),target,receipt,current);
    if (!prepared) return;
    let installed = false;
    try {
      if (!current()) return;
      assertClean();
      const previous = staticResourceRef.current;
      const document = { ...prepared, projectRoot: root };
      staticResourceRef.current = document;
      setStaticResourceDocument(document);
      setStaticResourcePaths(paths => new Set([...paths, path]));
      documentSession.updateDocuments(documents => documents.some(d => d.path === path)
        ? documents.map(d => d.path === path ? { ...d, kind: 'resource' as const } : d)
        : [...documents, { path, title: path.split('/').at(-1) ?? path, kind: 'resource', pinned: false }]);
      documentSession.activateDocument(path);
      installed = true;
      disposeStaticResourceDocument(previous);
    } finally { if (!installed) disposeStaticResourceDocument(prepared); }
  };
  const openControllerUploadResource = async (target: ControllerUploadSourceTarget, receipt: ControllerUploadSourceVerification, ownerCurrent: () => boolean) => {
    const path = receipt.resolved.path, root = workspace.root;
    const generation = documentSession.generation(path);
    const current = () => ownerCurrent() && staticResourceLife.current.alive && staticResourceLife.current.root === root && documentSession.isCurrent(path, generation);
    const assertClean = () => {
      const buffer = documentSession.getSnapshot().buffers[path];
      if (buffer && buffer.source !== buffer.savedSource) throw Error('STATIC_UPLOAD_RESOURCE_DIRTY: 请先保存或取消此文件的草稿。');
    };
    if (!current()) return;
    assertClean();
    const prepared=await prepareControllerResourceDocument(unwrap(await window.aiGameStudio.workspace.controllerUploadResource(target,root)),target,receipt,current);
    if (!prepared) return;
    let installed = false;
    try {
      if (!current()) return;
      assertClean();
      const previous = staticResourceRef.current;
      const document = { ...prepared, projectRoot: root };
      staticResourceRef.current = document;
      setStaticResourceDocument(document);
      setStaticResourcePaths(paths => new Set([...paths, path]));
      documentSession.updateDocuments(documents => documents.some(d => d.path === path)
        ? documents.map(d => d.path === path ? { ...d, kind: 'resource' as const } : d)
        : [...documents, { path, title: path.split('/').at(-1) ?? path, kind: 'resource', pinned: false }]);
      documentSession.activateDocument(path);
      installed = true;
      disposeStaticResourceDocument(previous);
    } finally { if (!installed) disposeStaticResourceDocument(prepared); }
  };
  const openFile = (file: WorkspaceFile, requestedUpload?: { target: UploadSourceTarget | MeshUploadComponentTarget; isCurrent: () => boolean }) => documentSession.openFile(file.path, async generation => {
    const uploadTarget = requestedUpload && { target: structuredClone(requestedUpload.target), isCurrent: requestedUpload.isCurrent };
    let kind = documentKind(file);
    let textValue: { path: string; source: string; hash: string } | null = null;
    if (
      uploadTarget ||
      file.kind === 'scene' ||
      file.kind === 'prefab' ||
      kind === 'code' ||
      kind === 'model' ||
      kind === 'material' ||
      kind === 'animation'
    ) {
      textValue = unwrap(
        await window.aiGameStudio.workspace.readText(file.path),
      );
    }
    if (!documentSession.isCurrent(file.path, generation)) return;
    if (uploadTarget) {
      if (!uploadTarget.isCurrent()) return;
      const buffer = documentSession.getSnapshot().buffers[file.path];
      if (buffer && buffer.source !== buffer.savedSource) throw Error('PLAYER_UPLOAD_SOURCE_DIRTY: 请先保存或取消此文件的草稿。');
      if (!textValue || textValue.hash !== uploadTarget.target.source.sourceSha256) throw Error('PLAYER_UPLOAD_SOURCE_STALE: 来源文件已改变，未打开其他修订。');
      if(uploadTarget.target.format === 'native-player-mesh-upload-source-target/1') {
        if(!await verifyMeshSourceDocument(textValue,uploadTarget.target,()=>uploadTarget.isCurrent()&&documentSession.isCurrent(file.path,generation)))return;
        if(!uploadTarget.isCurrent()||!documentSession.isCurrent(file.path,generation))return;
        const latest=documentSession.getSnapshot().buffers[file.path];
        if(latest&&latest.source!==latest.savedSource)throw Error('PLAYER_MESH_UPLOAD_SOURCE_DIRTY: 请先保存或取消此文件的草稿。');
      }

    }
    if ((file.kind === 'scene' || uploadTarget) && textValue) {
      const scene = JSON.parse(textValue.source) as SceneDocument;
      if (scene.schemaVersion === '2.0.0-alpha.1') {
        setSceneDocuments((current) => ({ ...current, [file.path]: scene }));
        kind =
          scene.space === '3d'
            ? 'scene-3d'
            : scene.space === 'ui'
              ? 'ui'
              : 'scene-2d';
      }
    }
    const tab: DocumentTab = {
      path: file.path,
      title: file.path.split('/').at(-1) ?? file.path,
      kind,
      pinned: false,
    };
    documentSession.updateDocuments((current) =>
      current.some((document) => document.path === file.path)
        ? uploadTarget ? current.map(document => document.path === file.path ? { ...document, kind } : document) : current
        : [...current, tab],
    );
    documentSession.activateDocument(file.path);
    if (uploadTarget) {
      selectEntity(uploadTarget.target.objectId);
      setUploadNavigation(uploadTarget.target);
    }
    if (kind === 'resource') {
      await guarded(async () => {
        const path = file.path;
        const currentRead = () => documentSession.isCurrent(path, generation);
        setResourceDependencies(current => ({ ...current, [path]: undefined }));
        const [preview, relations] = await Promise.allSettled([
          window.aiGameStudio.workspace.assetPreview(path).then(result => {
            const { dataUrl } = unwrap(result);
            if (currentRead()) setAssetPreviews(current => ({ ...current, [path]: dataUrl }));
          }),
          execute('resource.dependencies', { path }).then(result => {
            if (currentRead()) setResourceDependencies(current => ({
              ...current, [path]: result.data as ResourceDependencies,
            }));
          }),
        ]);
        if (!currentRead()) return;
        if (relations.status === 'rejected') {
          setResourceDependencies(current => ({ ...current, [path]: null }));
          throw relations.reason;
        }
        if (preview.status === 'rejected') throw preview.reason;
      });
    } else if (
      kind === 'code' ||
      kind === 'model' ||
      kind === 'material' ||
      kind === 'animation' ||
      kind === 'prefab'
    ) {
      await guarded(async () => {
        const value =
          textValue ??
          unwrap(await window.aiGameStudio.workspace.readText(file.path));
        documentSession.installRead(file.path, generation, value);
      });
    }
  });

  const persistBuffer = async (path: string, buffer: EditorBuffer) => {
      const material =
        path.startsWith('assets/materials/') && path.endsWith('.material.json');
      if (material) {
        const current = (await execute('material.query', { path })).data as {
          manifestHash: string;
        };
        await execute('material.edit', {
          path,
          material: parseMaterialSource(buffer.source),
          expectedSourceHash: buffer.baseHash,
          expectedManifestHash: current.manifestHash,
        });
      } else {
        await execute('project.file.write', {
          path,
          content: buffer.source,
          baseHash: buffer.baseHash,
        });
      }
      const saved = unwrap(await window.aiGameStudio.workspace.readText(path, workspace.root));
      return {
        ...saved,
        ...(material
          ? {
              normalizedSource:
                JSON.stringify(parseMaterialSource(buffer.source), null, 2) +
                '\n',
            }
          : {}),
      };
    };
  const saveBuffer = (path: string, buffer: EditorBuffer) =>
    documentSession.save(path, buffer, () => persistBuffer(path, buffer));
  const sourceHandoff = useSourceHandoff(documentSession, workspace.root, async (path, buffer) => {
    let receipt: { source: string } | undefined;
    const accepted = await documentSession.save(path, buffer, async () => {
      const saved = await persistBuffer(path, buffer);
      receipt = saved;
      return saved;
    });
    return accepted && receipt ? { source: receipt.source } : false;
  });
  const runPreview = async (action: 'start' | 'pause' | 'resume' | 'step' | 'restart' | 'stop') => {
    if (action === 'start' || action === 'restart') {
      return sourceHandoff.run(action === 'start' ? '运行' : '重启', async source => {
        await nativePreview.run(action, undefined, source);
        appendConsole(`[source] 已确认 ${source.files.length} 个文档的保存版本。`);
        return true;
      });
    }
    if (action === 'stop') sourceHandoff.cancel();
    await nativePreview.run(action);
    return true;
  };
  const runBuild = (profile: 'development' | 'release') => sourceHandoff.run(
    profile === 'release' ? 'Release 构建' : 'Development 构建',
    async source => unwrap(await window.aiGameStudio.workspace.builds.run(profile, source)),
  );

  const openDiagnostic = (path:string,line?:number,column?:number) => {
    const file=workspace.files.find(f=>f.path===path);if(!file)return;
    void openFile(file);
    if(line&&column)setEditorNavigation({path,line,column,nonce:(editorNavigation?.nonce??0)+1});
  };
  const startDebug = (restart:boolean) => sourceHandoff.run('调试',async source=>{
    await execute(restart?'runtime.restart':'runtime.start',{ticks:1,continuous:false,recordInputs:true,source});
    return true;
  });
  const startSourceDebug=(world=false)=>sourceHandoff.run('源码调试',async source=>{
    await execute('runtime.script_debug.start',{source,saveEvolution:SAVE_EVOLUTION_SOURCE_DEBUG,...(world?{worldDebug:SCRIPT_DEBUG_WORLD}:{})});return true;
  });

  const saveActive = async () => {
    const queued =
      activeTab?.kind === 'model' &&
      documentSession.requestValidatedSave(activeTab.path);
    if (queued) {
      if (queued === 'new')
        appendConsole('[model] 已排队保存，等待当前模型校验完成。');
      return;
    }
    if (activeTab?.kind.startsWith('scene') && !await documentSession.saveInspectorDrafts(activeTab.path)) return;
    if (documentSession.saving) return;
    if (
      !activeTab ||
      !activeBuffer ||
      activeBuffer.source === activeBuffer.savedSource
    )
      return;
    await guarded(async () => {
      await saveBuffer(activeTab.path, activeBuffer);
    });
  };

  const replayActiveMaterial = (direction: 'undo' | 'redo') => {
    if (!activeTab || busy) return;
    const path = activeTab.path;
    documentSession.updateBuffers((current) => {
      const buffer = current[path];
      if (!buffer) return current;
      const next = replayMaterialDraft(buffer, direction);
      return next === buffer ? current : { ...current, [path]: next };
    });
  };

  const saveAll = async (includeInspector = true) => {
    const queued = documentSession.requestValidatedSave();
    if (queued === 'new')
      appendConsole('[model] 已排队保存，等待当前模型校验完成。');
    const operation = documentSession.pendingValidation;
    if (includeInspector && !await documentSession.saveInspectorDrafts()) return;
    if (documentSession.saving) return;
    const dirty = Object.entries(buffers).filter(
      ([path, buffer]) =>
        buffer.source !== buffer.savedSource &&
        !(operation && !operation.settled && operation.path === path),
    );
    if (dirty.length === 0) return;
    await guarded(async () => {
      let savedCount = 0;
      for (const [path, buffer] of dirty) {
        if (await saveBuffer(path, buffer)) savedCount++;
      }
      appendConsole(
        `[files] 已保存 ${savedCount} 个文档；期间发生新修改的文档保持未保存状态。`,
      );
    });
  };

  // Consume only after React has committed the validated result into buffers.
  // A queued save is tied to the original document generation, not the active tab.
  // oxlint-disable react-hooks/exhaustive-deps
  useEffect(() => {
    if (modelBusy) return;
    const operation = documentSession.consumeValidatedSave();
    if (!operation) return;
    const latest = documentSession.getSnapshot().buffers[operation.path];
    if (
      !operation.resultSource ||
      !latest ||
      latest.source !== operation.resultSource ||
      latest.baseHash !== operation.baseHash ||
      documentSession.generation(operation.path) !== operation.generation
    ) {
      appendConsole(
        '[model] 已取消排队保存：校验失败或文档已改变；未写入旧草稿。',
      );
      return;
    }
    if (latest.source === latest.savedSource) return;
    void guarded(async () => {
      if (!(await saveBuffer(operation.path, latest)))
        appendConsole(
          '[model] 排队保存未执行：文档已改变或另一次保存正在进行。',
        );
    });
  }, [modelBusy, buffers]);
  // oxlint-enable react-hooks/exhaustive-deps

  useDocumentSynchronization(documentSession, studioPreferences.autosave, {
    snapshot: async () => {
      const result = await window.aiGameStudio.workspace.metadata();
      return result.ok ? result.value : null;
    },
    publishSnapshot: (metadata) => setWorkspace(current =>
      current.root === metadata.root ? { ...metadata, runtime: current.runtime } : current),
    readText: async (path) => {
      const result = await window.aiGameStudio.workspace.readText(path);
      return result.ok ? result.value : null;
    },
    saveAll: () => saveAll(false),
    onError: (error) =>
      onError(error instanceof Error ? error.message : String(error)),
    onExternalChange: (listener) =>
      window.aiGameStudio.workspace.onExternalChange(listener),
  });

  const retireDocumentViews = (paths: string[]) => {
    const closeSet = new Set(paths);
    if (staticResourceRef.current && closeSet.has('resolved' in staticResourceRef.current ? staticResourceRef.current.resolved.path : staticResourceRef.current.target.resource.path)) {
      disposeStaticResourceDocument(staticResourceRef.current);
      staticResourceRef.current = null;
      setStaticResourceDocument(null);
    }
    setStaticResourcePaths(current => new Set([...current].filter(path => !closeSet.has(path))));
    for (const path of closeSet) modelClient.current?.close(path);
    setModelHistory((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([path]) => !closeSet.has(path)),
      ),
    );
  };
  const closeDocuments = (paths: string[], preferredPath?: string) => {
    const close = () => {
      const closed = documentSession.close(
        paths,
        (dirty) =>
          window.confirm(
            dirty.length === 1
              ? `“${dirty[0]!.path}”尚未保存，仍要关闭吗？`
              : `${dirty.length} 个文档尚未保存，仍要关闭吗？`,
          ),
        preferredPath,
      );
      if (closed) retireDocumentViews(paths);
      setDocumentTabMenu(null);
    };
    const pending = documentSession.pendingInspectorWrites(paths);
    if (!pending.length) { close(); return; }
    const generations = paths.map(path => documentSession.generation(path));
    void Promise.all(pending).then(results => {
      if (results.every(Boolean) && paths.every((path,i) => documentSession.isCurrent(path,generations[i]!))) close();
    }).catch(error => onError(String(error)));
  };

  const closeDocument = (path: string) => closeDocuments([path]);

  const createFile = async () => {
    const path = await requestText('新建文件', 'scripts/behaviors/player.ts', {
      label: '项目内相对路径',
      confirmLabel: '创建',
    });
    if (!path?.trim()) return;
    const normalizedPath = path.trim();
    await guarded(async () => {
      const result = await execute('project.file.create', {
        path: normalizedPath,
        content: normalizedPath.toLowerCase().endsWith('.json') ? '{}\n' : '',
      });
      const file = authoringSnapshot(result).files.find(
        (candidate) => candidate.path === normalizedPath,
      );
      if (file) await openFile(file);
    });
  };

  const createModel = async () => {
    const path = await requestText('新建模型', 'models/new-model.model.json', {
      label: '模型源文件路径',
      confirmLabel: '创建模型',
    });
    if (!path?.trim()) return;
    await guarded(async () => {
      const result = await execute('model.create', {
        path: path.trim(),
        expectedSourceHash: null,
        recipe: {
          schemaVersion: '1.0.0',
          generatorVersion: 'forgepilot-static-1',
          modelId: `model:${crypto.randomUUID()}`,
          name:
            path
              .trim()
              .split('/')
              .at(-1)
              ?.replace(/\.model\.json$/u, '') ?? '新模型',
          units: 'meters',
          coordinateSystem: 'right-handed-y-up',
          parameters: [],
          parts: [],
          materials: [
            {
              id: 'material:default',
              name: '默认材质',
              baseColor: [0.6, 0.65, 0.7, 1],
            },
          ],
        },
      });
      const file = authoringSnapshot(result).files.find(
        (candidate) => candidate.path === path.trim(),
      );
      if (file) await openFile(file);
    });
  };

  const duplicateModel = async () => {
    if (
      !activeTab ||
      activeTab.kind !== 'model' ||
      !activeBuffer ||
      modelBusy ||
      busy ||
      activeBuffer.source !== activeBuffer.savedSource ||
      activeBuffer.externalConflict
    )
      return;
    const sourcePath = activeTab.path;
    const expected = activeBuffer;
    const generation = documentSession.generation(sourcePath);
    if (activeImport) {
      const source = activeImport;
      const importId = await requestText(
        '创建导入模型独立副本',
        `import:copy-${crypto.randomUUID()}`,
        {
          label: '副本导入 ID（源文件、编辑与贴图独立；需单独发布）',
          confirmLabel: '创建独立副本',
        },
      );
      if (!importId?.trim()) return;
      await guarded(async () => {
        if (
          !sameEditorRevision(
            documentSession.getSnapshot().buffers[sourcePath],
            expected,
          ) ||
          documentSession.generation(sourcePath) !== generation
        )
          throw new Error('源模型已变化，请重新创建副本。');
        const identity = crypto.randomUUID();
        const result = await execute('model.import.duplicate', {
          sourceImportId: source.importId,
          expectedDescriptorHash: source.descriptorHash,
          importId: importId.trim(),
          modelId: `model:${identity}`,
          resourceId: `resource:${identity}`,
        });
        const target = (result.data as { descriptorPath?: string })
          ?.descriptorPath;
        const file = authoringSnapshot(result).files.find(
          (candidate) => candidate.path === target,
        );
        if (file) await openFile(file);
      });
      return;
    }
    const path = await requestText(
      '创建独立模型副本',
      sourcePath.replace(/\.model\.json$/u, '-copy.model.json'),
      {
        label: '副本路径（配方独立，引用图片仍共享）',
        confirmLabel: '创建独立副本',
      },
    );
    if (!path?.trim()) return;
    await guarded(async () => {
      if (
        !sameEditorRevision(
          documentSession.getSnapshot().buffers[sourcePath],
          expected,
        ) ||
        documentSession.generation(sourcePath) !== generation
      )
        throw new Error('源模型已变化，请重新创建副本。');
      const target = path.trim();
      const result = await execute('model.duplicate', {
        sourcePath,
        path: target,
        expectedSourceHash: expected.baseHash,
        modelId: `model:${crypto.randomUUID()}`,
        name:
          target
            .split('/')
            .at(-1)
            ?.replace(/\.model\.json$/u, '') ?? '独立副本',
      });
      const file = authoringSnapshot(result).files.find(
        (candidate) => candidate.path === target,
      );
      if (file) await openFile(file);
    });
  };
  const moveFile = async (from: string, to: string) => {
    await documentSession.moveFile(from, to, async () => {
      const result = await execute('project.file.rename', { from, to });
      const file = authoringSnapshot(result).files.find(candidate => candidate.path === to);
      return file && documentKind(file);
    });
    retireDocumentViews([from]);
  };
  const fileAction = async (
    action: 'rename' | 'duplicate' | 'trash',
    path: string,
  ) => {
    setFileMenu(null);
    if (action === 'trash') {
      if (!window.confirm(`将“${path}”移到项目回收站？`)) return;
      await guarded(async () => {
        await execute('project.file.trash', { path });
        closeDocument(path);
      });
      return;
    }
    const target = await requestText(
      action === 'rename' ? '移动/重命名文件' : '复制文件',
      path.replace(/(\.[^./]+)$/u, action === 'duplicate' ? '-copy$1' : '$1'),
      {
        label: '目标项目相对路径',
        confirmLabel: action === 'rename' ? '移动' : '复制',
      },
    );
    if (!target?.trim() || target.trim() === path) return;
    const normalizedTarget = target.trim();
    await guarded(async () => {
      if (action === 'rename') await moveFile(path, normalizedTarget);
      else await execute('project.file.duplicate', { from: path, to: normalizedTarget });
    });
  };

  // This is an imperative audio-device adapter backed by refs rather than
  // render state; React Compiler cannot infer that ownership boundary.
  // oxlint-disable react/react-compiler
  useEffect(() => {
    void window.aiGameStudio.workspace.getState().then((result) => {
      if (!result.ok) return;
      const state = result.value;
      setActivity(state.activity);
      setRightPanel(state.rightPanel);
      setBottomPanel(state.bottomPanel);
      setCollapsedFolders(state.collapsedFolders);
      setSelectedEntityId(state.selectedEntityId);
      setSelectedEntityIds(
        state.selectedEntityId ? [state.selectedEntityId] : [],
      );
      setLeftWidth(state.layout?.leftWidth ?? 244);
      setRightWidth(state.layout?.rightWidth ?? 310);
      setBottomHeight(state.layout?.bottomHeight ?? 190);
      setOutlineCollapsed(state.layout?.outlineCollapsed ?? false);
      setFilesCollapsed(state.layout?.filesCollapsed ?? false);
      setDiffReviewPreferences({
        ...defaultDiffReviewPreferences,
        ...state.diffReview,
      });
      const validDocuments = state.openDocuments.filter(
        (document) =>
          document.path.startsWith('studio://') ||
          initialWorkspace.files.some((file) => file.path === document.path),
      );
      if (validDocuments.length > 0) {
        documentSession.updateDocuments(validDocuments);
        documentSession.activateDocument(
          validDocuments.some(
            (document) => document.path === state.activeDocument,
          )
            ? (state.activeDocument ?? validDocuments[0]!.path)
            : validDocuments[0]!.path,
        );
      }
    });
  }, [initialWorkspace.files, documentSession]);

  useEffect(() => {
    const owner = ownWorkbenchRuntimeSubscription(() =>
      subscribeWorkbenchRuntimePort(initialWorkspace.root, runtimeStore.publish, onError),
    );
    runtimeSubscription.current = owner;
    return () => {
      owner.dispose();
      if (runtimeSubscription.current === owner) runtimeSubscription.current = null;
    };
  }, [initialWorkspace.root, runtimeStore, onError]);

  const closeProject = () => {
    const owner = runtimeSubscription.current;
    if (!owner) return;
    try {
      if (!documentSession.prepareClose((paths) => window.confirm(
        `${paths.length} 个文档有未保存修改。取消可返回保存；确定将放弃这些修改并关闭项目。`,
      ))) return;
    } catch (reason) {
      onError(String(reason));
      return;
    }
    sourceHandoff.cancel();
    setProjectClosing(true);
    void owner.closeProject(onClose).catch((reason: unknown) => {
      if (runtimeSubscription.current === owner) {
        documentSession.cancelClose();
        setProjectClosing(false);
      }
      if (runtimeSubscription.current === owner) onError(String(reason));
    });
  };

  useEffect(() => {
    for (const path of projectedAssetPaths) {
      if (/\.(glb|obj)$/iu.test(path)) continue;
      if (assetPreviews[path]) continue;
      void window.aiGameStudio.workspace.assetPreview(path).then((result) => {
        if (!result.ok) return;
        setAssetPreviews((current) => ({
          ...current,
          [path]: result.value.dataUrl,
        }));
      });
    }
  }, [assetPreviews, projectedAssetPaths]);

  useEffect(() => {
    void window.aiGameStudio.workspace
      .projectReferences()
      .then((result) => {
        if (result.ok) setReferenceIndex(result.value);
      });
  }, [workspace.files]);

  useEffect(() => {
    if (!activeTab || buffers[activeTab.path]) return;
    if (
      !['code', 'model', 'material', 'animation', 'prefab'].includes(
        activeTab.kind,
      )
    )
      return;
    const generation = documentSession.generation(activeTab.path);
    void window.aiGameStudio.workspace
      .readText(activeTab.path)
      .then((result) => {
        if (!result.ok) {
          onError(`${result.error.code}: ${result.error.message}`);
          return;
        }
        documentSession.installRead(activeTab.path, generation, result.value);
      });
  }, [activeTab, buffers, onError, documentSession]);
  // oxlint-enable react/react-compiler

  useEffect(() => {
    if (!activeTab?.kind.startsWith('scene')) return;
    if (sceneDocuments[activeTab.path]) return;
    let current = true;
    void window.aiGameStudio.workspace
      .readText(activeTab.path)
      .then((result) => {
        if (!current) return;
        if (!result.ok) {
          onError(`${result.error.code}: ${result.error.message}`);
          return;
        }
        const scene = JSON.parse(result.value.source) as SceneDocument;
        setSceneDocuments((current) => ({
          ...current,
          [activeTab.path]: scene,
        }));
      })
      .catch((reason: unknown) => {
        if (current) onError(`无法读取 Scene：${String(reason)}`);
      });
    return () => { current = false; };
  }, [activeTab, sceneDocuments, onError]);

  useEffect(() => {
    if (!selectedEntity?.prefab || !activeTab?.kind.startsWith('scene')) return;
    const key = `${activeTab.path}:${selectedEntity.id}:${selectedEntity.prefab}`;
    void window.aiGameStudio.workspace
      .execute('prefab.overrides', {
        scene: activeTab.path,
        objectId: selectedEntity.id,
      })
      .then((result) => {
        if (result.ok) {
          const value = result.value.data as {
            overrides?: Array<{
              field: string;
              source: unknown;
              instance: unknown;
            }>;
          };
          setPrefabOverrideResult({ key, overrides: value.overrides ?? [] });
        } else {
          setPrefabOverrideResult({ key, overrides: [] });
        }
      });
  }, [
    activeTab?.kind,
    activeTab?.path,
    selectedEntity?.id,
    selectedEntity?.prefab,
    workspace.history.transactionCount,
  ]);

  useEffect(() => {
    const state: StudioWorkspaceState = {
      schemaVersion: '2.0.0-alpha.1',
      activity,
      rightPanel,
      bottomPanel,
      openDocuments: documents.map((document) => ({ ...document })),
      activeDocument,
      selectedEntityId,
      collapsedFolders,
      diffReview: diffReviewPreferences,
      layout: {
        leftWidth,
        rightWidth,
        bottomHeight,
        outlineCollapsed,
        filesCollapsed,
      },
    };
    const timeout = window.setTimeout(() => {
      void window.aiGameStudio.workspace.setState(state);
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [
    activity,
    rightPanel,
    bottomPanel,
    documents,
    activeDocument,
    selectedEntityId,
    collapsedFolders,
    diffReviewPreferences,
    leftWidth,
    rightWidth,
    bottomHeight,
    outlineCollapsed,
    filesCollapsed,
  ]);

  const resizeDockByKeyboard = (
    event: ReactKeyboardEvent<HTMLInputElement>,
    side: 'left' | 'right',
  ) => {
    const minimum = Number(event.currentTarget.min);
    const maximum = Number(event.currentTarget.max);
    const visibleWidth = workspaceRef.current
      ?.querySelector(`.${side}-dock`)
      ?.getBoundingClientRect().width;
    if (!visibleWidth) return;
    const increment =
      event.key === 'PageUp'
        ? (maximum - minimum) / 10
        : event.key === 'PageDown'
          ? -(maximum - minimum) / 10
          : ['ArrowRight', 'ArrowUp'].includes(event.key)
            ? 1
            : ['ArrowLeft', 'ArrowDown'].includes(event.key)
              ? -1
              : 0;
    if (!increment && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const nextWidth =
      event.key === 'Home'
        ? minimum
        : event.key === 'End'
          ? maximum
          : Math.min(
              maximum,
              Math.max(minimum, Math.round(visibleWidth) + increment),
            );
    if (side === 'left') setLeftWidth(nextWidth);
    else setRightWidth(nextWidth);
  };

  useEffect(() => {
    const move = (event: PointerEvent | MouseEvent) => {
      const target = resizeTargetRef.current;
      if (!target) return;
      const workspaceElement = workspaceRef.current;
      if (!workspaceElement) return;
      const workspaceRect = workspaceElement.getBoundingClientRect();
      if (target === 'left') {
        const leftDock = workspaceElement.querySelector('.left-dock');
        const leftEdge = leftDock?.getBoundingClientRect().left ?? 44;
        const nextWidth = Math.min(
          440,
          Math.max(180, event.clientX - leftEdge),
        );
        resizeValuesRef.current.leftWidth = nextWidth;
        workspaceElement.style.setProperty(
          '--left-dock-width',
          `${nextWidth}px`,
        );
      } else if (target === 'right') {
        const nextWidth = Math.min(
          520,
          Math.max(250, workspaceRect.right - event.clientX),
        );
        resizeValuesRef.current.rightWidth = nextWidth;
        workspaceElement.style.setProperty(
          '--right-dock-width',
          `${nextWidth}px`,
        );
      } else {
        const nextHeight = Math.min(
          360,
          Math.max(32, workspaceRect.bottom - event.clientY),
        );
        resizeValuesRef.current.bottomHeight = nextHeight;
        workspaceElement.style.setProperty(
          '--bottom-dock-height',
          `${nextHeight}px`,
        );
      }
    };
    const stop = () => {
      const target = resizeTargetRef.current;
      if (!target) return;
      const values = resizeValuesRef.current;
      if (target === 'left') setLeftWidth(values.leftWidth);
      else if (target === 'right') setRightWidth(values.rightWidth);
      else setBottomHeight(values.bottomHeight);
      resizeTargetRef.current = null;
      setResizeTarget(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('mousemove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('mouseup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('mouseup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, []);

  useEffect(() => {
    const dismissPopups = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (
        mainMenu &&
        !target.closest('.main-menu') &&
        !target.closest('.main-menu-popup')
      ) {
        setMainMenu(null);
      }
      if (
        documentTabMenu &&
        !target.closest('.document-tab') &&
        !target.closest('.document-tab-context-menu')
      ) {
        setDocumentTabMenu(null);
      }
      if (fileMenu && !target.closest('.file-context-menu')) {
        setFileMenu(null);
      }
    };
    window.addEventListener('pointerdown', dismissPopups);
    return () => window.removeEventListener('pointerdown', dismissPopups);
  }, [documentTabMenu, fileMenu, mainMenu]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      const editingText =
        target instanceof HTMLElement &&
        (target.matches('input, textarea, select, [contenteditable="true"]') ||
          Boolean(target.closest('.monaco-editor')));
      const sceneActive = Boolean(
        activeTab && ['scene-2d', 'scene-3d', 'ui'].includes(activeTab.kind),
      );
      if (event.key === 'Escape') {
        setMainMenu(null);
        setDocumentTabMenu(null);
        setFileMenu(null);
        if (sceneActive && !editingText) {
          setSceneTransformPreview(null);
          setSceneTool('select');
        }
      } else if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === 's'
      ) {
        event.preventDefault();
        void saveAll();
      } else if (
        !event.defaultPrevented &&
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        event.key.toLowerCase() === 's'
      ) {
        event.preventDefault();
        void saveActive();
      } else if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        event.key.toLowerCase() === 'w'
      ) {
        event.preventDefault();
        closeDocuments(documents.map((document) => document.path));
      } else if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'w'
      ) {
        event.preventDefault();
        if (activeDocument) closeDocument(activeDocument);
      } else if (
        sceneActive &&
        !editingText &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        const toolByCode = {
          KeyQ: 'select',
          KeyW: 'move',
          KeyE: 'rotate',
          KeyR: 'scale',
        } as const;
        const tool = toolByCode[event.code as keyof typeof toolByCode];
        if (tool && !(activeTab?.kind === 'ui' && tool === 'rotate')) {
          event.preventDefault();
          setSceneTransformPreview(null);
          setSceneTool(tool);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  useEffect(() => {
    void window.aiGameStudio.window.setCloseState({
      dirtyDocuments: dirtyPaths.length,
      runtimeActive: runtimeLifecycle.status === 'running',
      buildActive,
      agentActive: codex?.activeTurn?.status === 'inProgress',
    });
  }, [
    dirtyPaths.length,
    runtimeLifecycle.status,
    buildActive,
    codex?.activeTurn?.status,
  ]);

  useEffect(() => {
    if (activity !== 'settings' && activeDocument !== 'studio://settings')
      return;
    void settingsSession
      .load(settingsScope)
      .catch((error) => onError(String(error)));
  }, [activity, activeDocument, settingsScope, onError, settingsSession]);

  useEffect(() => {
    void Promise.all([
      settingsSession.load('studio'),
      settingsSession.load('agent'),
      settingsSession.load('ai-tools'),
    ])
      .then(([, agent]) => {
        const mode = agent?.values.defaultMode;
        if (['ask', 'plan', 'agent', 'goal'].includes(String(mode)))
          setCopilotMode(mode as CodexTurnMode);
      })
      .catch((error) => onError(String(error)));
  }, [settingsSession, setCopilotMode, onError]);

  // Source-control refresh is deferred so the effect itself does not synchronously
  // drive the guarded busy state.
  // oxlint-disable react-hooks/exhaustive-deps
  useEffect(() => {
    const timer =
      activity === 'source-control'
        ? window.setTimeout(refreshGitWorkspace, 0)
        : undefined;
    const api = window.aiGameStudio.workspace.changeSets;
    const refresh = new ChangeSetRefreshQueue({
      projectRoot: project.root,
      readAll: async () => unwrap(await api.list()),
      readSelected: async ids => unwrap(await api.readSelected({ projectRoot: project.root, ids })),
      publish: setChangeSets,
      onError: error => onError(`审核记录刷新失败：${String(error)}`),
    });
    changeSetRefresh.current = refresh;
    const unsubscribe = window.aiGameStudio.workspace.changeSets.onChanged(
      notification => { void refresh.request(notification); },
    );
    void refresh.requestFull();
    return () => {
      refresh.dispose();
      if (changeSetRefresh.current === refresh) changeSetRefresh.current = null;
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, [activity, onError, project.root]);
  // oxlint-enable react-hooks/exhaustive-deps

  // Provider state comes from Electron and intentionally refreshes when the
  // AI Tools scope becomes visible.
  // oxlint-disable react-hooks/exhaustive-deps, react/react-compiler
  useEffect(() => {
    if (settingsScope !== 'ai-tools' && activity !== 'assets') return;
    void Promise.all([settingsSession.refreshCredentials(), refreshAssetJobs()])
      .then(([next]) => {
        for (const credential of next ?? [])
          void refreshCredentialModels(
            credential.provider,
            credential.id,
            false,
          );
      })
      .catch((error) => onError(String(error)));
  }, [activity, settingsScope, onError, settingsSession]);
  // oxlint-enable react-hooks/exhaustive-deps, react/react-compiler

  const updateSetting = async (
    key: string,
    value: unknown,
    companionPatch: Record<string, unknown> = {},
  ) => {
    await guarded(async () => {
      const updated = await settingsSession.update(settingsScope, {
        [key]: value,
        ...companionPatch,
      });
      if (!updated) return;
      if (settingsScope === 'agent' && key === 'goalEnabled' && value === false)
        setCopilotMode((current) => (current === 'goal' ? 'agent' : current));
      appendConsole(`[settings] 已更新 ${settingsScope}.${key}`);
    });
  };

  const updateAssetRoute = (
    kind: GenerationToolId,
    route: { providerId: string; credentialRef?: string; modelId: string },
  ) =>
    void guarded(async () => {
      const file = unwrap(
        await window.aiGameStudio.workspace.readText('.ai/tool-routing.json'),
      );
      const document = JSON.parse(file.source) as {
        schemaVersion?: string;
        routes?: Record<string, unknown>;
      };
      await execute('project.file.write', {
        path: '.ai/tool-routing.json',
        content: `${JSON.stringify(
          {
            ...document,
            schemaVersion: '2.0.0',
            routes: { ...document.routes, [kind]: route },
          },
          null,
          2,
        )}\n`,
        baseHash: file.hash,
      });
      settingsSession.acknowledgeAssetRoute(kind, route);
      appendConsole(
        `[asset-route] ${kind} -> ${route.providerId}/${route.modelId}`,
      );
    });

  const saveCredential = () =>
    void guarded(async () => {
      const saved = await settingsSession.saveCredential();
      if (!saved) return;
      void refreshCredentialModels(saved.provider, saved.id, true);
      appendConsole('[credentials] 已保存到操作系统加密存储；项目中只有引用。');
    });

  const removeCredential = async (id: string) => {
    if (!(await settingsSession.removeCredential(id))) return;
    requestAnimationFrame(() =>
      document
        .querySelector('.credential-form')
        ?.querySelector('select')
        ?.focus(),
    );
  };

  // Runtime publications do not invalidate project navigation. Keep handlers
  // bound to the latest committed workspace without rebuilding every tree row.
  const treeActions = useRef({ guarded, moveFile, openFile });
  useLayoutEffect(() => {
    treeActions.current = { guarded, moveFile, openFile };
  });
  const fileTreeContent = useMemo(() => {
    if (activity !== 'explorer' || filesCollapsed) return null;
    const renderTree = (nodes: TreeNode[], depth = 0): React.ReactNode =>
      nodes.map((node) => {
        const isFolder = node.children.length > 0;
        const collapsed = collapsedFolders.includes(node.path);
        const gitStatus = treeGitStatus(node);
        const gitStatusLabel = gitDecoration[gitStatus].label;
        const Icon = node.file
          ? fileIcon(node.file)
          : collapsed
            ? Folder
            : FolderOpen;
        return (
          <div key={node.path}>
            <button
              className={`tree-row ${activeDocument === node.path ? 'selected' : ''}`}
              data-git-status={gitStatus === 'clean' ? undefined : gitStatus}
              style={{ paddingLeft: 8 + depth * 14 }}
              title={`${node.path}${gitStatus === 'clean' ? '' : ` · Git：${gitStatusLabel}`}`}
              draggable={Boolean(node.file)}
              onDragStart={(event) => {
                if (node.file)
                  event.dataTransfer.setData('text/plain', node.file.path);
              }}
              onDragOver={(event) => {
                if (isFolder) event.preventDefault();
              }}
              onDrop={(event) => {
                if (!isFolder) return;
                event.preventDefault();
                const from = event.dataTransfer.getData('text/plain');
                const name = from.split('/').at(-1);
                if (from && name && from !== `${node.path}/${name}`) {
                  void treeActions.current.guarded(async () => {
                    await treeActions.current.moveFile(from, `${node.path}/${name}`);
                  });
                }
              }}
              onContextMenu={(event) => {
                if (!node.file) return;
                event.preventDefault();
                setFileMenu({
                  path: node.file.path,
                  x: event.clientX,
                  y: event.clientY,
                });
              }}
              onClick={() => {
                if (isFolder) {
                  setCollapsedFolders((current) =>
                    collapsed
                      ? current.filter((path) => path !== node.path)
                      : [...current, node.path],
                  );
                } else if (node.file) {
                  void treeActions.current.openFile(node.file);
                }
              }}
            >
              {isFolder ? (
                collapsed ? (
                  <ChevronRight />
                ) : (
                  <ChevronDown />
                )
              ) : (
                <span className="tree-spacer" />
              )}
              <Icon className="tree-item-icon" />
              <span className="tree-label">{node.name}</span>
              {node.file?.diagnosticCount ? (
                <span className="tree-badge error" title="文件诊断">
                  {node.file.diagnosticCount}
                </span>
              ) : null}
              {node.file && node.file.aiActivity !== 'none' && (
                <span
                  className="tree-badge ai"
                  title={`AI ChangeSet: ${node.file.aiActivity}`}
                >
                  AI
                </span>
              )}
              {node.file && node.file.gitStatus !== 'clean' && (
                <span className="tree-badge git" title={`Git：${gitStatusLabel}`}>
                  {gitDecoration[gitStatus].badge}
                </span>
              )}
            </button>
            {isFolder && !collapsed && renderTree(node.children, depth + 1)}
          </div>
        );
      });
    return renderTree(tree);
  }, [tree, collapsedFolders, activeDocument, activity, filesCollapsed]);

  const renderObjectOutline = (
    parentId: string | null,
    depth = 0,
  ): React.ReactNode => {
    if (!activeWorld) return null;
    return activeWorld.entities
      .filter((entity) => (entity.parentId ?? null) === parentId)
      .sort(
        (left, right) =>
          (left.order ?? 0) - (right.order ?? 0) ||
          left.name.localeCompare(right.name),
      )
      .map((entity) => (
        <div key={entity.id}>
          <div
            className={`outline-object-row ${selectedEntityIds.includes(entity.id) ? 'selected' : ''}`}
            style={{ paddingLeft: 8 + depth * 14 }}
            draggable={!entity.locked}
            onDragStart={(event) =>
              event.dataTransfer.setData(
                'application/x-aigame-object',
                entity.id,
              )
            }
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const objectId = event.dataTransfer.getData(
                'application/x-aigame-object',
              );
              if (
                !objectId ||
                objectId === entity.id ||
                !activeTab?.kind.startsWith('scene')
              )
                return;
              void guarded(async () => {
                await runAuthoring('scene.object.set_parent', {
                  scene: activeTab.path,
                  objectId,
                  parentId: entity.id,
                });
              });
            }}
          >
            <button
              className="outline-object-select"
              onClick={(event) =>
                selectEntity(entity.id, event.ctrlKey || event.metaKey)
              }
            >
              <Box /> <span>{entity.name}</span>
            </button>
            <button
              title={entity.visible === false ? '显示对象' : '隐藏对象'}
              onClick={() =>
                mutateObject(entity.id, 'scene.object.set_visibility', {
                  visible: entity.visible === false,
                })
              }
            >
              {entity.visible === false ? <EyeOff /> : <Eye />}
            </button>
            <button
              title={entity.locked ? '解锁对象' : '锁定对象'}
              onClick={() =>
                mutateObject(entity.id, 'scene.object.set_lock', {
                  locked: !entity.locked,
                })
              }
            >
              {entity.locked ? <Lock /> : <Unlock />}
            </button>
          </div>
          {renderObjectOutline(entity.id, depth + 1)}
        </div>
      ));
  };

  const settingsPanels = createSettingsToolPanels({
    session: settingsSession,
    projectRoot: project.root,
    assetProviders,
    codex,
    busy,
    updateSetting,
    updateAssetRoute,
    refreshCredentialModels,
    removeCredential,
    saveCredential,
    guarded,
    onKnowledgeProposed: (change) => {
      setChangeSets((current) => [
        change,
        ...current.filter((item) => item.id !== change.id),
      ]);
      setActivity('source-control');
      appendConsole(`[knowledge] 已生成待审查提案 ${change.id}`);
    },
  });

  const renderLeftPanel = () => {
    if (activity === 'explorer') {
      return (
        <>
          {modelActions ? (
            <ModelPartsTree {...modelActions} />
          ) : activeImport ? (
            <ImportedModelParts
              model={activeImportSummary}
              selected={activeModelSelection}
              onSelect={(id, additive) =>
                setModelSelections((current) => ({
                  ...current,
                  [activeTab!.path]: additive
                    ? toggleModelSelection(current[activeTab!.path] ?? [], id)
                    : [id],
                }))
              }
            />
          ) : (
            <section className="outline-section">
              <div className="panel-section-title">
                <button
                  className="section-toggle"
                  onClick={() => setOutlineCollapsed((value) => !value)}
                >
                  {outlineCollapsed ? <ChevronRight /> : <ChevronDown />}
                  <span title="场景大纲">Scene 与对象</span>
                </button>
                <button title="新建 Scene" onClick={createScene}>
                  +
                </button>
              </div>
              {!outlineCollapsed &&
                (activeWorld ? (
                  <div className="outline-tree">
                    <div className="scene-picker-row">
                      <select
                        value={
                          activeTab?.kind.startsWith('scene')
                            ? activeTab.path
                            : ''
                        }
                        onChange={(event) => {
                          const file = workspace.files.find(
                            (candidate) =>
                              candidate.path === event.target.value,
                          );
                          if (file) void openFile(file);
                        }}
                      >
                        <option value="" disabled>
                          选择 Scene
                        </option>
                        {(workspace.scenes ?? []).map((scene) => (
                          <option key={scene.path} value={scene.path}>
                            {scene.startup ? '★ ' : ''}
                            {scene.name} · {scene.space}
                          </option>
                        ))}
                      </select>
                      <button title="添加对象" onClick={addSceneObject}>
                        +
                      </button>
                    </div>
                    <div className="scene-actions">
                      <button onClick={renameActiveScene}>重命名</button>
                      <button onClick={() => duplicateActiveScene()}>复制</button>
                      <button disabled={busy} onClick={() => duplicateActiveScene(true)} title="复制已保存运行配置并登记场景目录">复制运行场景</button>
                      <button onClick={setStartupScene}>设为启动</button>
                      <button onClick={trashActiveScene}>
                        <Trash2 />
                      </button>
                    </div>
                    <div
                      className="outline-root-drop"
                      onDragOver={(event) => event.preventDefault()}
                      onDrop={(event) => {
                        const objectId = event.dataTransfer.getData(
                          'application/x-aigame-object',
                        );
                        if (objectId && activeTab?.kind.startsWith('scene'))
                          void guarded(async () => {
                            await runAuthoring('scene.object.set_parent', {
                              scene: activeTab.path,
                              objectId,
                              parentId: null,
                            });
                          });
                      }}
                    >
                      <Layers3 /> {activeWorld.name}
                    </div>
                    {renderObjectOutline(null)}
                    {activeWorld.entities.length === 0 && (
                      <p>此场景还没有对象。</p>
                    )}
                    <div className="scene-actions">
                      <button onClick={addSceneObject}>+ 对象</button>
                      <button onClick={instantiatePrefab}>实例化 Prefab</button>
                    </div>
                  </div>
                ) : (
                  <p className="panel-empty">打开 Scene 后显示对象层级。</p>
                ))}
            </section>
          )}
          <section className="files-section">
            <div className="panel-section-title">
              <button
                className="section-toggle"
                onClick={() => setFilesCollapsed((value) => !value)}
              >
                {filesCollapsed ? <ChevronRight /> : <ChevronDown />}
                <span>项目文件</span>
              </button>
              <button title="新建文件" onClick={() => void createFile()}>
                +
              </button>
              <button title="新建模型" onClick={() => void createModel()}>
                <Box />
              </button>
              <button
                title="导入模型"
                aria-label="导入模型"
                onClick={() => {
                  setModelReimportTarget(undefined);
                  setModelImportOpen(true);
                }}
              >
                <Import />
              </button>
              <button
                title="导入动画 GLB"
                aria-label="导入动画 GLB"
                onClick={() => setAnimationImportOpen(true)}
              >
                动画
              </button>
            </div>
            {!filesCollapsed && (
              <div className="file-tree">{fileTreeContent}</div>
            )}
          </section>
        </>
      );
    }
    if (activity === 'search') {
      return (
        <div className="side-tool search-tool">
          <input
            placeholder="在项目内容中搜索"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && searchText) runProjectSearch();
            }}
          />
          <input
            placeholder="替换为"
            value={replaceText}
            onChange={(event) => setReplaceText(event.target.value)}
          />
          <div className="search-actions">
            <button disabled={!searchText} onClick={runProjectSearch}>
              <Search /> 搜索
            </button>
            <button
              disabled={searchResults.length === 0}
              onClick={replaceProjectSearch}
            >
              全部替换
            </button>
          </div>
          <small>{searchResults.length} 个匹配</small>
          {searchResults.map((match, index) => (
            <button
              key={`${match.path}:${match.line}:${match.column}:${index}`}
              onClick={() => void openSearchResult(match)}
            >
              <span>
                {match.path}:{match.line}:{match.column}
              </span>
              <small>{match.preview}</small>
            </button>
          ))}
        </div>
      );
    }
    if (activity === 'source-control') {
      const changed = workspace.files.filter(
        (file) => file.gitStatus && file.gitStatus !== 'clean',
      );
      return (
        <div className="side-tool source-control-tool">
          <header className="scm-workspace-header">
            <GitBranch />
            <div>
              <strong>源代码管理</strong>
              <small>{gitWorkspace.branch || '正在读取分支…'}</small>
            </div>
          </header>
          <nav className="scm-actions" aria-label="Git 工作区操作">
            <button onClick={refreshGitWorkspace}>刷新</button>
            <button
              onClick={() =>
                void guarded(async () => {
                  const name = await requestText('新建分支', '', {
                    label: '分支名称',
                    confirmLabel: '创建',
                  });
                  if (!name?.trim()) return;
                  await execute('source-control.branch.create', {
                    name: name.trim(),
                  });
                  refreshGitWorkspace();
                })
              }
            >
              新建分支
            </button>
            <button
              onClick={() =>
                void guarded(async () => {
                  const name = await requestText(
                    '切换分支',
                    gitWorkspace.branches[0] ?? '',
                    { label: '分支名称', confirmLabel: '切换' },
                  );
                  if (!name?.trim()) return;
                  await execute('source-control.branch.switch', {
                    name: name.trim(),
                  });
                  refreshGitWorkspace();
                })
              }
            >
              切换分支
            </button>
            <button
              onClick={() =>
                void guarded(async () => {
                  await execute('source-control.stash.push', {
                    message: 'AI Game Studio work in progress',
                  });
                  refreshGitWorkspace();
                })
              }
            >
              Stash
            </button>
            <button
              disabled={gitWorkspace.stashes.length === 0}
              onClick={() =>
                void guarded(async () => {
                  await execute('source-control.stash.pop', {
                    ref: gitWorkspace.stashes[0]?.ref,
                  });
                  refreshGitWorkspace();
                })
              }
            >
              Pop Stash
            </button>
            <button
              disabled={gitWorkspace.remotes.length === 0}
              onClick={() =>
                void guarded(async () => {
                  await execute('source-control.remote.fetch', {
                    remote: gitWorkspace.remotes[0]?.name,
                  });
                  refreshGitWorkspace();
                })
              }
            >
              Fetch
            </button>
          </nav>
          <label className="commit-composer">
            <input
              aria-label="Git 提交说明"
              value={commitMessage}
              placeholder="提交说明"
              maxLength={200}
              onChange={(event) => setCommitMessage(event.target.value)}
            />
            <button
              disabled={!commitMessage.trim()}
              onClick={() =>
                void guarded(async () => {
                  await execute('source-control.commit', {
                    message: commitMessage,
                  });
                  setCommitMessage('');
                  refreshGitWorkspace();
                })
              }
            >
              提交已暂存
            </button>
          </label>
          <section className="scm-section" aria-label="Git 文件更改">
            <header className="scm-section-header">
              <strong>更改</strong>
              <span className="scm-count">{changed.length}</span>
            </header>
            <small className="scm-section-hint">
              选择文件查看只读 Diff，使用 + 加入暂存区。
            </small>
            <div className="scm-file-list">
              {changed.map((file) => {
                const status = file.gitStatus ?? 'clean';
                const decoration = gitDecoration[status];
                return (
                  <div
                    className="scm-file"
                    data-status={status}
                    key={file.path}
                  >
                    <button
                      className="scm-file-main"
                      title={`打开 ${file.path} 的 Diff`}
                      onClick={() => openDiff(file.path)}
                    >
                      <FileCode2 />
                      <span className="scm-file-name">{file.path}</span>
                      <span
                        className="scm-file-status"
                        title={decoration.label}
                        aria-label={decoration.label}
                      >
                        {decoration.badge || '•'}
                      </span>
                    </button>
                    <button
                      className="scm-stage-button"
                      title={`暂存 ${file.path}`}
                      aria-label={`暂存 ${file.path}`}
                      onClick={() =>
                        void guarded(async () => {
                          await execute('source-control.stage', {
                            path: file.path,
                          });
                          refreshGitWorkspace();
                        })
                      }
                    >
                      +
                    </button>
                  </div>
                );
              })}
            </div>
            {changed.length === 0 && (
              <small className="scm-empty">
                工作区干净，没有未提交的更改。
              </small>
            )}
          </section>
          <details className="scm-history">
            <summary>
              提交历史 <span>{gitWorkspace.history.length}</span>
            </summary>
            {gitWorkspace.history.slice(0, 20).map((entry) => (
              <div key={entry.commit} className="scm-history-row">
                <code>{entry.commit?.slice(0, 8)}</code>
                <span>{entry.subject}</span>
                <small>{entry.author}</small>
              </div>
            ))}
          </details>
          <section
            className="scm-section scm-changesets"
            aria-label="Codex ChangeSets"
          >
            <header className="scm-section-header">
              <strong>
                <Bot /> Codex ChangeSets
              </strong>
              <span className="scm-count">{changeSets.length}</span>
            </header>
            {changeSets.map((change) => (
              <article
                className="changeset-card"
                data-status={change.status}
                data-change-id={change.id}
                key={change.id}
              >
                <header>
                  <Bot />
                  <div>
                    <strong>{change.summary}</strong>
                    <small>{changeSetStatusLabels[change.status]}</small>
                  </div>
                </header>
                {change.files.map((file) => (
                  <button
                    className="changeset-file-link"
                    key={`${change.id}:${file.path}`}
                    title={`打开 ${file.path} 的 ChangeSet Diff`}
                    onClick={() => openChangeSetDiff(change, file.path)}
                  >
                    <FileCode2 />
                    <span>{file.path}</span>
                  </button>
                ))}
                {change.rejectionFeedback && (
                  <details
                    className="changeset-review-feedback"
                    data-review-feedback-id={change.rejectionFeedback.id}
                  >
                    <summary>审核意见 · 已记录</summary>
                    <p>{change.rejectionFeedback.reason}</p>
                    <code title={change.rejectionFeedback.id}>
                      {change.rejectionFeedback.id}
                    </code>
                  </details>
                )}
                <footer>
                  {change.status === 'awaitingApproval' && change.reviewProtocol === 'changeset-review/2' && (
                    <button data-change-action="complete-review" onClick={() => void guarded(async () => {
                      unwrap(await window.aiGameStudio.workspace.changeSets.requestApproval(change.id));
                      const applied = unwrap(await window.aiGameStudio.workspace.changeSets.apply(change.id));
                      await changeSetRefresh.current?.request({ format: 'changeset-refresh/1', projectRoot: project.root, scope: 'records', ids: [applied.id] });
                    })}>审阅并应用</button>
                  )}
                  {change.status === 'rejected' &&
                    !change.rejectionFeedback && (
                      <button
                        data-change-action="feedback"
                        onClick={() => setChangeReview(change)}
                      >
                        补充审核意见
                      </button>
                    )}
                  {change.status === 'applied' && (
                    <button onClick={() => runChangeSetAction(change, 'test')}>
                      测试
                    </button>
                  )}
                  {['applied', 'tested', 'failed'].includes(change.status) && (
                    <button
                      onClick={() => runChangeSetAction(change, 'rollback')}
                    >
                      回滚
                    </button>
                  )}
                </footer>
              </article>
            ))}
            {changeSets.length === 0 && (
              <small className="scm-empty">没有待审查的 AI 变更。</small>
            )}
          </section>
        </div>
      );
    }
    if (activity === 'assets')
      return (
        <AssetJobsPanel
          session={assetJobsSession}
          onOpenLibrary={() => onOpenLibrary(async () => setWorkspace(unwrap(await window.aiGameStudio.workspace.snapshot())))}
          settingsSession={settingsSession}
          workspace={workspace}
          guarded={guarded}
          scanMissingResources={scanMissingResources}
          repairMissingResource={repairMissingResource}
          missingResources={missingResources}
          openFile={openFile}
          refreshCredentialModels={refreshCredentialModels}
          submitAssetJob={submitAssetJob}
          runAssetJob={runAssetJob}
          onAssetImported={onAssetImported}
          rejectAssetCandidate={rejectAssetCandidate}
          regenerateAssetCandidate={regenerateAssetCandidate}
          importAsset={() =>
            void guarded(async () => {
              const imported = unwrap(
                await window.aiGameStudio.workspace.importAsset(),
              );
              if (imported) setWorkspace(authoringSnapshot(imported));
            })
          }
        />
      );
    if (activity === 'tests')
      return (
        <div className="side-tool">
          <button onClick={runAllTests}>
            <TestTube2 /> 运行全部测试
          </button>
          {workspace.files
            .filter((file) => file.kind === 'test')
            .map((file) => (
              <div
                className="test-case"
                key={file.path}
                data-status={currentTestRun(file.path)?.status ?? 'idle'}
                data-test-path={file.path}
              >
                <button onClick={() => void openFile(file)}>{file.path}</button>
                <button
                  aria-label={`运行 ${file.path}`}
                  disabled={currentTestRun(file.path)?.status === 'running'}
                  onClick={() => void guarded(() => runTest(file.path))}
                >
                  <Play />
                </button>
                <small>
                  {testStatusLabel(currentTestRun(file.path)?.status)}
                  {currentTestRun(file.path)?.durationMs !== undefined
                    ? ` · ${currentTestRun(file.path)!.durationMs!.toFixed(1)} ms`
                    : ''}
                </small>
              </div>
            ))}
        </div>
      );
    if (activity === 'build')
      return (
        <div className="side-tool">
          <label className="build-platform-select">构建目标
            <select data-build-target aria-label="构建目标" value={buildTarget} disabled={buildActive || sourceHandoff.pending}
              onChange={event=>setBuildTarget(event.target.value==='android'?'android':'desktop')}>
              <option value="desktop">本机桌面</option><option value="android">Android · APK</option>
            </select>
          </label>
          {buildTarget==='android'?<AndroidBuildPanel key={workspace.root} disabled={buildActive || sourceHandoff.pending}
            saveVersions={(versions,configHash)=>sourceHandoff.run('保存 Android SDK 设置', async source =>
              unwrap(await window.aiGameStudio.workspace.builds.androidSaveSdkVersions(versions,configHash,source)))}
            installPackages={(configHash)=>sourceHandoff.run('下载 Android SDK 组件', async source =>
              unwrap(await window.aiGameStudio.workspace.builds.androidInstallSdkPackages(source,configHash)))}
            run={async configHash=>{
            setBuildActive(true);
            try {return await sourceHandoff.run('Android APK 构建',async source=>unwrap(await window.aiGameStudio.workspace.builds.androidBuild(source,configHash)));}
            finally {setBuildActive(false);}
          }} showReport={report=>{appendConsole('[build] '+report.artifact);openBuildReport('Android',{...report});}}/>:<>
          <p>
            <Wrench /> 本机构建
          </p>
          <button
            disabled={buildActive || sourceHandoff.pending}
            onClick={() =>
              void guarded(async () => {
                setBuildActive(true);
                try {
                  const report = await runBuild('development');
                  if (!report) return;
                  appendConsole(`[build] ${report.packageName} ready`);
                  openBuildReport(
                    'development',
                    report as unknown as Record<string, unknown>,
                  );
                } finally {
                  setBuildActive(false);
                }
              })
            }
          >
            Development
          </button>
          <button
            disabled={buildActive || sourceHandoff.pending}
            onClick={() =>
              void guarded(async () => {
                setBuildActive(true);
                try {
                  const report = await runBuild('release');
                  if (!report) return;
                  appendConsole(`[build] ${report.packageName} ready`);
                  openBuildReport(
                    'release',
                    report as unknown as Record<string, unknown>,
                  );
                } finally {
                  setBuildActive(false);
                }
              })
            }
          >
            Release
          </button>
          {(['development', 'release'] as const).map((profile) => (
            <button
              key={profile}
              data-verify-package={profile}
              disabled={buildActive || sourceHandoff.pending}
              onClick={() =>
                void guarded(async () => {
                  setBuildActive(true);
                  setPackageFeedback({
                    status: 'running',
                    text: `正在验证 ${profile} ZIP、启动自检与原生窗口…`,
                  });
                  try {
                    const report = unwrap(
                      await window.aiGameStudio.workspace.builds.readReport(
                        profile,
                      ),
                    );
                    if (!report.zipSha256)
                      throw new Error('构建报告缺少 ZIP 哈希，请先重新构建。');
                    const verification = unwrap(
                      await window.aiGameStudio.workspace.builds.verify(
                        profile,
                        report.zipSha256,
                      ),
                    );
                    openBuildReport(profile, { ...report, verification });
                    setPackageFeedback({
                      status: 'passed',
                      text: `${profile} 包验证通过：文件哈希、启动自检、5 帧原生渲染。完整玩法与听审仍需单独验证。`,
                    });
                  } catch (error) {
                    setPackageFeedback({
                      status: 'failed',
                      text:
                        error instanceof Error ? error.message : String(error),
                    });
                  } finally {
                    setBuildActive(false);
                  }
                })
              }
            >
              验证现有 {profile === 'release' ? 'Release' : 'Development'} 包
            </button>
          ))}
          <output
            className="package-verification-feedback"
            data-status={packageFeedback.status}
          >
            {packageFeedback.text}
          </output>
          </>}
        </div>
      );
    if (activity === 'extensions')
      return (
        <div className="side-tool">
          <p>
            <Boxes /> 引擎能力
          </p>
          {['2d', '3d', 'ui'].map((capability) => {
            const descriptor = (workspace.capabilities ?? []).find(
              (candidate) => candidate.id === capability,
            );
            const enabled = Boolean(descriptor);
            return (
              <article
                className="capability-card"
                key={capability}
                data-enabled={enabled}
              >
                <header>
                  <Cpu />
                  <strong>{capability.toUpperCase()}</strong>
                  <small>{enabled ? '健康 · ready' : '未启用'}</small>
                </header>
                <p>
                  {enabled
                    ? `${String(descriptor?.runtimeAdapter)} · ${String(descriptor?.rendererAdapter)}`
                    : '启用后写入 project.aigame.json，并立即刷新 Component、MCP 与 Skill 能力。'}
                </p>
                <button
                  onClick={() =>
                    void guarded(async () => {
                      await execute('capability.set', {
                        id: capability,
                        enabled: !enabled,
                      });
                    })
                  }
                >
                  {enabled ? '停用' : '启用'}
                </button>
              </article>
            );
          })}
          <small>
            高级 PBR、骨骼动画、地形、导航与联网在 0.3.0 Preview 中不可用。
          </small>
        </div>
      );
    return (
      <div className="side-tool settings-nav">
        {settingsPanels.map((panel) => (
          <button
            className={panel.isSelected(activeDocument) ? 'selected' : ''}
            key={panel.id}
            onClick={() => {
              panel.activate();
              documentSession.activateDocument(panel.documentPath);
              if (
                !documents.some(
                  (document) => document.path === panel.documentPath,
                )
              )
                documentSession.updateDocuments((current) => [
                  ...current,
                  {
                    path: panel.documentPath,
                    title: panel.documentTitle,
                    kind: 'overview',
                    pinned: true,
                  },
                ]);
            }}
          >
            {panel.label}
          </button>
        ))}
      </div>
    );
  };

  const renderCenter = () => {
    const toolPanel = settingsPanels.find(
      (panel) => panel.documentPath === activeDocument,
    );
    if (toolPanel) return toolPanel.render();
    if (activeDocument === 'studio://help') {
      return (
        <div className="help-editor">
          <header>
            <Sparkles />
            <div>
              <h1>Studio 工作区导览</h1>
              <p>
                所有开发动作都落到项目文件和语义命令；人类界面与 Codex
                操作同一份状态。
              </p>
            </div>
          </header>
          <div className="help-grid">
            <article>
              <strong>顶部标题栏</strong>
              <p>
                项目菜单、运行/暂停/停止和系统窗口控制；空白处可拖动，双击切换最大化。
              </p>
            </article>
            <article>
              <strong>左侧活动栏</strong>
              <p>切换项目文件、搜索、Git、资源、测试、构建、能力和设置。</p>
            </article>
            <article>
              <strong>Scene 大纲与项目文件</strong>
              <p>上方管理当前 Scene 对象层级；下方树是磁盘上的权威项目文件。</p>
            </article>
            <article>
              <strong>中央文档</strong>
              <p>
                Scene、Game、代码、Prefab、材质、Diff 和报告分别以标签页打开。
              </p>
            </article>
            <article>
              <strong>右侧 Inspector / Copilot</strong>
              <p>
                Inspector 编辑当前选择；Copilot 让 Codex 读取同一项目、调用
                Engine MCP 并提交 ChangeSet。
              </p>
            </article>
            <article>
              <strong>底部诊断与状态栏</strong>
              <p>
                查看 Console、Problems、Tests、Profiler、Event
                Timeline、运行状态与后台任务。
              </p>
            </article>
          </div>
        </div>
      );
    }
    if (activeTab?.kind === 'diff') {
      const resource=resourceDiffs[activeTab.path];
      if(resource)return <ChangeSetResourceReview key={`${resource.id}:${resource.proposalHash}:${resource.path}`} review={resource}/>;
      const diff = diffs[activeTab.path];
      if (diff) {
        const file = workspace.files.find(
          (candidate) => candidate.path === diff.path,
        );
        return (
          <DiffEditor
            {...diff}
            preferences={diffReviewPreferences}
            disabled={busy}
            actions={diffReviewActions(activeTab.path, diff)}
            onOpenFile={file ? () => void openFile(file) : undefined}
            onPreferencesChange={setDiffReviewPreferences}
          />
        );
      }
      const restoreError = diffRestoreErrors[activeTab.path];
      return (
        <div className="diff-loading" data-error={Boolean(restoreError)}>
          {restoreError ? <CircleAlert /> : <RotateCcw />}
          <strong>{restoreError ? '无法读取 Diff' : '正在读取 Diff'}</strong>
          <span>
            {restoreError ?? '正在重新读取项目版本与 ChangeSet 快照…'}
          </span>
          {restoreError && (
            <button onClick={() => setDiffReadAttempt(value => value + 1)}>
              重新读取
            </button>
          )}
          <button onClick={() => closeDocument(activeTab.path)}>
            关闭此标签
          </button>
        </div>
      );
    }
    if (activeTab?.kind === 'build-report') {
      return (
        <div className="build-report-editor">
          <header>
            <Wrench />
            <div>
              <h2>{activeTab.title}</h2>
              <p>由 Studio 构建服务生成的只读机器报告。</p>
            </div>
          </header>
          <pre>
            {JSON.stringify(buildReports[activeTab.path] ?? {}, null, 2)}
          </pre>
        </div>
      );
    }
    if (activeTab?.kind === 'game') {
      // Stable across the RuntimeView Tick subscription; diagnostic rows update only on their own state.
      const openDiagnosticResource = (path: string) => { const file = workspace.files.find(f => f.path === path); if (file) void openFile(file); else onError(`项目中找不到资源：${path}`); };
      const diagnosticPanel = (<PlayerDiagnosticPanel key={workspace.root} projectRoot={workspace.root} frameUploadCache={frameUploadCache} onOpenAnimationSource={openAnimationUploadResource} onOpenFrameImageResource={openFrameImageResource} controllerUploadCache={controllerUploadCache} onOpenControllerUploadSource={openControllerUploadResource} staticUploadCache={staticUploadCache} meshUploadCache={meshUploadCache} onOpenMeshUploadSource={async(target,isCurrent)=>{
            if(!isCurrent())return;
            if(target.kind==='resource'){await openStaticUploadResource(target,isCurrent);return;}
            const file=workspace.files.find(f=>f.path===target.source.path);
            if(!file)throw Error('PLAYER_MESH_UPLOAD_SOURCE_MISSING: 项目中找不到来源文件。');
            await openFile(file,{target,isCurrent});
          }} onOpenResource={openDiagnosticResource} onOpenStaticUploadSource={openStaticUploadResource} onOpenUploadSource={async (target, isCurrent) => {
            if (!isCurrent()) return;
            const file = workspace.files.find(f => f.path === target.source.path);
            if (!file) throw Error('PLAYER_UPLOAD_SOURCE_MISSING: 项目中找不到来源文件。');
            await openFile(file, { target, isCurrent });
          }} />);
      if (nativePreview.status && nativePreview.status.status !== 'idle' && !['running','paused','failed'].includes(runtimeLifecycle.status)) {
        const preview = nativePreview.status;
        const labels = {idle:'尚未运行',preparing:'正在准备游戏',running:'运行中',paused:'已暂停',stopping:'正在停止',stopped:'已停止',failed:'运行失败'};
        return <div className="game-runtime-editor" data-native-preview={preview.status}>
          <header><Play /><div><h2>Game Runtime</h2><p>游戏在独立原生窗口中运行。Scene 编辑状态保持不变。</p></div>
            <span data-status={preview.status}>{labels[preview.status]}</span></header>
          <div className="runtime-summary-grid"><article><div className="runtime-summary-content"><small>Tick</small><strong>{preview.tick}</strong></div></article>
            <article><div className="runtime-summary-content"><small>会话</small><strong>{labels[preview.status]}</strong></div></article>
            <article><div className="runtime-summary-content"><small>游戏画质</small><strong>{preview.renderQuality ? ({low:'低',medium:'中',high:'高'}[preview.renderQuality]) : '待确认'}</strong></div></article></div>
          <NativePreviewProblems preview={preview} open={openDiagnostic}/>
          <div className="runtime-document-details">{diagnosticPanel}</div>
        </div>;
      }
      return <WorkbenchRuntimeView store={runtimeStore}>{(runtime) => {
      const runtimeProjection = runtimeGameProjection(
        runtime,
        activeSceneProjection,
      );
      const runtimeInputIdentity = `${workspace.root}:${runtime.sessionId}:${runtime.generation}`;
      const observation = runtime.latestObservation;
      return (
        <div className="game-runtime-editor" data-preview-expanded={runtimePreviewExpanded}>
          <header>
            <Play />
            <div>
              <h2>Game Runtime</h2>
              <p>
                Scene 设计状态保持不变；这里显示沙箱 TypeScript
                运行产生的提交快照和可用诊断；功能调试入口位于底部工具。
              </p>
            </div>
            <span data-status={runtime.status}>
              {runtime.status}
            </span>
            <button
              className="runtime-preview-toggle"
              aria-pressed={runtimePreviewExpanded}
              aria-controls="runtime-document-details"
              onClick={() => setRuntimePreviewExpanded((expanded) => !expanded)}
            >
              {runtimePreviewExpanded ? <Minimize2 /> : <Maximize2 />}
              {runtimePreviewExpanded ? '恢复布局' : '展开预览'}
            </button>
          </header>
          {runtimeProjection ? (
            <EngineViewport
              snapshot={runtimeProjection}
              inputPresentationRevision={runtime.nativeInput?.applied ? `${runtime.nativeInput.id}:${runtime.nativeInput.applied}` : undefined}
              projectRoot={workspace.root}
              mode="game"
              nativeUi={runtime.backend === 'game-runtime' &&
                (runtime.status === 'running' || runtime.status === 'paused')
                ? { projectRoot: workspace.root,
                    identity: `${workspace.root}:${runtime.sessionId}:${runtime.generation}`,
                    onError }
                : undefined}
              showGrid={false}
              assetSources={assetPreviews}
              onRefreshResources={refreshViewportResources}
              onInput={(input) => {
                const ownsInput = () => {
                  const current = runtimeStore.getLifecycle();
                  return current.sessionId === runtime.sessionId &&
                    current.generation === runtime.generation &&
                    (current.status === 'running' || current.status === 'paused');
                };
                if (
                  !ownsInput() ||
                  runtime.status !== 'running' &&
                  runtime.status !== 'paused'
                )
                  return;
                const raw =
                  input.action.startsWith('keyboard:') ||
                  input.action.startsWith('pointer:');
                const binding = input.action.split(':').at(-1) ?? input.action;
                const action = raw
                  ? (workspace.inputActions?.find((candidate) =>
                      candidate.bindings.includes(binding),
                    )?.id ?? `input:${input.action.replace(':', '/')}`)
                  : input.action;
                void window.aiGameStudio.workspace
                  .runtimeInput({
                    action,
                    value: input.value,
                    source: input.source,
                  }, runtime.sessionId && runtime.generation !== undefined ? {
                    projectRoot: workspace.root,
                    sessionId: runtime.sessionId,
                    generation: runtime.generation,
                  } : undefined)
                  .then((result) => {
                    if (result.ok || !ownsInput()) return;
                    const message = `${result.error.code}: ${result.error.message}`;
                    setRuntimeInputFailure({ identity: runtimeInputIdentity, message });
                    onError(message);
                    appendConsole(`[error] ${message}`);
                    setBottomPanel('problems');
                    setBottomHeight((current) => Math.max(110, current));
                  })
                  .catch((reason: unknown) => {
                    if (!ownsInput()) return;
                    const message = `运行时输入失败：${String(reason)}`;
                    setRuntimeInputFailure({ identity: runtimeInputIdentity, message });
                    onError(message);
                    appendConsole(`[error] ${message}`);
                    setBottomPanel('problems');
                    setBottomHeight((current) => Math.max(110, current));
                  });
              }}
            />
          ) : (
            <div className="engine-viewport-unavailable">
              尚无运行画面，请运行项目或查看下方诊断。
            </div>
          )}
          <div id="runtime-document-details" className="runtime-document-details" hidden={runtimePreviewExpanded}>
          <div className="runtime-summary-grid">
            <article>
              <div className="runtime-summary-content">
                <small>Tick</small>
                <strong>{runtime.tick}</strong>
              </div>
            </article>
            <article>
              <div className="runtime-summary-content">
                <small>权威状态哈希</small>
                <code>{runtime.stateHash?.slice(0, 16) ?? '—'}</code>
              </div>
            </article>
            <article>
              <div className="runtime-summary-content">
                <small>脚本内存</small>
                <strong>
                  {runtime.memoryUsedBytes
                    ? `${(runtime.memoryUsedBytes / 1024).toFixed(1)} KiB`
                    : '—'}
                </strong>
              </div>
            </article>
            <article>
              <div className="runtime-summary-content">
                <small>Events</small>
                <strong>{runtime.events ?? 0}</strong>
              </div>
            </article>
          </div>
          <section
            className="runtime-observation-card"
            data-has-observation={Boolean(observation)}
          >
            <header>
              <Eye />
              <div>
                <strong>运行观察</strong>
                <span>可寻址画面、资源、UI 与音频证据，不依赖屏幕坐标。</span>
              </div>
              <button
                disabled={busy || !runtimeProjection}
                onClick={() =>
                  void guarded(async () => {
                    await execute('runtime.capture_frame', {
                      checkpointId: `manual-tick-${runtime.tick}`,
                    });
                  })
                }
              >
                捕获当前帧
              </button>
            </header>
            <WorkbenchObservationDetails observation={observation}
              preview={observation ? assetPreviews[observation.frameArtifact.path] : undefined} />
          </section>
          {diagnosticPanel}
          <WorkbenchRuntimeDebug pausedAt={runtime.pausedAt}
            watches={runtime.watches} systemTrace={runtime.systemTrace} />
          </div>
        </div>
      );
      }}</WorkbenchRuntimeView>;
    }
    if (!activeTab) {
      return (
        <div className="empty-document-editor">
          <FileCode2 />
          <strong>没有打开的编辑器</strong>
          <span>从左侧项目文件中打开 Scene、脚本或资源。</span>
        </div>
      );
    }
    if (staticResourceDocument?.projectRoot === workspace.root && ('resolved' in staticResourceDocument ? staticResourceDocument.resolved.path : staticResourceDocument.target.resource.path) === activeTab.path) {
      return <StaticResourceView key={staticResourceDocument.contentSha256 + ':' + activeTab.path} document={staticResourceDocument} />;
    }
    if (staticResourcePaths.has(activeTab.path)) {
      return <section className="static-resource-view"><p>此资源的校验预览已释放。请返回诊断记录重新校验打开。</p></section>;
    }
    if (activeTab.kind === 'overview') {
      return (
        <div className="overview-editor">
          <Sparkles />
          <h1>{project.manifest.name}</h1>
          <p>
            这是项目概览，不是地图编辑器。文件、Scene、代码、Prefab、Diff
            和构建报告都会在中央以独立文档打开。
          </p>
          <div className="overview-grid">
            <button onClick={() => setActivity('explorer')}>
              <FolderOpen />
              <strong>项目文件</strong>
              <span>浏览磁盘上的权威文件</span>
            </button>
            <button
              onClick={() => {
                setActivity('explorer');
                const file = workspace.files.find(
                  (candidate) => candidate.path === workspace.entryScene,
                );
                if (file) void openFile(file);
              }}
            >
              <Layers3 />
              <strong>Scene</strong>
              <span>设计对象与空间组合</span>
            </button>
            <button onClick={() => setRightPanel('copilot')}>
              <Bot />
              <strong>Copilot</strong>
              <span>让 Codex 读取同一项目并提出 ChangeSet</span>
            </button>
            <button onClick={() => setActivity('build')}>
              <Wrench />
              <strong>构建与发布</strong>
              <span>生成独立玩家包</span>
            </button>
          </div>
        </div>
      );
    }
    if (
      activeTab.kind === 'scene-2d' ||
      activeTab.kind === 'scene-3d' ||
      activeTab.kind === 'ui'
    ) {
      const threeDimensional = activeTab.kind === 'scene-3d';
      const engineFrame = nativeSceneFrame;
      const targets = selectedEntityIds.map(gizmoTarget);
      const hasTransforms = targets.length > 0 && targets.every(Boolean);
      const showZAxis = hasTransforms ? targets.every(target => target?.space === '3d') : threeDimensional;
      const object = activeSceneDocument?.space === 'mixed' && selectedEntityIds.length === 1
        ? sceneObjectsById.get(selectedEntityIds[0]) : undefined;
      const transformChoices = object?.components.filter(component => sceneTransformSpace(component.type));
      const viewportPreview = engineFrame ? sceneResourceContext : scenePreview;
      return (
        <div
          className={`scene-editor ${threeDimensional ? 'scene-editor-3d' : ''}`}
        >
          <div className="scene-toolbar">
            {(['select', 'move', 'rotate', 'scale'] as const).map((tool) => (
              <button
                key={tool}
                className={sceneTool === tool ? 'active' : ''}
                data-shortcut={
                  { select: 'Q', move: 'W', rotate: 'E', scale: 'R' }[tool]
                }
                aria-keyshortcuts={
                  { select: 'Q', move: 'W', rotate: 'E', scale: 'R' }[tool]
                }
                title={`${
                  tool === 'select'
                    ? '选择'
                    : tool === 'move'
                      ? '移动'
                      : tool === 'rotate'
                        ? '旋转'
                        : '缩放'
                } (${{ select: 'Q', move: 'W', rotate: 'E', scale: 'R' }[tool]})`}
                onClick={() => {
                  setSceneTransformPreview(null);
                  setSceneTool(tool);
                }}
                disabled={sceneTransformCommitCount > 0 || activeTab.kind === 'ui' && tool === 'rotate'}
              >
                {tool === 'select'
                  ? '选择'
                  : tool === 'move'
                    ? '移动'
                    : tool === 'rotate'
                      ? '旋转'
                      : '缩放'}
              </button>
            ))}
            <button onClick={addSceneObject}>+ 对象</button>
            <button onClick={instantiatePrefab}>Prefab</button>
            {object && transformChoices && transformChoices.length > 1 && transformChoices.map(component => (
              <button key={component.id} aria-pressed={targets[0]?.componentId === component.id}
                className={targets[0]?.componentId === component.id ? 'active' : ''}
                disabled={sceneTransformCommitCount > 0}
                onClick={() => {
                  setSceneTransformPreview(null);
                  setGizmoChoice({ root: workspace.root, scene: activeTab.path, objectId: object.id, componentId: component.id });
                }}>
                {sceneTransformSpace(component.type)?.toUpperCase()} 变换
              </button>
            ))}
            {threeDimensional && <>
              <button aria-pressed={!engineFrame} className={!engineFrame ? 'active' : ''} onClick={() => setSceneRenderMode('edit')}>编辑视图</button>
              <button aria-pressed={engineFrame} className={engineFrame ? 'active' : ''} disabled={sceneTransformCommitCount > 0 || (!sceneResourceContext.data || sceneResourceRenderSelection(sceneResourceContext.data)?.version !== 'native-scene-render/1')} onClick={() => { setSceneTransformPreview(null); setSceneTool('select'); setSceneRenderMode('engine'); }}>引擎画面</button>
            </>}
            {selectedEntityIds.length > 1 && (
              <small>{selectedEntityIds.length} 个对象已多选</small>
            )}
            {sceneTransformCommitCount > 0 && (
              <small className="scene-transform-status">保存变换…</small>
            )}
            <span />{' '}
            <small>
              {activeSceneDocument?.space?.toUpperCase()} · 文件即权威状态
            </small>
            <button
              onClick={() => documentSession.activateDocument('studio://help')}
            >
              帮助
            </button>
          </div>
          <div
            className="scene-canvas"
            data-scene-tool={sceneTool}
            data-projection="render.snapshot"
            data-socket-preview={socketPreview.status}
            data-scene-resource-context={sceneResourceContext.status}
            data-transform-preview={
              sceneTransformPreview?.scenePath === activeTab.path
                ? 'previewing'
                : 'idle'
            }
          >
            {(viewportPreview.status === 'loading' ||
              viewportPreview.status === 'error') && (
              <div
                className="scene-socket-status"
                role={viewportPreview.status === 'error' ? 'alert' : 'status'}
              >
                <span>
                  {viewportPreview.status === 'loading'
                    ? '正在加载场景预览…'
                    : viewportPreview.error}
                </span>
                {viewportPreview.status === 'error' && (
                  <button type="button" onClick={refreshViewportResources}>
                    刷新场景预览
                  </button>
                )}
              </div>
            )}
            {engineFrame && <SceneRenderPreview key={activeTab.path} projectRoot={workspace.root} path={activeTab.path} sourceHash={sceneResourceContext.status==='ready' ? sceneResourceContext.data?.source.rawSha256 : undefined} contextError={sceneResourceContext.status==='error' ? sceneResourceContext.error : undefined} scene={activeSceneDocument} tool={sceneTool} onTransformCommit={(edit,hash)=>queueSceneTransformCommit(activeTab.path,edit.objectId,edit.tool,edit.delta,hash)} selectedObjectIds={selectedEntityIds} selectableObjectIds={activeSceneDocument?.objects.map(object => object.id) ?? []} onPick={selectEntity} />}
            {!engineFrame && activeSceneProjection && (
              <EngineViewport
                key={activeTab.path}
                snapshot={activeSceneProjection}
                projectRoot={workspace.root}
                mode="scene"
                sceneTexturePreview
                assetSources={assetPreviews}
                onRefreshResources={refreshViewportResources}
                selectedObjectIds={selectedEntityIds}
                onPick={selectEntity}
                onTransformPreview={
                  sceneTool !== 'select'
                    ? (objectId, delta) => {
                        const target = gizmoTarget(objectId);
                        setSceneTransformPreview(
                          delta && target
                            ? {
                                scenePath: activeTab.path,
                                objectId,
                                componentId: target.componentId,
                                tool: sceneTool,
                                delta: sceneTransformDeltaFromPointer(
                                  sceneTool,
                                  target.space,
                                  delta,
                                ),
                              }
                            : null,
                        );
                      }
                    : undefined
                }
                onTransformDelta={
                  sceneTool !== 'select'
                    ? (objectId, delta) => {
                        const target = gizmoTarget(objectId);
                        if (!target) return;
                        const tool = sceneTool;
                        const semanticDelta = sceneTransformDeltaFromPointer(
                          tool,
                          target.space,
                          delta,
                        );
                        setSceneTransformPreview(null);
                        setSceneDocuments((current) => {
                          const source = current[activeTab.path];
                          if (!source) return current;
                          return {
                            ...current,
                            [activeTab.path]: applySceneTransformPreview(
                              source,
                              {
                                scenePath: activeTab.path,
                                objectId,
                                componentId: target.componentId,
                                tool,
                                delta: semanticDelta,
                              },
                            ),
                          };
                        });
                        return queueSceneTransformCommit(
                          activeTab.path,
                          objectId,
                          tool,
                          semanticDelta,
                          undefined,
                          target.componentId,
                        );
                      }
                    : undefined
                }
              />
            )}
            {!engineFrame && <div className="scene-controls-hint">
              左键选择 · 拖动变换 · 中/右键或 Space+左键平移 · 滚轮缩放 ·
              Q/W/E/R 切换工具
            </div>}
            {!engineFrame && <div className="scene-axis">
              {showZAxis ? 'X · Y · Z' : 'X · Y'}
            </div>}
            {!engineFrame && <div className="scene-empty-hint">
              {activeWorld?.entities.length
                ? `${activeWorld.name} · ${activeWorld.entities.length} objects`
                : '空 Scene · 使用“+ 对象”开始搭建'}
            </div>}
            {!engineFrame && sceneTool !== 'select' && hasTransforms && (
              <div className="scene-gizmo" data-tool={sceneTool}>
                <strong>{sceneTool.toUpperCase()} Gizmo</strong>
                {(
                  ['x', 'y', ...(showZAxis ? ['z'] : [])] as Array<
                    'x' | 'y' | 'z'
                  >
                ).map((axis) => (
                  <span key={axis} data-axis={axis}>
                    <button onClick={() => applySceneGizmo(axis, -1)}>
                      −{axis.toUpperCase()}
                    </button>
                    <button onClick={() => applySceneGizmo(axis, 1)}>
                      +{axis.toUpperCase()}
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      );
    }
    if (activeTab.kind === 'model' && activeBuffer) {
      return (
        <ModelEditor
          key={activeTab.path}
          activePart={controlPart}
          recipe={activeModel}
          animationPaths={workspace.files.filter(file => file.path.endsWith('.animation.json')).map(file => file.path)}
          path={activeTab.path}
          source={activeBuffer.source}
          imported={activeImport}
          onImportedPreview={(model) => {
            if (
              documentSession.getSnapshot().buffers[activeTab.path]
                ?.baseHash === model.descriptorHash
            )
              setImportedPreview({ path: activeTab.path, model });
          }}
          assets={workspace.assets}
          dirty={activeBuffer.source !== activeBuffer.savedSource}
          disabled={busy}
          selectedPartId={activeModelSelection.at(-1) ?? null}
          selectedPartIds={activeModelSelection}
          controlSelection={activeControlSelection}
          onControlSelect={selectControl}
          pathSelection={activeTab ? sweepPathSelections[activeTab.path] : null}
          onPathSelect={selectSweepPath}
          onSelectParts={(ids) =>
            setModelSelections((current) => ({
              ...current,
              [activeTab.path]: ids,
            }))
          }
          onTransform={async (operations, expectedSource) => {
            if (
              documentSession.getSnapshot().buffers[activeTab.path]?.source !==
              expectedSource
            ) {
              setModelError('模型已在拖动期间改变，未提交陈旧变换。');
              return false;
            }
            return editModel('edit', operations);
          }}
          onSelectPart={(id) =>
            setModelSelections((current) => ({
              ...current,
              [activeTab.path]: id ? [id] : [],
            }))
          }
          editing={modelBusy}
          editError={modelError}
          canUndo={modelHistory[activeTab.path]?.canUndo ?? false}
          canRedo={modelHistory[activeTab.path]?.canRedo ?? false}
          onUndo={() => void editModel('undo')}
          onRedo={() => void editModel('redo')}
          onCancelEdit={() => modelClient.current?.dispose()}
          onSave={() => void saveActive()}
          onDelete={() => void fileAction('trash', activeTab.path)}
          onDuplicate={() => void duplicateModel()}
          onReimport={
            activeImport
              ? () => {
                  if (
                    !activeBuffer ||
                    !activeImportSummary ||
                    activeImportSummary.descriptorHash !==
                      activeImport.descriptorHash ||
                    activeBuffer.source !== activeBuffer.savedSource
                  )
                    return;
                  const descriptor = JSON.parse(activeBuffer.source);
                  setModelReimportTarget({
                    importId: activeImport.importId,
                    modelId: activeImportSummary.modelId,
                    resourceId: activeImport.resourceId,
                    expectedDescriptorHash: activeImport.descriptorHash,
                    settings: descriptor.settings,
                  });
                  setModelImportOpen(true);
                }
              : undefined
          }
          onDiagnostics={(diagnostics) =>
            setEditorDiagnostics((current) => ({
              ...current,
              [activeTab.path]: diagnostics,
            }))
          }
          externalConflict={activeBuffer.externalConflict}
          onReload={() => {
            if (!window.confirm('放弃此模型的未保存修改并重新载入磁盘版本？'))
              return;
            const path = activeTab.path;
            const expected = activeBuffer;
            const generation = documentSession.generation(path);
            void guarded(async () => {
              const saved = unwrap(
                await window.aiGameStudio.workspace.readText(path),
              );
              if (
                documentSession.generation(path) !== generation ||
                !sameEditorRevision(
                  documentSession.getSnapshot().buffers[path],
                  expected,
                )
              )
                throw new Error(
                  '重载期间文档已关闭或发生新修改；已保留当前内容，请重新确认重载。',
                );
              modelClient.current?.close(path);
              setModelHistory((current) => ({
                ...current,
                [path]: { canUndo: false, canRedo: false },
              }));
              documentSession.updateBuffers((current) => {
                if (
                  documentSession.generation(path) !== generation ||
                  !sameEditorRevision(current[path], expected)
                )
                  return current;
                return {
                  ...current,
                  [path]: {
                    source: saved.source,
                    savedSource: saved.source,
                    baseHash: saved.hash,
                  },
                };
              });
            });
          }}
          onChange={(source) =>
            documentSession.updateBuffers((current) => ({
              ...current,
              [activeTab.path]: { ...current[activeTab.path], source },
            }))
          }
        />
      );
    }
    if (activeTab.kind === 'resource') {
      const dependencies = resourceDependencies[activeTab.path];
      const preview = assetPreviews[activeTab.path];
      return (
        <div className="resource-editor">
          <header>
            <Image />
            <div>
              <h2>{activeTab.title}</h2>
              <code>{activeTab.path}</code>
            </div>
            <button onClick={configureActiveResource}>导入设置</button>
            <button onClick={reimportActiveResource}>重新导入</button>
          </header>
          {preview?.startsWith('data:audio/') ? (
            <section className="resource-preview resource-audition" aria-label={`试听 ${activeTab.title}`}>
              <AudioPreviewControls key={activeTab.path} source={preview} />
            </section>
          ) : (
            <div className="resource-preview">
              {preview ? (
                /* oxlint-disable-next-line next/no-img-element */ <img src={preview} alt={activeTab.title} />
              ) : <Image />}
            </div>
          )}
          <section className="resource-dependencies">
            <strong>依赖</strong>
            <p>
              被引用：
              {resourcePathsLabel(dependencies, 'referencedBy')}
            </p>
            <p>
              引用：
              {resourcePathsLabel(dependencies, 'references')}
            </p>
          </section>
        </div>
      );
    }
    if (
      activeTab.kind === 'material' &&
      activeBuffer &&
      activeTab.path.startsWith('assets/materials/') &&
      activeTab.path.endsWith('.material.json')
    ) {
      return (
        <MaterialEditor
          key={activeTab.path}
          path={activeTab.path}
          source={activeBuffer.source}
          assets={workspace.assets}
          modelPaths={workspace.files
            .filter((file) => file.path.endsWith('.model.json'))
            .map((file) => file.path)}
          canUndo={materialHistoryAvailable(activeBuffer).undo}
          canRedo={materialHistoryAvailable(activeBuffer).redo}
          historyTruncated={activeBuffer.materialHistory?.truncated ?? false}
          onUndo={() => replayActiveMaterial('undo')}
          onRedo={() => replayActiveMaterial('redo')}
          onGenerate={(name, channel) => {
            if (
              assetJobDraft.prompt.trim() &&
              !window.confirm(
                '资源生成面板已有未提交的描述。用这份材质贴图草稿替换吗？',
              )
            )
              return;
            const route = assetRoutes.image;
            setAssetJobDraft({
              ...materialGenerationRequest(activeTab.path, name, channel),
              providerId: route?.providerId ?? '',
              credentialRef: route?.credentialRef ?? '',
              modelId: route?.modelId ?? '',
              parameters: {},
              variants: 1,
            });
            setAssetJobManualModel(false);
            setActivity('assets');
            setAssetJobView('all');
            void refreshAssetJobs();
          }}
          dirty={activeBuffer.source !== activeBuffer.savedSource}
          disabled={busy}
          conflict={!!activeBuffer.externalConflict}
          onChange={(source) =>
            documentSession.updateBuffers((current) => ({
              ...current,
              [activeTab.path]: editMaterialDraft(
                current[activeTab.path],
                source,
              ),
            }))
          }
          onSave={() => void saveActive()}
          onDelete={() => void fileAction('trash', activeTab.path)}
          onReload={() =>
            void guarded(async () => {
              const value = unwrap(
                await window.aiGameStudio.workspace.readText(activeTab.path),
              );
              documentSession.updateBuffers((current) => ({
                ...current,
                [activeTab.path]: {
                  source: value.source,
                  savedSource: value.source,
                  baseHash: value.hash,
                },
              }));
            })
          }
        />
      );
    }
    if (activeTab.kind === 'material' && activeBuffer) {
      const color = stringValue(
        activeMaterial?.baseColor ?? activeMaterial?.color,
        '#65d3e2',
      );
      const texture = stringValue(activeMaterial?.texture);
      return (
        <div className="specialized-editor material-editor">
          <aside>
            <header>
              <Sparkles />
              <div>
                <strong>材质预览</strong>
                <small>基础颜色与纹理 · 高级材质图在本版本不可用</small>
              </div>
            </header>
            <div className="material-preview-stage">
              <div
                className="material-preview-orb"
                style={
                  {
                    '--material-color': color,
                    backgroundImage:
                      texture && assetPreviews[texture]
                        ? `url(${assetPreviews[texture]})`
                        : undefined,
                  } as CSSProperties
                }
              />
            </div>
            {activeMaterial ? (
              <div className="material-fields">
                <label>
                  基础颜色
                  <input
                    type="color"
                    value={/^#[0-9a-f]{6}$/iu.test(color) ? color : '#65d3e2'}
                    onChange={(event) =>
                      updateStructuredDocument({
                        baseColor: event.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  纹理资源路径
                  <input
                    value={texture}
                    placeholder="assets/imported/texture.png"
                    onChange={(event) =>
                      updateStructuredDocument({ texture: event.target.value })
                    }
                  />
                </label>
                <label>
                  粗糙度
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={Number(activeMaterial.roughness ?? 0.65)}
                    onChange={(event) =>
                      updateStructuredDocument({
                        roughness: event.target.valueAsNumber,
                      })
                    }
                  />
                </label>
              </div>
            ) : (
              <p>修复 JSON 后显示材质控件。</p>
            )}
          </aside>
          <section>
            <SourceEditor
              path={activeTab.path}
              source={activeBuffer.source}
              dirty={activeBuffer.source !== activeBuffer.savedSource}
              disabled={busy}
              onSave={() => void saveActive()}
              onDelete={() => void fileAction('trash', activeTab.path)}
              onChange={(source) =>
                documentSession.updateBuffers((current) => ({
                  ...current,
                  [activeTab.path]: { ...activeBuffer, source },
                }))
              }
              onDiagnostics={(diagnostics) =>
                setEditorDiagnostics((current) => ({
                  ...current,
                  [activeTab.path]: diagnostics,
                }))
              }
            />
          </section>
        </div>
      );
    }
    if (activeTab.kind === 'animation' && activeBuffer) {
      let timeline: ReturnType<typeof animationTimelineView> = null;
      let timelineError = '';
      try {
        timeline = animationTimelineView(activeAnimation, animationClipId);
      } catch (error) {
        timelineError = error instanceof Error ? error.message : String(error);
      }
      const duration = Math.max(
        0.001,
        Number(timeline?.duration ?? activeAnimation?.duration ?? 1),
      );
      const tracks: Array<Record<string, unknown>> =
        timeline?.tracks ??
        (Array.isArray(activeAnimation?.tracks)
          ? (activeAnimation.tracks as Array<Record<string, unknown>>)
          : []);
      return (
        <div className="specialized-editor animation-editor">
          <aside>
            <header>
              <Play />
              <div>
                <strong>Animation Timeline</strong>
                <small>
                  {duration.toFixed(2)} s ·{' '}
                  {timeline?.totalTracks ?? tracks.length} tracks
                </small>
              </div>
            </header>
            {timeline && (
              <label className="animation-scrubber">
                <span>片段</span>
                <select
                  aria-label="时间轴动画片段"
                  value={timeline.clipId}
                  disabled={timeline.clips.length === 0}
                  onChange={(event) => {
                    setAnimationClipId(event.target.value);
                    setAnimationPlayhead(0);
                  }}
                >
                  {timeline.clips.length === 0 && (
                    <option value="">没有片段</option>
                  )}
                  {timeline.clips.map((id) => (
                    <option key={id} value={id}>
                      {id}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {timelineError && <p role="alert">{timelineError}</p>}
            {timeline?.truncated && (
              <p>
                当前显示前 256 条轨道及每轨前 1000
                个关键帧；完整内容可查看源文件。
              </p>
            )}
            <label className="animation-scrubber">
              <span>时间 {animationPlayhead.toFixed(2)} s</span>
              <input
                type="range"
                min="0"
                max={duration}
                step={
                  timeline
                    ? 1 / Number(activeAnimation?.ticksPerSecond)
                    : Math.max(0.001, duration / 240)
                }
                value={Math.min(animationPlayhead, duration)}
                onChange={(event) =>
                  setAnimationPlayhead(event.target.valueAsNumber)
                }
              />
            </label>
            <div className="animation-tracks">
              {tracks.map((track, trackIndex) => {
                const keyframes = Array.isArray(track.keyframes)
                  ? (track.keyframes as Array<Record<string, unknown>>)
                  : [];
                return (
                  <div
                    className="animation-track"
                    key={stringValue(
                      track.id,
                      `${stringValue(track.target, 'track')}:${trackIndex}`,
                    )}
                  >
                    <strong>
                      {stringValue(track.target, 'object')} ·{' '}
                      {stringValue(track.property, 'value')}
                    </strong>
                    <div>
                      <span
                        className="animation-playhead"
                        aria-hidden="true"
                        style={{
                          left: `${Math.min(100, Math.max(0, (animationPlayhead / duration) * 100))}%`,
                        }}
                      />
                      {keyframes.map((keyframe, keyIndex) => {
                        const time = Number(keyframe.time ?? 0);
                        return (
                          <button
                            aria-label={`关键帧 T=${time} 秒`}
                            key={stringValue(
                              keyframe.id,
                              `${time}:${keyIndex}`,
                            )}
                            title={`T=${time}s · ${JSON.stringify(keyframe.value)}`}
                            style={{
                              left: `${Math.max(0, Math.min(100, (time / duration) * 100))}%`,
                            }}
                            onClick={() => {
                              setAnimationKeyEditing(true);
                              setAnimationPlayhead(time);
                              setAnimationKeySelection({
                                trackId: String(track.id),
                                keyId: String(keyframe.id),
                              });
                            }}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              {tracks.length === 0 && (
                <p>
                  {timeline
                    ? '当前片段没有轨道。'
                    : '在 JSON 中添加 tracks/keyframes 后显示时间轴。'}
                </p>
              )}
            </div>
          </aside>
          <section>
            <details
              className="animation-key-details"
              open={animationKeyEditing}
              onToggle={(event) =>
                setAnimationKeyEditing(event.currentTarget.open)
              }
            >
              <summary>关键帧编辑</summary>
              {timeline && (
                <AnimationKeyEditor
                  key={activeTab.path}
                  path={activeTab.path}
                  sourceText={activeBuffer.savedSource}
                  sourceHash={activeBuffer.baseHash}
                  clipId={timeline.clipId}
                  tick={
                    animationPlayhead * Number(activeAnimation?.ticksPerSecond)
                  }
                  selection={animationKeySelection}
                  onSelect={setAnimationKeySelection}
                  disabled={
                    busy || activeBuffer.source !== activeBuffer.savedSource
                  }
                  onChanged={async () => {
                    const path = activeTab.path;
                    const value = unwrap(
                      await window.aiGameStudio.workspace.readText(path),
                    );
                    documentSession.updateBuffers((current) =>
                      current[path]?.source !== current[path]?.savedSource
                        ? current
                        : {
                            ...current,
                            [path]: {
                              source: value.source,
                              savedSource: value.source,
                              baseHash: value.hash,
                            },
                          },
                    );
                  }}
                />
              )}
            </details>
            <details className="animation-key-details">
              <summary>动画压缩与误差</summary>
              <AnimationCompressionEditor
                path={activeTab.path}
                sourceHash={activeBuffer.baseHash}
                disabled={
                  busy ||
                  activeBuffer.source !== activeBuffer.savedSource ||
                  !!activeBuffer.externalConflict
                }
                onChanged={async () => {
                  const path = activeTab.path;
                  const value = unwrap(
                    await window.aiGameStudio.workspace.readText(path),
                  );
                  documentSession.updateBuffers((current) =>
                    current[path]?.source !== current[path]?.savedSource
                      ? current
                      : {
                          ...current,
                          [path]: {
                            source: value.source,
                            savedSource: value.source,
                            baseHash: value.hash,
                          },
                        },
                  );
                }}
              />
            </details>
            <details className="animation-key-details">
              <summary>变形目标与动画</summary>
              <AnimationMorphEditor
                path={activeTab.path}
                sourceText={activeBuffer.savedSource}
                sourceHash={activeBuffer.baseHash}
                files={workspace.files.map((f) => f.path)}
                disabled={
                  busy ||
                  activeBuffer.source !== activeBuffer.savedSource ||
                  !!activeBuffer.externalConflict
                }
              />
            </details>
            <details className="animation-retarget-details">
              <summary>动作重定向</summary>
              <AnimationRetargetEditor
                path={activeTab.path}
                sourceText={activeBuffer.savedSource}
                sourceHash={activeBuffer.baseHash}
                files={workspace.files.map((f) => f.path)}
                disabled={
                  busy ||
                  activeBuffer.source !== activeBuffer.savedSource ||
                  !!activeBuffer.externalConflict
                }
              />
            </details>
            <details className="animation-retarget-details">
              <summary>表情重定向</summary>
              <AnimationMorphRetargetEditor
                path={activeTab.path}
                sourceHash={activeBuffer.baseHash}
                files={workspace.files.map((f) => f.path)}
                disabled={
                  busy ||
                  activeBuffer.source !== activeBuffer.savedSource ||
                  !!activeBuffer.externalConflict
                }
              />
            </details>
            <details className="animation-constraint-details">
              <summary>IK 与约束</summary>
              <AnimationConstraintEditor
                path={activeTab.path}
                sourceText={activeBuffer.savedSource}
                sourceHash={activeBuffer.baseHash}
                files={workspace.files.map((f) => f.path)}
                disabled={
                  busy ||
                  activeBuffer.source !== activeBuffer.savedSource ||
                  !!activeBuffer.externalConflict
                }
              />
            </details>
            <details className="animation-weight-details">
              <summary>蒙皮权重绘制</summary>
              <AnimationWeightEditor
                path={activeTab.path}
                sourceText={activeBuffer.savedSource}
                sourceHash={activeBuffer.baseHash}
                disabled={
                  busy || activeBuffer.source !== activeBuffer.savedSource
                }
                onChanged={async () => {
                  const path = activeTab.path;
                  const value = unwrap(
                    await window.aiGameStudio.workspace.readText(path),
                  );
                  documentSession.updateBuffers((current) =>
                    current[path]?.source !== current[path]?.savedSource
                      ? current
                      : {
                          ...current,
                          [path]: {
                            source: value.source,
                            savedSource: value.source,
                            baseHash: value.hash,
                          },
                        },
                  );
                }}
              />
            </details>
            <details className="animation-skeleton-details">
              <summary>骨架与绑定编辑</summary>
              <AnimationSkeletonEditor
                path={activeTab.path}
                sourceText={activeBuffer.savedSource}
                sourceHash={activeBuffer.baseHash}
                disabled={
                  busy || activeBuffer.source !== activeBuffer.savedSource
                }
                onChanged={async () => {
                  const path = activeTab.path;
                  const value = unwrap(
                    await window.aiGameStudio.workspace.readText(path),
                  );
                  documentSession.updateBuffers((current) =>
                    current[path]?.source !== current[path]?.savedSource
                      ? current
                      : {
                          ...current,
                          [path]: {
                            source: value.source,
                            savedSource: value.source,
                            baseHash: value.hash,
                          },
                        },
                  );
                }}
              />
            </details>
            {timeline && (
              <AnimationTimelinePose
                path={activeTab.path}
                sourceHash={activeBuffer.baseHash}
                clipId={timeline.clipId}
                time={Math.min(animationPlayhead, duration)}
                frequency={Number(activeAnimation?.ticksPerSecond)}
                duration={duration}
                dirty={activeBuffer.source !== activeBuffer.savedSource}
                onSeek={setAnimationPlayhead}
              />
            )}
            <SourceEditor
              path={activeTab.path}
              source={activeBuffer.source}
              dirty={activeBuffer.source !== activeBuffer.savedSource}
              disabled={busy}
              onSave={() => void saveActive()}
              onDelete={() => void fileAction('trash', activeTab.path)}
              onChange={(source) =>
                documentSession.updateBuffers((current) => ({
                  ...current,
                  [activeTab.path]: { ...activeBuffer, source },
                }))
              }
              onDiagnostics={(diagnostics) =>
                setEditorDiagnostics((current) => ({
                  ...current,
                  [activeTab.path]: diagnostics,
                }))
              }
            />
          </section>
        </div>
      );
    }
    if (activeTab.kind === 'prefab' && activeBuffer) {
      return (
        <div className="prefab-editor">
          <aside>
            <header>
              <Box />
              <div>
                <strong>{activePrefab?.name ?? activeTab.title}</strong>
                <small>Prefab 隔离编辑</small>
              </div>
            </header>
            {activePrefab?.objects.map((object) => (
              <button
                key={object.id}
                className={
                  selectedPrefabObjectId === object.id ? 'selected' : ''
                }
                onClick={() => setSelectedPrefabObjectId(object.id)}
              >
                <Box />
                <span>{object.name}</span>
                <small>{object.components.length} Components</small>
              </button>
            ))}
            {!activePrefab && <p>修复 JSON 后显示对象结构。</p>}
          </aside>
          <section>
            <SourceEditor
              path={activeTab.path}
              source={activeBuffer.source}
              dirty={activeBuffer.source !== activeBuffer.savedSource}
              disabled={busy}
              onSave={() => void saveActive()}
              onDelete={() => void fileAction('trash', activeTab.path)}
              onChange={(source) =>
                documentSession.updateBuffers((current) => ({
                  ...current,
                  [activeTab.path]: { ...activeBuffer, source },
                }))
              }
              onDiagnostics={(diagnostics) =>
                setEditorDiagnostics((current) => ({
                  ...current,
                  [activeTab.path]: diagnostics,
                }))
              }
              navigation={
                editorNavigation?.path === activeTab.path
                  ? editorNavigation
                  : undefined
              }
            />
          </section>
        </div>
      );
    }
    if (activeBuffer) {
      return (
        <div className="editor-with-conflict">
          {/^animations\/layers\/[a-z0-9][a-z0-9_-]*\.layers\.json$/.test(
            activeTab.path,
          ) && (
            <AnimationLayerEditor
              key={activeTab.path}
              path={activeTab.path}
              sourceText={activeBuffer.savedSource}
              sourceHash={activeBuffer.baseHash}
              files={workspace.files.map((f) => f.path)}
              disabled={
                busy ||
                activeBuffer.source !== activeBuffer.savedSource ||
                !!activeBuffer.externalConflict
              }
              onChanged={async () => {
                const path = activeTab.path;
                const value = unwrap(
                  await window.aiGameStudio.workspace.readText(path),
                );
                documentSession.updateBuffers((current) =>
                  current[path]?.source !== current[path]?.savedSource
                    ? current
                    : {
                        ...current,
                        [path]: {
                          source: value.source,
                          savedSource: value.source,
                          baseHash: value.hash,
                        },
                      },
                );
              }}
            />
          )}
          {/^animations\/machines\/[a-z0-9][a-z0-9_-]*\.machine\.json$/.test(
            activeTab.path,
          ) && (
            <AnimationMachineEditor
              key={activeTab.path}
              path={activeTab.path}
              sourceText={activeBuffer.savedSource}
              sourceHash={activeBuffer.baseHash}
              files={workspace.files.map((f) => f.path)}
              disabled={
                busy ||
                activeBuffer.source !== activeBuffer.savedSource ||
                !!activeBuffer.externalConflict
              }
              onChanged={async () => {
                const path = activeTab.path;
                const value = unwrap(
                  await window.aiGameStudio.workspace.readText(path),
                );
                documentSession.updateBuffers((current) =>
                  current[path]?.source !== current[path]?.savedSource
                    ? current
                    : {
                        ...current,
                        [path]: {
                          source: value.source,
                          savedSource: value.source,
                          baseHash: value.hash,
                        },
                      },
                );
              }}
            />
          )}
          {activeBuffer.externalConflict && (
            <div className="external-conflict-banner">
              <CircleAlert /> 文件已被外部修改。
              <button
                onClick={() =>
                  documentSession.updateBuffers((current) => ({
                    ...current,
                    [activeTab.path]: {
                      source: activeBuffer.externalSource ?? '',
                      savedSource: activeBuffer.externalSource ?? '',
                      baseHash:
                        activeBuffer.externalHash ?? activeBuffer.baseHash,
                    },
                  }))
                }
              >
                载入磁盘版本
              </button>
              <button
                onClick={() =>
                  void guarded(async () => {
                    const path = activeTab.path;
                    const buffer = activeBuffer;
                    await documentSession.save(path, buffer, async () => {
                      await execute('project.file.write', {
                        path,
                        content: buffer.source,
                        baseHash: buffer.externalHash,
                      });
                      return unwrap(await window.aiGameStudio.workspace.readText(path, workspace.root));
                    });
                  })
                }
              >
                用编辑器版本覆盖
              </button>
            </div>
          )}
          {isNativeUiDocument && <NativeUiDocumentPreview
            key={`${workspace.root}:${activeTab.path}:${activeBuffer.baseHash}:${runtimeLifecycle.sessionId}:${runtimeLifecycle.generation}`}
            projectRoot={workspace.root} source={activeTab.path}
            onError={onError}
            available={runtimeLifecycle.backend === 'game-runtime' && ['running', 'paused'].includes(runtimeLifecycle.status)}
            dirty={activeBuffer.source !== activeBuffer.savedSource || !!activeBuffer.externalConflict}
          />}
          {isNativeUiDocument2 && <NativeUiDocumentEditor
            key={`${workspace.root}:${activeTab.path}`}
            projectRoot={workspace.root} path={activeTab.path} source={activeBuffer.source} baseHash={activeBuffer.baseHash}
            disabled={busy||!!activeBuffer.externalConflict} onError={onError}
            componentFiles={workspace.files.filter(file=>file.path.endsWith('.ui-component.json')).map(file=>file.path)}
            onCreateComponent={async(path,content)=>{await execute('project.file.create',{path,content});}}
            onOpenSource={path=>{const file=workspace.files.find(file=>file.path===path);if(file)void openFile(file);else onError(`项目中找不到资源：${path}`);}}
            onHistory={command=>setUiEditHistory({path:activeTab.path,command,nonce:Date.now()})}
            onChange={source=>documentSession.updateBuffers(current=>({...current,[activeTab.path]:{...activeBuffer,source}}))}
          />}
          <SourceEditor
            path={activeTab.path}
            source={activeBuffer.source}
            externalEditsUndoable={isNativeUiDocument2}
            onBreakpoint={activeTab.path.endsWith('.ts')?(line)=>{
              if(activeBuffer.source!==activeBuffer.savedSource){appendConsole('[debug] 请保存源码后再设置断点。');return;}
              setBottomPanel('debug');setSourceBreakpointRequest({path:activeTab.path,line,nonce:Date.now()});
            }:undefined}
            breakpointLines={sourceDebugView?.configuration.breakpoints.filter(b=>b.source===activeTab.path).flatMap(b=>sourceDebugView.modules.find(m=>m.source===b.source)?.sites.filter(s=>s.id===b.site).map(s=>s.line)??[])}
            pausedLine={sourceDebugView?.snapshot.state==='paused'&&sourceDebugView.snapshot.source===activeTab.path?sourceDebugView.snapshot.site?.line:undefined}
            editHistory={isNativeUiDocument2&&uiEditHistory?.path===activeTab.path?uiEditHistory:undefined}
            dirty={activeBuffer.source !== activeBuffer.savedSource}
            disabled={busy}
            onSave={() => void saveActive()}
            onDelete={() => void fileAction('trash', activeTab.path)}
            onChange={(source) =>
              documentSession.updateBuffers((current) => ({
                ...current,
                [activeTab.path]: { ...activeBuffer, source },
              }))
            }
            onDiagnostics={(diagnostics) =>
              setEditorDiagnostics((current) => ({
                ...current,
                [activeTab.path]: diagnostics,
              }))
            }
            navigation={
              editorNavigation?.path === activeTab.path
                ? editorNavigation
                : undefined
            }
          />
        </div>
      );
    }
    return (
      <div className="center-empty">
        <CircleAlert />
        无法为此文档选择编辑器。
      </div>
    );
  };

  const loginCodex = () =>
    void guarded(async () => {
      unwrap(await copilotSession.login());
    });
  const prepareCopilotContext = async () => {
    const scope = stringValue(agentPreferences.contextScope, 'project');
    const modelPath = activeTab?.kind === 'model' ? activeTab.path : null;
    const modelBuffer = modelPath
      ? documentSession.getSnapshot().buffers[modelPath]
      : null;
    const generation = modelPath ? documentSession.generation(modelPath) : 0;
    const modelContext =
      modelPath && modelBuffer
        ? await modelDocumentContext({
            path: modelPath,
            source: modelBuffer.source,
            savedSource: modelBuffer.savedSource,
            baseHash: modelBuffer.baseHash,
            externalConflict: modelBuffer.externalConflict,
            selectedPartIds: modelSelections[modelPath] ?? [],
            importedModel: activeImportSummary
              ? {
                  descriptorHash: activeImportSummary.descriptorHash,
                  modelId: activeImportSummary.modelId,
                  partIds: activeImportSummary.nodes.map((node) => node.id),
                }
              : undefined,
          })
        : null;
    let modelReferenceContext: unknown = {
      complete: false,
      diagnostics: [{ code: 'MODEL_CONTEXT_UNAVAILABLE' }],
    };
    if (modelPath && modelBuffer) {
      const result = await window.aiGameStudio.workspace.execute(
        'model.context.references',
        { path: modelPath, expectedSourceHash: modelBuffer.baseHash },
      );
      modelReferenceContext = result.ok
        ? result.value.data
        : { complete: false, diagnostics: [result.error] };
    }
    if (
      modelPath &&
      (!modelBuffer ||
        documentSession.getSnapshot().buffers[modelPath]?.source !==
          modelBuffer.source ||
        documentSession.generation(modelPath) !== generation)
    )
      throw new Error('模型文档已变化，请重新发送以更新上下文。');
    const automaticContext = modelPath
      ? [
          `current-file: ${modelPath}`,
          `model-context-data: ${JSON.stringify({ ...modelContext, referencingScenes: modelReferenceContext })}`,
        ]
      : scope === 'file'
        ? [`current-file: ${activeTab?.path ?? '(none)'}`]
        : scope === 'scene'
          ? [
              `current-scene: ${activeSceneDocument ? activeTab?.path : workspace.entryScene}`,
              `selected-object: ${selectedEntityId ?? '(none)'}`,
            ]
          : [
              `project-root: ${project.root}`,
              `entry-scene: ${workspace.entryScene}`,
              `current-file: ${activeTab?.path ?? '(none)'}`,
            ];
    const contextItems = [
      ...automaticContext,
      `engine-mcp: ${aiToolPreferences.mcpEnabled === false ? 'disabled' : 'enabled'}`,
      `project-skills: ${aiToolPreferences.projectSkillsEnabled === false ? 'disabled' : 'enabled'}`,
    ];
    const context = `\n\nAttached Studio context (${scope}):\n${contextItems
      .map((item) => `- ${item}`)
      .join('\n')}`;
    return context;
  };
  const sendToCodex = () =>
    void guarded(async () => {
      await copilotSession.send(
        prepareCopilotContext,
        agentPreferences.goalTokenBudget,
      );
    });

  const renderComponentField = (
    component: SceneComponentDocument,
    field: ComponentField,
  ) => (
    <ComponentFieldEditor
      key={`${activeTab?.path}:${selectedEntity?.id}:${String(component.id)}:${field.name}`}
      field={field}
      scenePath={activeTab?.path}
      documentSession={documentSession}
      value={componentValue(component, field.name)}
      choices={component.type === 'render:reflection-probes' && field.name === 'resource'
        ? sceneResourceContext.data?.resources.filter(r=>r.kind==='reflection-probes').map(r=>({value:r.id,label:r.id})) ?? []
        : ['render:reflection-probes','render:camera-exposure','render:exposure-zone'].includes(String(component.type)) && field.constraints?.enum
          ? field.constraints.enum.map(value=>({value,label:value})) : undefined}
      choiceError={component.type === 'render:reflection-probes' && field.name === 'resource'
        ? sceneResourceContext.status !== 'ready' ? sceneResourceContext.error ?? '项目资源目录尚未就绪。'
          : !sceneResourceContext.data?.resources.some(r=>r.kind==='reflection-probes') ? '项目尚无局部反射资源，请先捕获并加入目录。' : undefined
        : undefined}
      disabled={busy || sceneTransformCommitCount > 0}
      onCommit={(value) => updateComponent(String(component.id), field.name, value)}
    />
  );

  const renderRight = () => {
    if (rightPanel === 'inspector' && activeImport)
      return (
        <ImportedModelInspector
          key={activeImport.importId}
          importId={activeImport.importId}
          disabled={
            busy ||
            modelBusy ||
            !!activeBuffer?.externalConflict ||
            activeImportSummary?.descriptorHash !== activeImport.descriptorHash
          }
          model={activeImportSummary}
          selected={activeModelSelection.at(-1) ?? null}
          selectedIds={activeModelSelection}
          assets={workspace.assets}
        />
      );
    if (rightPanel === 'inspector' && modelActions)
      return <ModelInspector {...modelActions} />;
    if (rightPanel === 'inspector') {
      return (
        <div className="right-content inspector-content">
          <header>
            <Inspect />
            <div>
              <strong>Inspector</strong>
              <span>Schema 驱动 · 所有修改都是语义事务</span>
            </div>
          </header>
          {selectedEntity ? (
            <>
              <section className="selection-summary">
                <Box />
                <div>
                  <input
                    key={`${activeTab?.path}:${selectedEntity.id}:${selectedEntity.name}`}
                    aria-label="对象名称"
                    defaultValue={selectedEntity.name}
                    onBlur={(event) => {
                      if (
                        event.target.value.trim() &&
                        event.target.value.trim() !== selectedEntity.name
                      )
                        mutateSelectedObject('scene.object.update', {
                          name: event.target.value.trim(),
                        });
                    }}
                  />
                  <code>{selectedEntity.id}</code>
                </div>
              </section>
              <section className="object-controls">
                <label>
                  <span>启用</span>
                  <input
                    type="checkbox"
                    checked={selectedEntity.enabled !== false}
                    onChange={(event) =>
                      mutateSelectedObject('scene.object.update', {
                        enabled: event.target.checked,
                      })
                    }
                  />
                </label>
                <label>
                  <span>可见</span>
                  <input
                    type="checkbox"
                    checked={selectedEntity.visible !== false}
                    onChange={(event) =>
                      mutateSelectedObject('scene.object.set_visibility', {
                        visible: event.target.checked,
                      })
                    }
                  />
                </label>
                <label>
                  <span>锁定</span>
                  <input
                    type="checkbox"
                    checked={Boolean(selectedEntity.locked)}
                    onChange={(event) =>
                      mutateSelectedObject('scene.object.set_lock', {
                        locked: event.target.checked,
                      })
                    }
                  />
                </label>
                <label>
                  <span>父对象</span>
                  <select
                    value={selectedEntity.parentId ?? ''}
                    onChange={(event) =>
                      mutateSelectedObject('scene.object.set_parent', {
                        parentId: event.target.value || null,
                      })
                    }
                  >
                    <option value="">Scene 根</option>
                    {activeWorld?.entities
                      .filter((entity) => entity.id !== selectedEntity.id)
                      .map((entity) => (
                        <option key={entity.id} value={entity.id}>
                          {entity.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  <span>同级顺序</span>
                  <input
                    type="number"
                    min="0"
                    value={selectedEntity.order ?? 0}
                    onChange={(event) =>
                      mutateSelectedObject('scene.object.reorder', {
                        order: event.target.valueAsNumber,
                      })
                    }
                  />
                </label>
                <div>
                  <button
                    onClick={() =>
                      mutateSelectedObject('scene.object.duplicate')
                    }
                  >
                    复制对象
                  </button>
                  <button onClick={createPrefab}>创建 Prefab</button>
                  <button
                    onClick={() => mutateSelectedObject('scene.object.trash')}
                  >
                    <Trash2 /> 删除
                  </button>
                </div>
                {selectedEntity.prefab && (
                  <div className="prefab-instance-controls">
                    <code>{selectedEntity.prefab}</code>
                    <strong>
                      {prefabOverrides.length === 0
                        ? '与 Prefab 源一致'
                        : `${prefabOverrides.length} 项实例覆盖`}
                    </strong>
                    {prefabOverrides.map((override) => (
                      <details key={override.field}>
                        <summary>{override.field}</summary>
                        <small>源：{JSON.stringify(override.source)}</small>
                        <small>实例：{JSON.stringify(override.instance)}</small>
                      </details>
                    ))}
                    <button onClick={() => applyPrefab('apply')}>
                      应用到 Prefab
                    </button>
                    <button onClick={() => applyPrefab('revert')}>
                      还原实例
                    </button>
                  </div>
                )}
                {referenceIndex && (
                  <div className="project-reference-links">
                    <strong>项目引用</strong>
                    {selectedReferenceSymbols.map((symbol) => (
                      <button
                        key={symbol.key}
                        title={`${symbol.path}:${symbol.line}:${symbol.column}`}
                        onClick={() => {
                          const file = workspace.files.find(
                            (candidate) => candidate.path === symbol.path,
                          );
                          if (file) void openFile(file);
                          setEditorNavigation({
                            path: symbol.path,
                            line: symbol.line,
                            column: symbol.column,
                            nonce: (editorNavigation?.nonce ?? 0) + 1,
                          });
                        }}
                      >
                        {symbol.kind} · {symbol.label}
                      </button>
                    ))}
                  </div>
                )}
              </section>
              {selectedEntity.components.map((component) => {
                const descriptor = componentDescriptor(
                  componentTypes,
                  component.type,
                );
                return (
                  <section
                    className="generic-component"
                    data-inspector-component={String(component.id)}
                    key={String(component.id ?? component.type)}
                    data-inspector-editor={
                      descriptor?.inspectorEditor ?? 'generated:fields'
                    }
                  >
                    <header>
                      <strong>
                        <Braces /> {descriptor?.label ?? String(component.type)}
                      </strong>
                      <button
                        title="移除 Component"
                        onClick={() => removeComponent(String(component.id))}
                      >
                        <Trash2 />
                      </button>
                    </header>
                    <code>
                      {String(component.type)} · Inspector{' '}
                      {descriptor?.inspectorEditor ?? 'generated:fields'}
                    </code>
                    {descriptor ? (
                      <div
                        className={
                          descriptor.inspectorEditor &&
                          descriptor.inspectorEditor !== 'generated:fields'
                            ? 'registered-component-editor'
                            : 'generated-component-editor'
                        }
                      >
                        {descriptor.fields.map((field) =>
                          renderComponentField(component, field),
                        )}
                        {component.type === 'render:directional-light' &&
                          activeTab?.kind.startsWith('scene') && (
                            <DirectionalShadowEditor
                              key={`${activeTab.path}:${selectedEntity.id}:${String(component.id)}`}
                              scene={activeTab.path}
                              objectId={selectedEntity.id}
                              componentId={String(component.id)}
                              value={componentValue(component, 'shadow')}
                              disabled={busy || sceneTransformCommitCount > 0}
                              onChanged={async () => {
                                setWorkspace(
                                  unwrap(
                                    await window.aiGameStudio.workspace.snapshot(),
                                  ),
                                );
                                await loadSceneDocument(activeTab.path);
                              }}
                            />
                          )}
                        {component.type === 'render:directional-light' &&
                          activeTab?.kind.startsWith('scene') && (
                            <AmbientLightEditor
                              key={`ambient:${activeTab.path}:${selectedEntity.id}:${String(component.id)}`}
                              scene={activeTab.path}
                              objectId={selectedEntity.id}
                              componentId={String(component.id)}
                              value={componentValue(
                                component,
                                'ambientIntensity',
                              )}
                              disabled={busy || sceneTransformCommitCount > 0}
                              onChanged={async () => {
                                setWorkspace(
                                  unwrap(
                                    await window.aiGameStudio.workspace.snapshot(),
                                  ),
                                );
                                await loadSceneDocument(activeTab.path);
                              }}
                            />
                          )}
                        {component.type === 'render:mesh3d' &&
                          activeTab?.kind.startsWith('scene') && (
                            <SceneAnimationEditor
                              key={`animation:${activeTab.path}:${selectedEntity.id}:${String(component.id)}`}
                              scene={activeTab.path}
                              objectId={selectedEntity.id}
                              componentId={String(component.id)}
                              meshId={stringValue(
                                componentValue(component, 'mesh'),
                                '',
                              )}
                              value={componentValue(component, 'animation')}
                              morph={componentValue(component, 'morph')}
                              animationLod={componentValue(
                                component,
                                'animationLod',
                              )}
                              boneLod={componentValue(component, 'boneLod')}
                              constraints={componentValue(
                                component,
                                'constraints',
                              )}
                              rootMotion={componentValue(
                                component,
                                'rootMotion',
                              )}
                              eventBinding={componentValue(
                                component,
                                'eventBinding',
                              )}
                              files={workspace.files.map((file) => file.path)}
                              disabled={busy || sceneTransformCommitCount > 0}
                              onChanged={async () => {
                                setWorkspace(
                                  unwrap(
                                    await window.aiGameStudio.workspace.snapshot(),
                                  ),
                                );
                                await loadSceneDocument(activeTab.path);
                              }}
                            />
                          )}
                        {component.type === 'render:mesh3d' &&
                          activeTab?.kind.startsWith('scene') &&
                          activeSceneDocument && (
                            <SceneSocketEditor
                              key={`socket:${activeTab.path}:${selectedEntity.id}:${String(component.id)}`}
                              scene={activeTab.path}
                              document={activeSceneDocument}
                              objectId={selectedEntity.id}
                              componentId={String(component.id)}
                              value={componentValue(component, 'socketBinding')}
                              files={workspace.files.map((file) => file.path)}
                              disabled={busy || sceneTransformCommitCount > 0}
                              onChanged={async () => {
                                setWorkspace(
                                  unwrap(
                                    await window.aiGameStudio.workspace.snapshot(),
                                  ),
                                );
                                await loadSceneDocument(activeTab.path);
                              }}
                            />
                          )}
                        {component.type === 'render:mesh3d' && (
                          <button
                            className="model-binding-entry"
                            aria-label="选择模型资源绑定"
                            disabled={busy || sceneTransformCommitCount > 0}
                            title="选择已发布配方模型，检查版本后预览并绑定。旧资源引用也可使用上方 mesh 字段编辑。"
                            onClick={() =>
                              chooseModelResource(String(component.id))
                            }
                          >
                            选择已发布模型…
                          </button>
                        )}
                      </div>
                    ) : (
                      <pre>{JSON.stringify(component, null, 2)}</pre>
                    )}
                  </section>
                );
              })}
              <select
                className="add-component"
                defaultValue=""
                onChange={(event) => {
                  if (event.target.value) addComponent(event.target.value);
                  event.target.value = '';
                }}
              >
                <option value="" disabled>
                  + 添加 Component
                </option>
                {componentTypes
                  .filter(
                    (descriptor) =>
                      !selectedEntity.components.some(
                        (component) => component.type === descriptor.type,
                      ),
                  )
                  .map((descriptor) => (
                    <option key={descriptor.type} value={descriptor.type}>
                      {descriptor.label} · {descriptor.capability}
                    </option>
                  ))}
              </select>
            </>
          ) : activeTab?.kind === 'resource' ? (
            <div className="file-inspector">
              <Image />
              <strong>{activeTab.title}</strong>
              <code>{activeTab.path}</code>
              <dl>
                <dt>类型</dt>
                <dd>{activeFile?.kind ?? 'asset'}</dd>
                <dt>大小</dt>
                <dd>{activeFile?.size ?? 0} bytes</dd>
                <dt>Git</dt>
                <dd>{activeFile?.gitStatus ?? 'clean'}</dd>
                <dt>状态</dt>
                <dd>
                  {displayValue(
                    workspace.assets.find(
                      (asset) => asset.path === activeTab.path,
                    )?.status ?? 'unknown',
                  )}
                </dd>
              </dl>
              <p>
                被引用：
                {resourcePathsLabel(resourceDependencies[activeTab.path], 'referencedBy')}
              </p>
              <div className="file-inspector-actions">
                <button onClick={configureActiveResource}>导入设置</button>
                <button onClick={reimportActiveResource}>重新导入</button>
                <button onClick={scanMissingResources}>扫描缺失引用</button>
              </div>
            </div>
          ) : activeFile ? (
            <div className="file-inspector">
              <FileCode2 />
              <strong>{activeTab?.title}</strong>
              <code>{activeFile.path}</code>
              {activeFile.path.endsWith('.animation.json') && activeBuffer && (
                <AnimationSourceInspector
                  key={`${activeFile.path}:${activeBuffer.baseHash}:${activeBuffer.source !== activeBuffer.savedSource}`}
                  path={activeFile.path}
                  sourceHash={activeBuffer.baseHash}
                  dirty={activeBuffer.source !== activeBuffer.savedSource}
                />
              )}
              <dl>
                <dt>类型</dt>
                <dd>{activeFile.kind}</dd>
                <dt>大小</dt>
                <dd>{activeFile.size} bytes</dd>
                <dt>Git</dt>
                <dd>{activeFile.gitStatus ?? 'clean'}</dd>
                <dt>诊断</dt>
                <dd>{activeFile.diagnosticCount ?? 0}</dd>
                <dt>AI 状态</dt>
                <dd>{activeFile.aiActivity ?? 'none'}</dd>
              </dl>
              <div className="file-inspector-actions">
                <button
                  onClick={() => void saveActive()}
                  disabled={!activeBuffer}
                >
                  保存
                </button>
                <button
                  onClick={() => void fileAction('duplicate', activeFile.path)}
                >
                  复制
                </button>
                <button
                  onClick={() => void fileAction('rename', activeFile.path)}
                >
                  重命名
                </button>
                <button
                  className="file-inspector-danger"
                  onClick={() => void fileAction('trash', activeFile.path)}
                >
                  移到项目回收站
                </button>
              </div>
            </div>
          ) : (
            <div className="right-empty">
              <Inspect />
              <strong>没有选择</strong>
              <p>
                从 Scene 大纲或中央画布选择对象；选择文件时这里将显示文件属性。
              </p>
            </div>
          )}
        </div>
      );
    }
    const openDevelopmentPermissions = () => {
      setActivity('settings');
      setSettingsScope('agent');
      documentSession.activateDocument('studio://settings');
      documentSession.updateDocuments((current) =>
        current.some((document) => document.path === 'studio://settings')
          ? current
          : [
              ...current,
              {
                path: 'studio://settings',
                title: '设置',
                kind: 'overview',
                pinned: true,
              },
            ],
      );
    };
    return (
      <CopilotPanel
        session={copilotSession}
        agentPreferences={agentPreferences}
        onSend={sendToCodex}
        onLogin={loginCodex}
        onOpenPermissions={openDevelopmentPermissions}
      />
    );
  };

  return (
    <main className="ide-shell-v2">
      <WorkbenchRuntimeEffects store={runtimeStore} root={workspace.root}
        buses={workspace.audioBuses} assetPreviews={assetPreviews}
        setAssetPreviews={setAssetPreviews} onError={onError} />
      <header className="studio-titlebar workbench-titlebar">
        <div className="titlebar-left">
          <div className="titlebar-brand">
            {/* oxlint-disable-next-line next/no-img-element -- Electron loads the packaged local SVG directly. */}
            <img
              className="brand-mark"
              src="./brand/forgepilot-icon.svg"
              alt="ForgePilot Studio"
            />
            <strong>{project.manifest.name}</strong>
          </div>
          <nav className="main-menu" aria-label="主菜单">
            {(
              [
                ['file', '文件'],
                ['edit', '编辑'],
                ['view', '视图'],
                ['project', '项目'],
                ['run', '运行'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                aria-expanded={mainMenu === id}
                onClick={(event) => {
                  const opening = mainMenu !== id;
                  if (opening) {
                    const bounds = event.currentTarget.getBoundingClientRect();
                    setMainMenuPosition({
                      x: Math.min(bounds.left, window.innerWidth - 204),
                      y: bounds.bottom + 2,
                    });
                  }
                  setMainMenu(opening ? id : null);
                  setDocumentTabMenu(null);
                  setFileMenu(null);
                }}
              >
                {label}
              </button>
            ))}
            <button onClick={() => setRightPanel('copilot')}>Agent</button>
            <button
              onClick={() => {
                documentSession.updateDocuments((current) =>
                  current.some((item) => item.path === 'studio://help')
                    ? current
                    : [
                        ...current,
                        {
                          path: 'studio://help',
                          title: '工作区导览',
                          kind: 'overview',
                          pinned: false,
                        },
                      ],
                );
                documentSession.activateDocument('studio://help');
              }}
            >
              帮助
            </button>
          </nav>
          {mainMenu && (
            <div
              className="main-menu-popup"
              data-menu={mainMenu}
              style={{
                left: mainMenuPosition.x,
                top: mainMenuPosition.y,
              }}
            >
              {mainMenu === 'file' && (
                <>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      void createFile();
                    }}
                  >
                    新建文件
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      void createModel();
                    }}
                  >
                    新建模型
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      createScene();
                    }}
                  >
                    新建 Scene
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      void saveActive();
                    }}
                  >
                    保存
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      void saveAll();
                    }}
                  >
                    保存全部
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      closeProject();
                    }}
                  >
                    关闭项目
                  </button>
                </>
              )}
              {mainMenu === 'edit' && (
                <>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      if (activeTab?.kind === 'model') void editModel('undo');
                      else if (
                        activeTab?.kind === 'material' &&
                        activeTab.path.endsWith('.material.json')
                      )
                        replayActiveMaterial('undo');
                      else void execute('history.undo');
                    }}
                  >
                    撤销语义事务
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      if (activeTab?.kind === 'model') void editModel('redo');
                      else if (
                        activeTab?.kind === 'material' &&
                        activeTab.path.endsWith('.material.json')
                      )
                        replayActiveMaterial('redo');
                      else void execute('history.redo');
                    }}
                  >
                    重做语义事务
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      setActivity('search');
                    }}
                  >
                    项目搜索 / 替换
                  </button>
                </>
              )}
              {mainMenu === 'view' && (
                <>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      setActivity('explorer');
                    }}
                  >
                    项目文件 / Scene Outline
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      setRightPanel('inspector');
                    }}
                  >
                    Inspector
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      setRightPanel('copilot');
                    }}
                  >
                    Copilot
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      setBottomPanel('console');
                    }}
                  >
                    控制台
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      setBottomPanel('debug');
                    }}
                  >
                    调试器
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      setBottomPanel('tasks');
                    }}
                  >
                    任务输出
                  </button>
                </>
              )}
              {mainMenu === 'project' && (
                <>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      void guarded(async () => {
                        const report = unwrap(
                          await window.aiGameStudio.projects.doctor(),
                        );
                        appendConsole(
                          `[project] Doctor ${report.ok ? 'passed' : 'failed'}`,
                        );
                        setBottomPanel('problems');
                      });
                    }}
                  >
                    Project Doctor
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      setActivity('extensions');
                    }}
                  >
                    能力与扩展
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      setActivity('settings');
                      setSettingsScope('project');
                      documentSession.activateDocument('studio://settings');
                    }}
                  >
                    项目设置
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      setActivity('build');
                    }}
                  >
                    构建与发布
                  </button>
                </>
              )}
              {mainMenu === 'run' && (
                <>
                  <fieldset style={{border: 0, padding: 0, margin: 0, minWidth: 0}} aria-label="游戏画质（下次启动）">
                    {([['low', '低'], ['medium', '中'], ['high', '高']] as const).map(([value, label]) => (
                      <button key={value} aria-pressed={nativePreview.quality === value}
                        title="下次启动或重启游戏时生效" onClick={() => {
                          nativePreview.setQuality(value);
                          setMainMenu(null);
                        }}>
                        游戏画质：{label}{nativePreview.quality === value ? ' ✓' : ''}
                      </button>
                    ))}
                  </fieldset>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      documentSession.updateDocuments((current) =>
                        current.some((item) => item.path === 'studio://game')
                          ? current
                          : [
                              ...current,
                              {
                                path: 'studio://game',
                                title: 'Game Runtime',
                                kind: 'game',
                                pinned: false,
                              },
                            ],
                      );
                      documentSession.activateDocument('studio://game');
                    }}
                  >
                    Player 诊断
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      void guarded(async () => {
                        await runPreview(nativePreview.status?.status === 'paused' ? 'resume' : 'start');
                      });
                    }}
                  >
                    运行 / 继续
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      void guarded(async () => { await runPreview('pause'); });
                    }}
                  >
                    暂停
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      void guarded(async () => { await runPreview('step'); });
                    }}
                  >
                    单 Tick
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      void guarded(async () => { await runPreview('restart'); });
                    }}
                  >
                    重启
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      void guarded(async () => { await runPreview('stop'); });
                    }}
                  >
                    停止
                  </button>
                  <button
                    onClick={() => {
                      setMainMenu(null);
                      runAllTests();
                    }}
                  >
                    运行全部测试
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        <div className="titlebar-run">
          {sourceHandoff.pending && !sourceHandoff.prompt && <>
            <output>正在确认制作来源…</output>
            <button title="取消制作来源交接" onClick={sourceHandoff.cancel}>取消交接</button>
          </>}
          <button
            disabled={sourceHandoff.pending || nativePreview.busy || ['running','preparing','stopping'].includes(nativePreview.status?.status ?? '')}
            title={
              nativePreview.status?.status === 'paused' ? '继续游戏' : '运行游戏'
            }
            onClick={() =>
              void guarded(async () => {
                if (!await runPreview(nativePreview.status?.status === 'paused' ? 'resume' : 'start')) return;
                documentSession.updateDocuments((current) =>
                  current.some((item) => item.path === 'studio://game')
                    ? current
                    : [
                        ...current,
                        {
                          path: 'studio://game',
                          title: 'Game Runtime',
                          kind: 'game',
                          pinned: false,
                        },
                      ],
                );
                documentSession.activateDocument('studio://game');
              })
            }
          >
            <Play />
          </button>
          <button disabled={nativePreview.busy || nativePreview.status?.status !== 'running'} title="暂停" onClick={() => void guarded(async () => { await runPreview('pause'); })}>
            <Pause />
          </button>
          <button
            disabled={nativePreview.busy || nativePreview.status?.status !== 'paused'}
            title="单步执行一个固定 Tick"
            onClick={() => void guarded(async () => { await runPreview('step'); })}
          >
            <ChevronRight />
          </button>
          <button
            disabled={sourceHandoff.pending || nativePreview.busy}
            title="重新编译项目脚本并重启原生预览"
            onClick={() => void guarded(async () => { await runPreview('restart'); })}
          >
            <RotateCcw />
          </button>
          <button
            disabled={sourceHandoff.pending || nativePreview.busy}
            title="从初始 Scene 重新启动运行会话"
            onClick={() => void guarded(async () => { await runPreview('restart'); })}
          >
            <Play />
          </button>
          <button disabled={!nativePreview.status || nativePreview.status.processRetired || nativePreview.status.status === 'stopping'} title="停止" onClick={() => void guarded(async () => { await runPreview('stop'); })}>
            <Square />
          </button>
          <StudioAudioControl nativePreview={!!nativePreview.status && !nativePreview.status.processRetired} />
        </div>
        <WindowControls />
      </header>

      <div
        ref={workspaceRef}
        className="ide-workspace"
        data-resizing={resizeTarget ?? undefined}
        style={
          {
            '--left-dock-width': `${leftWidth}px`,
            '--right-dock-width': `${rightWidth}px`,
            '--bottom-dock-height': `${bottomHeight}px`,
          } as CSSProperties
        }
      >
        <ActivityBar activity={activity} onSelect={setActivity} />
        <aside className="left-dock" aria-label="项目导航">
          <div className="dock-title">
            <strong>
              {activityItems.find((item) => item.id === activity)?.label}
            </strong>
            <MoreHorizontal />
          </div>
          {
            // Ref-backed model callbacks are passed to children, not executed during render.
            // oxlint-disable-next-line react/react-compiler
            renderLeftPanel()
          }
        </aside>
        <input
          type="range"
          className="dock-resizer left-resizer"
          data-quality-id="left-resizer"
          aria-label="调整左侧面板宽度"
          aria-orientation="vertical"
          min={180}
          max={440}
          value={leftWidth}
          onKeyDown={(event) => resizeDockByKeyboard(event, 'left')}
          onChange={(event) => {
            if (!resizeTargetRef.current)
              setLeftWidth(Number(event.target.value));
          }}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            resizeTargetRef.current = 'left';
            setResizeTarget('left');
          }}
        />

        <section className="document-area" aria-label="中央文档工作区">
          <div className="document-tabs" role="tablist" aria-label="打开的文档">
            {documents.map((document) => (
              <div
                key={document.path}
                className={`document-tab ${activeDocument === document.path ? 'active' : ''}`}
                onContextMenu={(event) => {
                  event.preventDefault();
                  documentSession.activateDocument(document.path);
                  setDocumentTabMenu({
                    path: document.path,
                    x: Math.min(event.clientX, window.innerWidth - 204),
                    y: Math.min(event.clientY, window.innerHeight - 174),
                  });
                  setMainMenu(null);
                  setFileMenu(null);
                }}
              >
                <button
                  className="document-tab-select"
                  role="tab"
                  aria-selected={activeDocument === document.path}
                  title={document.path}
                  onClick={() =>
                    documentSession.activateDocument(document.path)
                  }
                >
                  <span>
                    {dirtyPaths.includes(document.path) ? '● ' : ''}
                    {document.title}
                  </span>
                </button>
                <button
                  className="document-tab-close"
                  aria-label={`关闭 ${document.title}`}
                  title={`关闭 ${document.title}`}
                  onClick={() => closeDocument(document.path)}
                >
                  <X aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
          <div className="document-editor">
            <ProjectSourceModels documents={documents}>{renderCenter()}</ProjectSourceModels>
          </div>
        </section>

        <aside className="right-dock" aria-label="属性与 AI 助手">
          <div className="right-switcher" role="tablist" aria-label="右侧面板">
            <button
              className={rightPanel === 'inspector' ? 'active' : ''}
              role="tab"
              aria-selected={rightPanel === 'inspector'}
              onClick={() => setRightPanel('inspector')}
            >
              <Inspect /> Inspector
            </button>
            <button
              className={rightPanel === 'copilot' ? 'active' : ''}
              role="tab"
              aria-selected={rightPanel === 'copilot'}
              onClick={() => setRightPanel('copilot')}
            >
              <Bot /> Copilot{' '}
              {pendingApprovalCount > 0 && (
                <span
                  className="copilot-approval-count"
                  aria-label={pendingApprovalCount + ' 项待审批'}
                >
                  {pendingApprovalCount}
                </span>
              )}
            </button>
          </div>
          {
            // The Inspector invokes ref-backed model operations only from input events.
            // oxlint-disable-next-line react/react-compiler
            renderRight()
          }
        </aside>
        <input
          type="range"
          className="dock-resizer right-resizer"
          data-quality-id="right-resizer"
          aria-label="调整右侧面板宽度"
          aria-orientation="vertical"
          min={250}
          max={520}
          value={rightWidth}
          onKeyDown={(event) => resizeDockByKeyboard(event, 'right')}
          onChange={(event) => {
            if (!resizeTargetRef.current)
              setRightWidth(Number(event.target.value));
          }}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            resizeTargetRef.current = 'right';
            setResizeTarget('right');
          }}
        />

        <WorkbenchRuntimePanelView store={runtimeStore} panel={bottomPanel}>{(runtime) => {
          const runtimeDiagnostics = runtime.diagnostics ?? [];
          return (
        <section className="bottom-dock" aria-label="诊断与调试工具">
          <WorkbenchBottomNavigation
            selected={bottomPanel}
            problems={Object.values(editorDiagnostics).flat().length +
              runtime.diagnosticCount + (runtimeInputError ? 1 : 0) + (nativePreview.status?.error ? 1 : 0)}
            onSelect={setBottomPanel}
            onHeight={setBottomHeight}
          />
          <div className="bottom-output">
            {bottomPanel === 'console' && <pre>{consoleLines.join('\n')}</pre>}
            {bottomPanel === 'problems' &&
              (Object.values(editorDiagnostics).flat().length === 0 &&
              runtimeDiagnostics.length === 0 && !runtimeInputError && !nativePreview.status?.error ? (
                <div className="tool-empty">
                  <CircleAlert /> 当前没有结构化问题。
                </div>
              ) : (
                <div className="problems-list">
                  <NativePreviewProblems preview={nativePreview.status} open={openDiagnostic}/>
                  {runtimeInputError && (
                    <button
                      data-severity="error"
                      data-runtime-input-error
                      title="清除这条输入错误"
                      onClick={() => setRuntimeInputFailure(null)}
                    >
                      输入 · {runtimeInputError} · 清除
                    </button>
                  )}
                  {Object.values(editorDiagnostics)
                    .flat()
                    .map((diagnostic, index) => (
                      <button
                        key={`${diagnostic.path}:${diagnostic.line}:${diagnostic.column}:${index}`}
                        data-severity={diagnostic.severity}
                        onClick={() => {
                          const file = workspace.files.find(
                            (candidate) => candidate.path === diagnostic.path,
                          );
                          if (file) void openFile(file);
                          setEditorNavigation({
                            path: diagnostic.path,
                            line: diagnostic.line,
                            column: diagnostic.column,
                            nonce: (editorNavigation?.nonce ?? 0) + 1,
                          });
                        }}
                      >
                        {diagnostic.path}:{diagnostic.line}:{diagnostic.column}{' '}
                        — {diagnostic.message}
                      </button>
                    ))}
                  {runtimeDiagnostics.map((diagnostic, index) => (
                    <button
                      key={`runtime:${diagnostic.file}:${diagnostic.line}:${index}`}
                      data-severity={diagnostic.severity}
                      disabled={!diagnostic.file}
                      onClick={() => {
                        const file = workspace.files.find(
                          (candidate) => candidate.path === diagnostic.file,
                        );
                        if (file) void openFile(file);
                        if(diagnostic.line>0&&diagnostic.column>0)setEditorNavigation({
                          path: diagnostic.file,
                          line: diagnostic.line,
                          column: diagnostic.column,
                          nonce: (editorNavigation?.nonce ?? 0) + 1,
                        });
                      }}
                    >
                      T{diagnostic.tick} · {diagnostic.phase} ·{' '}
                      {diagnostic.file||'文件不可得'}{diagnostic.line>0&&diagnostic.column>0?`:${diagnostic.line}:${diagnostic.column}`:' · 位置不可得（UNAVAILABLE）'} —{' '}
                      {diagnostic.message}
                    </button>
                  ))}
                </div>
              ))}
            {bottomPanel === 'tests' && (
              <div className="test-results-panel">
                {workspace.files
                  .filter((file) => file.kind === 'test')
                  .map((file) => {
                    const run = currentTestRun(file.path);
                    return (
                      <button
                        key={file.path}
                        data-status={run?.status ?? 'idle'}
                        data-test-path={file.path}
                        onClick={() => void openFile(file)}
                      >
                        <ListChecks />
                        <span>{file.path}</span>
                        <strong>{testStatusLabel(run?.status)}</strong>
                        <small>
                          {run?.error ??
                            (run?.tick !== undefined
                              ? `Tick ${run.tick}`
                              : '点击打开测试源')}
                        </small>
                      </button>
                    );
                  })}
              </div>
            )}
            {bottomPanel === 'debug' && (
              <RuntimeDebugPanel key={workspace.root} store={runtimeStore} preview={nativePreview.status}
                startSource={startSourceDebug} breakpointRequest={sourceBreakpointRequest} onSourceView={setSourceDebugView}
                actions={workspace.inputActions??[]} open={openDiagnostic} start={startDebug}
                command={async(name,args)=>{if(name==='runtime.stop')sourceHandoff.cancel();return name==='runtime.script_debug.save_world'||name==='runtime.script_debug.load_world'||name===SCRIPT_DEBUG_PROGRESS_COMMAND||name===SCRIPT_DEBUG_SAVE_COMMAND?sourceHandoff.run(name.endsWith('save_world')?'保存完整 World':name.endsWith('load_world')?'恢复完整 World':name===SCRIPT_DEBUG_SAVE_COMMAND?'保存已提交进度':'加载存档进度',async source=>(await execute(name,{...args,source})).data):(await execute(name,args)).data;}}/>
            )}
            {bottomPanel === 'tasks' && (
              <pre className="task-output" aria-label="受限任务输出">
                {consoleLines
                  .filter((line) =>
                    /^\[(?:build|test|command|change|files|settings)\]/u.test(
                      line,
                    ),
                  )
                  .join('\n') ||
                  '任务输出只显示 Studio 注册任务；Preview 不开放任意 Shell，避免项目脚本绕过权限边界。'}
              </pre>
            )}
            {bottomPanel === 'profiler' && nativePreview.status && nativePreview.status.status !== 'idle' && !['running','paused','failed'].includes(runtimeLifecycle.status) ? (
              <div className="tool-empty"><Cpu />原生游戏 · Tick {nativePreview.status.tick} · 此面板尚未采集原生帧耗时。</div>
            ) : bottomPanel === 'profiler' && (
              <div className="tool-empty">
                <Cpu /> Runtime{' '}
                {runtime.durationMs?.toFixed(2) ?? '—'} ms · Tick{' '}
                {runtime.tick} ·{' '}
                {runtime.memoryUsedBytes
                  ? `${(runtime.memoryUsedBytes / 1024).toFixed(1)} KiB`
                  : '—'}{' '}
                · {runtime.operations ?? 0} operations ·{' '}
                {runtime.events ?? 0} Events · 功能执行观察，非原生帧采集或性能验收
              </div>
            )}
            {bottomPanel === 'event-timeline' && (
              <div className="event-timeline-list">
                {(runtime.timeline ?? [])
                  .filter((entry) =>
                    [
                      'command',
                      'event:emit',
                      'event:deliver',
                      'script:hook',
                      'debug:breakpoint',
                    ].includes(String(entry.kind)),
                  )
                  .slice(-120)
                  .map((entry, index) => (
                    <div
                      key={`${String(entry.tick)}:${String(entry.kind)}:${index}`}
                    >
                      <strong>T{String(entry.tick)}</strong>
                      <span>{String(entry.phase)}</span>
                      <code>{String(entry.kind)}</code>
                      <span>
                        {displayValue(
                          entry.type ??
                            entry.hook ??
                            entry.systemId ??
                            entry.objectId ??
                            '',
                        )}
                      </span>
                    </div>
                  ))}
                {(runtime.timeline ?? []).length === 0 && (
                  <div className="tool-empty">
                    <Bug /> 运行 Game 后显示 Command、生命周期、System 和
                    Event。
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
          );
        }}</WorkbenchRuntimePanelView>
        <input
          type="range"
          className="dock-resizer bottom-resizer"
          data-quality-id="bottom-resizer"
          aria-label="调整底部工具高度"
          aria-orientation="horizontal"
          min={32}
          max={360}
          value={bottomHeight}
          onChange={(event) => {
            if (!resizeTargetRef.current)
              setBottomHeight(Number(event.target.value));
          }}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            resizeTargetRef.current = 'bottom';
            setResizeTarget('bottom');
          }}
        />
        {documentTabMenu && (
          <div
            className="document-tab-context-menu"
            role="menu"
            aria-label="文档选项卡操作"
            style={{ left: documentTabMenu.x, top: documentTabMenu.y }}
          >
            <button
              role="menuitem"
              onClick={() => closeDocument(documentTabMenu.path)}
            >
              <span>关闭当前</span>
              <kbd>Ctrl+W</kbd>
            </button>
            <button
              role="menuitem"
              disabled={
                documents.findIndex(
                  (document) => document.path === documentTabMenu.path,
                ) >=
                documents.length - 1
              }
              onClick={() => {
                const index = documents.findIndex(
                  (document) => document.path === documentTabMenu.path,
                );
                closeDocuments(
                  documents.slice(index + 1).map((document) => document.path),
                  documentTabMenu.path,
                );
              }}
            >
              <span>关闭右侧</span>
            </button>
            <button
              role="menuitem"
              disabled={documents.length <= 1}
              onClick={() =>
                closeDocuments(
                  documents
                    .filter(
                      (document) => document.path !== documentTabMenu.path,
                    )
                    .map((document) => document.path),
                  documentTabMenu.path,
                )
              }
            >
              <span>关闭其他</span>
            </button>
            <div className="context-menu-separator" />
            <button
              role="menuitem"
              onClick={() =>
                closeDocuments(documents.map((document) => document.path))
              }
            >
              <span>关闭全部</span>
              <kbd>Ctrl+Shift+W</kbd>
            </button>
          </div>
        )}
        {fileMenu && (
          <div
            className="file-context-menu"
            style={{ left: fileMenu.x, top: fileMenu.y }}
          >
            <button onClick={() => void fileAction('rename', fileMenu.path)}>
              重命名 / 移动
            </button>
            <button onClick={() => void fileAction('duplicate', fileMenu.path)}>
              复制
            </button>
            <button onClick={() => void fileAction('trash', fileMenu.path)}>
              移到项目回收站
            </button>
          </div>
        )}
      </div>

      <CompleteChangeReview key={project.root} />
      {changeReview && (
        <ChangeSetReviewDialog
          key={changeReview.id}
          change={changeReview}
          onClose={() => setChangeReview(null)}
          onSubmit={async (reason) => {
            const feedback = {
              proposalHash: changeReview.proposalHash,
              reason,
            };
            const api = window.aiGameStudio.workspace.changeSets;
            const reviewed = unwrap(
              await (changeReview.status === 'rejected'
                ? api.recordRejectionFeedback(changeReview.id, feedback)
                : api.reject(changeReview.id, feedback)),
            );
            setChangeSets((current) =>
              current.map((change) =>
                change.id === reviewed.id ? reviewed : change,
              ),
            );
            appendConsole(`[changeset] rejection-feedback ${reviewed.id}`);
          }}
        />
      )}
      {sourceHandoff.prompt && <SourceHandoffDialog prompt={sourceHandoff.prompt} choose={sourceHandoff.choose} />}
      {textPrompt && (
        <div className="studio-dialog-backdrop">
          <dialog
            open
            className="studio-text-dialog"
            aria-modal="true"
            aria-labelledby="studio-text-dialog-title"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                resolveTextPrompt(null);
              }
            }}
          >
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const value = textPrompt.value.trim();
                if (value) resolveTextPrompt(value);
              }}
            >
              <header>
                <strong id="studio-text-dialog-title">
                  {textPrompt.title}
                </strong>
                <button
                  type="button"
                  title="取消"
                  aria-label="取消"
                  onClick={() => resolveTextPrompt(null)}
                >
                  <X />
                </button>
              </header>
              <label>
                <span>{textPrompt.label}</span>
                {textPrompt.multiline ? (
                  <textarea
                    autoFocus
                    value={textPrompt.value}
                    onChange={(event) =>
                      setTextPrompt((current) =>
                        current
                          ? { ...current, value: event.target.value }
                          : current,
                      )
                    }
                  />
                ) : (
                  <input
                    autoFocus
                    value={textPrompt.value}
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) =>
                      setTextPrompt((current) =>
                        current
                          ? { ...current, value: event.target.value }
                          : current,
                      )
                    }
                  />
                )}
              </label>
              <footer>
                <button type="button" onClick={() => resolveTextPrompt(null)}>
                  取消
                </button>
                <button type="submit" disabled={!textPrompt.value.trim()}>
                  {textPrompt.confirmLabel}
                </button>
              </footer>
            </form>
          </dialog>
        </div>
      )}

      {modelBinding && (
        <ModelResourceDialog
          path={modelBinding.path}
          initialResourceId={modelBinding.resourceId}
          binding={modelBinding}
          dirty={false}
          onChanged={async () => {
            setWorkspace(
              unwrap(await window.aiGameStudio.workspace.snapshot()),
            );
            await loadSceneDocument(modelBinding.scene);
          }}
          onClose={() => setModelBinding(null)}
        />
      )}
      {animationImportOpen && (
        <AnimationImportDialog
          files={workspace.files.map((file) => file.path)}
          onClose={() => setAnimationImportOpen(false)}
          onChanged={async () =>
            setWorkspace(unwrap(await window.aiGameStudio.workspace.snapshot()))
          }
          onImported={async (path) => {
            const updated = unwrap(
              await window.aiGameStudio.workspace.snapshot(),
            );
            setWorkspace(updated);
            const file = updated.files.find((item) => item.path === path);
            if (!file)
              throw new Error('动画源未出现在项目文件中，请刷新后重试。');
            await openFile(file);
          }}
        />
      )}
      {modelImportOpen && (
        <ModelImportDialog
          reimport={modelReimportTarget}
          files={workspace.files.map((file) => file.path)}
          onClose={() => setModelImportOpen(false)}
          onImported={async (importId) => {
            const result = await execute('model.import.query', { importId });
            const path = (result.data as { descriptorPath: string })
              .descriptorPath;
            const file = authoringSnapshot(result).files.find(
              (candidate) => candidate.path === path,
            );
            if (file) await openFile(file);
            else throw new Error('导入描述未出现在项目文件中，请刷新后重试。');
          }}
        />
      )}
      <footer className="status-bar">
        <button onClick={() => setActivity('source-control')}>
          <GitBranch /> main
        </button>
        <span>0 errors · 0 warnings</span>
        <span className="status-spacer" />
        <span>{project.manifest.defaultTarget}</span>
        <WorkbenchRuntimeView store={runtimeStore}>{(runtime) => (
          <span>{nativePreview.status && nativePreview.status.status !== 'idle' && !['running','paused','failed'].includes(runtime.status) ? `${nativePreview.status.status} · Tick ${nativePreview.status.tick}` : `${runtime.status} · Tick ${runtime.tick}`}</span>
        )}</WorkbenchRuntimeView>
        <button onClick={() => setRightPanel('copilot')}>
          <Bot /> {codex?.account ? codex.status : '登录 Codex'}
        </button>
        <button onClick={closeProject}>关闭项目</button>
      </footer>
    </main>
  );
}
