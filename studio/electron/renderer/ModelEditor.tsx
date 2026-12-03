import type { ModelGeometryResult } from '../../contracts/model-geometry.ts';
import type { ModelDiagnostic } from '../../contracts/commands/model-jobs.ts';
import { useEffect, useRef, useState } from 'react';
import {
  ModelPreviewSettingsDialog,
  loadPreviewSettings,
} from './ModelPreviewSettingsDialog.tsx';
import {
  MODEL_PREVIEW_SETTINGS_PATH,
  modelPreviewCamera,
  type ModelPreviewSettings,
} from '../../model/model-preview-settings.ts';
import { DEFAULT_MODEL_LIGHTING } from '../../model/model-observation-lighting.ts';
import { Box, Code2, Focus, RotateCcw } from 'lucide-react';
import { SourceEditor, type EditorDiagnostic } from './SourceEditor.tsx';
import {
  ModelPreviewRenderer,
  fitModelCamera,
  panModelCamera,
  type ModelCamera,
} from './model-preview-renderer.ts';

import { loadModelTextures } from './model-texture-loader.ts';
import { loadModelMaterials } from './model-material-loader.ts';
import { loadImportedModelTextures } from './model-import-texture-loader.ts';
import type {
  ModelImportPreview,
  ModelImportInspection,
  ModelImportReimport,
} from '../model-import-preview-requests.ts';
export type ImportedModelSummary = Pick<
  ModelImportPreview,
  'descriptorHash' | 'modelId' | 'nodes' | 'materials'
>;

import { pickModelPart, selectedModelGeometry } from './model-picking.ts';
import { ModelGizmo, type ModelGizmoView } from './ModelGizmo.tsx';
import { ControlCageOverlay } from './ControlCageOverlay.tsx';
import { RemeshOverlay } from './RemeshOverlay.tsx';
import { modelPartTransforms } from '../../model/model-geometry.ts';
import type { ModelRecipe } from '../../model/model-types.ts';
import { ControlUvEditor } from './ControlUvEditor.tsx';
import type { ModelPart } from '../../model/model-types.ts';
import { createControlSurfacePreview } from './control-surface-preview.ts';
import type { ControlSelection } from '../../model/control-selection.ts';
import { ModelResourceDialog } from './ModelResourceDialog.tsx';
import type { ModelTransformMode } from '../../model/model-transform-preview.ts';
import {
  boxSelectModelParts,
  toggleModelSelection,
} from './model-box-selection.ts';
import {
  axisModelCamera,
  modelPreviewDimensions,
  type ModelBoundsEntry,
} from './model-viewport-metadata.ts';

export function ModelEditor({
  path,
  activePart,
  recipe,
  animationPaths = [],
  source,
  assets,
  dirty,
  disabled,
  onChange,
  onSave,
  onDelete,
  onDuplicate,
  onReimport,
  onDiagnostics,
  externalConflict,
  onReload,
  selectedPartId,
  selectedPartIds,
  onSelectParts,
  onSelectPart,
  onTransform,
  editing,
  editError,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onCancelEdit,
  imported,
  inspection,
  onImportedPreview,
  controlSelection,
  onControlSelect,
  pathSelection,
  onPathSelect,
}: {
  path: string;
  activePart?: ModelPart;
  recipe?: ModelRecipe | null;
  animationPaths?: string[];
  controlSelection?: ControlSelection | null;
  onControlSelect?: (selection: ControlSelection) => void;
  pathSelection?:
    | import('../../model/control-selection.ts').SweepPathSelection
    | null;
  onPathSelect?: (
    selection: import('../../model/control-selection.ts').SweepPathSelection,
  ) => void;
  source: string;
  assets: Record<string, unknown>[];
  dirty: boolean;
  disabled: boolean;
  onChange: (source: string) => void;
  onSave: () => void;
  onDelete: () => void;
  onDuplicate?: () => void;
  onReimport?: () => void;
  onDiagnostics: (diagnostics: EditorDiagnostic[]) => void;
  externalConflict?: boolean;
  onReload: () => void;
  selectedPartId: string | null;
  selectedPartIds: string[];
  onSelectParts: (ids: string[]) => void;
  onSelectPart: (id: string | null) => void;
  onTransform: (
    operations: unknown[],
    expectedSource: string,
  ) => Promise<boolean>;
  editing: boolean;
  editError: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onCancelEdit: () => void;
  imported?: { importId: string; descriptorHash: string; resourceId: string };
  inspection?: (ModelImportInspection | ModelImportReimport) & {
    preview: NonNullable<ModelImportInspection['preview']>;
  };
  onImportedPreview?: (value: ImportedModelSummary) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const importedCallbackRef = useRef(onImportedPreview);
  useEffect(() => {
    importedCallbackRef.current = onImportedPreview;
  }, [onImportedPreview]);
  const importedId = imported?.importId;
  const importedHash = imported?.descriptorHash;
  const readOnlyModel = !!imported || !!inspection;
  const [importPhase, setImportPhase] = useState('正在读取导入快照…');
  const assetsRef = useRef(assets);
  useEffect(() => {
    assetsRef.current = assets;
  }, [assets]);
  const textureRevision = JSON.stringify(
    assets
      .filter((asset) => asset.kind === 'image' || asset.kind === 'material')
      .map((asset) => [
        asset.id,
        asset.sha256,
        asset.status,
        asset.path,
        asset.bytes,
      ]),
  );
  const rendererRef = useRef<ModelPreviewRenderer | null>(null);
  const cameraRef = useRef<ModelCamera>({
    target: [0, 0, 0],
    distance: 5,
    yaw: Math.PI / 4,
    pitch: Math.PI / 6,
  });
  const geometryRef = useRef<ModelGeometryResult | null>(null);
  const materialSourcesRef = useRef<Map<string, string>>(new Map());
  const [materialFileRevision, setMaterialFileRevision] = useState(0);
  useEffect(
    () =>
      window.aiGameStudio.workspace.onExternalChange((changed) => {
        if (
          changed.startsWith('assets/materials/') ||
          changed === 'assets/asset-manifest.json'
        )
          setMaterialFileRevision((value) => value + 1);
      }),
    [],
  );
  const drawRef = useRef<() => void>(() => {});
  const [previewConfig, setPreviewConfig] =
    useState<ModelPreviewSettings | null>(null);
  const previewConfigRef = useRef<ModelPreviewSettings | null>(null);
  const [previewFile, setPreviewFile] = useState<{
    source: string;
    hash: string;
  } | null>(null);
  const [previewSettingsOpen, setPreviewSettingsOpen] = useState(false);
  const [previewFallback, setPreviewFallback] = useState<ModelPreviewSettings>({
    schemaVersion: '1.0.0',
    displayTransform: 'srgb',
    view: 'perspective',
    focus: { center: [0, 0, 0], radius: 1 },
    lighting: structuredClone(DEFAULT_MODEL_LIGHTING),
  });
  const [previewSettingsError, setPreviewSettingsError] = useState('');
  const reloadPreviewRef = useRef<() => Promise<void>>(async () => {});
  const applyPreview = (settings: ModelPreviewSettings | null) => {
    previewConfigRef.current = settings;
    setPreviewConfig(settings);
    const canvas = canvasRef.current;
    if (settings && canvas) {
      const bounds = canvas.getBoundingClientRect();
      if (bounds.width && bounds.height)
        cameraRef.current = modelPreviewCamera(
          settings,
          bounds.width,
          bounds.height,
        );
    } else if (!settings && geometryRef.current) {
      cameraRef.current = fitModelCamera(geometryRef.current);
    }
    drawRef.current();
  };
  useEffect(() => {
    let active = true,
      epoch = 0;
    const reload = async () => {
      const request = ++epoch;
      try {
        const value = await loadPreviewSettings();
        if (!active || request !== epoch) return;
        setPreviewFile(value);
        setPreviewSettingsError('');
        applyPreview(value?.settings ?? null);
      } catch (reason) {
        if (active && request === epoch)
          setPreviewSettingsError(String(reason));
      }
    };
    reloadPreviewRef.current = reload;
    void reload();
    const off = window.aiGameStudio.workspace.onExternalChange((changed) => {
      if (changed === MODEL_PREVIEW_SETTINGS_PATH) void reload();
    });
    return () => {
      active = false;
      off();
    };
  }, [path]);
  const cancelRef = useRef<() => void>(() => {});
  const revisionRef = useRef(0);
  const [mode, setMode] = useState<'model' | 'source'>('model');
  const [showUv, setShowUv] = useState(false);
  const [controlVertices, setControlVertices] = useState(false);
  const [remeshSession, setRemesh] = useState<{partId:string;source:string;matrix:number[];scene:ModelGeometryResult|null} | null>(null);
  const remesh = remeshSession?.source === source && remeshSession.partId === activePart?.id ? remeshSession : null;
  const [controlKind, setControlKind] = useState<'vertex' | 'edge' | 'face'>(
    'vertex',
  );
  const [resourceOpen, setResourceOpen] = useState<string | null>(null);
  const [buildStatus, setStatus] = useState<
    'loading' | 'ready' | 'failed' | 'cancelled'
  >('loading');
  const [previewSource, setPreviewSource] = useState<string | null>(null);
  const status =
    buildStatus === 'ready' && previewSource !== source
      ? 'loading'
      : buildStatus;
  const [diagnostic, setDiagnostic] = useState<ModelDiagnostic | null>(null);
  const [triangles, setTriangles] = useState(0);
  const [previewBounds, setPreviewBounds] = useState<ModelBoundsEntry[]>([]);
  const dimensions = modelPreviewDimensions(previewBounds, selectedPartIds);
  const [retry, setRetry] = useState(0);
  const [viewportRevision, setViewportRevision] = useState(0);
  const [hasPreview, setHasPreview] = useState(false);
  const selectedRef = useRef(selectedPartIds);
  const [selectionBox, setSelectionBox] = useState<
    [number, number, number, number] | null
  >(null);
  const transformsRef = useRef<Record<string, number[]> | null>(null);
  const [transformMode, setTransformMode] =
    useState<ModelTransformMode>('move');
  const [view, setView] = useState<ModelGizmoView | null>(null);
  const surfaceRequest = useRef<(operations: unknown[] | null) => void>(
    () => {},
  );
  const [surfaceStatus, setSurfaceStatus] = useState('');
  useEffect(() => {
    if (
      mode !== 'model' ||
      (!controlVertices && !remesh) ||
      status !== 'ready' ||
      imported ||
      inspection
    )
      return;
    const renderer = rendererRef.current,
      original = geometryRef.current;
    if (!renderer || !original) return;
    let deformed = false;
    const restore = () => {
      if (deformed && rendererRef.current === renderer) {
        renderer.setDeformedGeometry(original);
        drawRef.current();
      }
      deformed = false;
    };
    const preview = createControlSurfacePreview(
      source,
      (geometry) => {
        renderer.setDeformedGeometry(geometry);
        deformed = true;
        drawRef.current();
        setSurfaceStatus('曲面预览 · 尚未提交');
      },
      (error) => {
        restore();
        setSurfaceStatus(String(error));
      },
      materialSourcesRef.current,
      remesh ? 15_000 : undefined,
    );
    surfaceRequest.current = (operations) => {
      if (operations) {
        setSurfaceStatus('正在更新曲面…');
        preview.request(operations);
      } else {
        preview.cancel();
        restore();
        setSurfaceStatus('');
      }
    };
    return () => {
      surfaceRequest.current = () => {};
      preview.dispose();
      restore();
    };
  }, [
    source,
    mode,
    controlVertices,
    remesh,
    status,
    selectedPartId,
    imported,
    inspection,
    viewportRevision,
  ]);
  useEffect(() => {
    selectedRef.current = selectedPartIds;
    drawRef.current();
  }, [selectedPartIds]);

  // Imperative GPU ownership. Input redraw is coalesced to a single animation frame.
  // GPU/worker initialization reports externally owned lifecycle state, not derived React data.
  // oxlint-disable react/react-compiler
  useEffect(() => {
    if (mode !== 'model' || !canvasRef.current) return;
    const canvas = canvasRef.current;
    let renderer: ModelPreviewRenderer;
    let frame = 0;
    try {
      renderer = new ModelPreviewRenderer(canvas);
    } catch (error) {
      setStatus('failed');
      setDiagnostic({
        code: 'MODEL_VIEWPORT_UNAVAILABLE',
        path: '',
        message: String(error),
      });
      return;
    }
    rendererRef.current = renderer;
    const draw = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const bounds = canvas.getBoundingClientRect();
        renderer.draw(
          cameraRef.current,
          bounds.width * devicePixelRatio,
          bounds.height * devicePixelRatio,
          selectedRef.current,
          transformsRef.current,
          previewConfigRef.current?.lighting,
        );
        const nextView = {
          camera: structuredClone(cameraRef.current),
          width: bounds.width,
          height: bounds.height,
        };
        setView((previous) =>
          JSON.stringify(previous) === JSON.stringify(nextView)
            ? previous
            : nextView,
        );
      });
    };
    drawRef.current = draw;
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    const lost = (event: Event) => {
      event.preventDefault();
      setStatus('failed');
      setDiagnostic({
        code: 'MODEL_VIEWPORT_CONTEXT_LOST',
        path: '',
        message: '图形上下文已丢失，请重试。源文件不受影响。',
      });
    };
    canvas.addEventListener('webglcontextlost', lost);
    const stage = canvas.parentElement!;
    const wheel = (event: WheelEvent) => {
      if (event.target !== canvas && !(event.target instanceof Element && event.target.closest('.control-cage-overlay'))) return;
      event.preventDefault();
      cameraRef.current.distance = Math.max(
        0.001,
        Math.min(
          10_000_000,
          cameraRef.current.distance *
            Math.exp(Math.max(-1, Math.min(1, event.deltaY * 0.001))),
        ),
      );
      draw();
    };
    stage.addEventListener('wheel', wheel, { passive: false });
    draw();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      renderer.dispose();
      stage.removeEventListener('wheel', wheel);
      canvas.removeEventListener('webglcontextlost', lost);
      rendererRef.current = null;
      drawRef.current = () => {};
    };
  }, [mode, viewportRevision]);

  useEffect(() => {
    if (mode !== 'model' || !rendererRef.current) return;
    const revision = ++revisionRef.current;
    setStatus('loading');
    setDiagnostic(null);
    if (
      inspection ||
      (importedId !== undefined && importedHash !== undefined)
    ) {
      let active = true;
      const controller = new AbortController();
      const requestId = crypto.randomUUID();
      const api = window.aiGameStudio.workspace;
      setImportPhase('正在读取导入快照…');
      const unsubscribe = api.onModelImportPreviewProgress((event) => {
        if (active && event.requestId === requestId)
          setImportPhase(
            event.phase === 'reading'
              ? '正在校验模型与贴图…'
              : '正在构建导入几何…',
          );
      });
      const stop = () => {
        active = false;
        controller.abort();
        unsubscribe();
        void api.cancelModelImportPreview(requestId).catch(() => {});
      };
      cancelRef.current = () => {
        stop();
        setStatus('cancelled');
      };
      void (async () => {
        let textures:
          | Awaited<ReturnType<typeof loadImportedModelTextures>>
          | undefined;
        try {
          const result = inspection
            ? {
                ok: true as const,
                value: { ...inspection, ...inspection.preview },
              }
            : await api.modelImportPreview({
                requestId,
                importId: importedId!,
                expectedDescriptorHash: importedHash!,
              });
          if (!active) return;
          if (!result.ok) {
            setDiagnostic({
              code: result.error.code,
              path: (result.error.details as { path?: string })?.path ?? '',
              message: result.error.message,
            });
            setStatus('failed');
            return;
          }
          setImportPhase('正在上传贴图与网格…');
          const model = result.value;
          textures = await loadImportedModelTextures(
            { images: model.images, textures: model.draw.textures },
            controller.signal,
          );
          if (!active) return;
          const geometry = model.draw.geometry;
          rendererRef.current?.setGeometry(geometry, textures.bindings, {
            shadow: previewConfigRef.current?.lighting.shadow,
            samplers: new Map(
              model.draw.textures.map((texture) => [
                texture.resourceId,
                texture.sampler,
              ]),
            ),
            doubleSided: new Map(
              model.draw.materialSettings.map((material) => [
                material.id,
                material.doubleSided,
              ]),
            ),
          });
          transformsRef.current = null;
          if (!geometryRef.current?.bounds && !previewConfigRef.current)
            cameraRef.current = fitModelCamera(geometry);
          geometryRef.current = geometry;
          setPreviewBounds(
            geometry.meshes.map(({ sourcePartId, bounds }) => ({
              sourcePartId,
              bounds,
            })),
          );
          setPreviewSource(source);
          setHasPreview(true);
          setTriangles(geometry.triangleCount);
          if ('descriptorHash' in model)
            importedCallbackRef.current?.({
              descriptorHash: model.descriptorHash,
              modelId: model.modelId,
              nodes: model.nodes,
              materials: model.materials,
            });
          setStatus('ready');
          drawRef.current();
        } catch (error) {
          if (!active) return;
          setStatus('failed');
          setDiagnostic({
            code: 'MODEL_IMPORT_VIEWPORT_FAILED',
            path: '',
            message: String(error),
          });
        } finally {
          textures?.close();
          unsubscribe();
        }
      })();
      return stop;
    }
    // Termination cancels superseded work even while synchronous geometry is running.
    const worker = new Worker(
      new URL('./model-preview.worker.ts', import.meta.url),
      { type: 'module' },
    );
    let active = true;
    const textureAbort = new AbortController();
    const stop = () => {
      active = false;
      textureAbort.abort();
      clearTimeout(timer);
      worker.terminate();
    };
    cancelRef.current = () => {
      stop();
      setStatus('cancelled');
    };
    worker.onmessage = async (
      event: MessageEvent<{
        revision: number;
        geometry?: ModelGeometryResult;
        error?: ModelDiagnostic;
      }>,
    ) => {
      if (!active || event.data.revision !== revision) return;
      clearTimeout(timer);
      worker.terminate();
      if (event.data.error) {
        setDiagnostic(event.data.error);
        setStatus('failed');
        return;
      }
      const geometry = event.data.geometry;
      if (!geometry) {
        setStatus('failed');
        return;
      }
      let textures: Map<string, ImageBitmap> | undefined;
      try {
        textures = await loadModelTextures(
          geometry.materials,
          assetsRef.current,
          async (id, sha256) => {
            const result =
              await window.aiGameStudio.workspace.modelTexturePreview(
                id,
                sha256,
              );
            if (!result.ok) throw new Error(result.error.message);
            return result.value;
          },
          textureAbort.signal,
        );
        if (!active) return;
        rendererRef.current?.setGeometry(geometry, textures, {
          shadow: previewConfigRef.current?.lighting.shadow,
        });
        transformsRef.current = null;
        if (!geometryRef.current?.bounds && !previewConfigRef.current)
          cameraRef.current = fitModelCamera(geometry);
        geometryRef.current = geometry;
        setPreviewBounds(
          geometry.meshes.map(({ sourcePartId, bounds }) => ({
            sourcePartId,
            bounds,
          })),
        );
        setPreviewSource(source);
        setHasPreview(true);
        setTriangles(geometry.triangleCount);
        setStatus('ready');
        drawRef.current();
      } catch (error) {
        if (!active) return;
        setStatus('failed');
        setDiagnostic({
          code: 'MODEL_VIEWPORT_UPLOAD_FAILED',
          path: '',
          message: String(error),
        });
      } finally {
        textures?.forEach((bitmap) => bitmap.close());
      }
    };
    worker.onerror = (event) => {
      if (!active) return;
      stop();
      setStatus('failed');
      setDiagnostic({
        code: 'MODEL_PREVIEW_WORKER_FAILED',
        path: '',
        message: event.message,
      });
    };
    const timer = setTimeout(() => {
      if (active) {
        stop();
        setStatus('failed');
        setDiagnostic({
          code: 'MODEL_PREVIEW_TIMEOUT',
          path: '',
          message: '模型预览超过 15 秒，请检查几何预算或重试。',
        });
      }
    }, 15_000);
    void loadModelMaterials(
      source,
      assetsRef.current,
      async (path) => {
        const result = await window.aiGameStudio.workspace.readText(path);
        if (!result.ok) throw new Error(result.error.message);
        return result.value.source;
      },
      textureAbort.signal,
    )
      .then((materialSources) => {
        if (!active) return;
        materialSourcesRef.current = materialSources;
        worker.postMessage({ source, revision, materialSources });
      })
      .catch((error) => {
        if (!active) return;
        stop();
        setStatus('failed');
        setDiagnostic({
          code: 'MODEL_MATERIAL_LOAD_FAILED',
          path: '',
          message: String(error),
        });
      });
    return stop;
  }, [
    source,
    mode,
    retry,
    textureRevision,
    materialFileRevision,
    importedId,
    importedHash,
    inspection,
    previewConfig,
  ]);
  // oxlint-enable react/react-compiler

  const pointer = useRef<{
    id: number;
    x: number;
    y: number;
    pan: boolean;
    originX: number;
    originY: number;
    moved: boolean;
    box: boolean;
    additive: boolean;
  } | null>(null);
  useEffect(() => {
    if (pointer.current?.box) {
      pointer.current = null;
      setSelectionBox(null);
    }
  }, [source, view, mode]);
  const focus = (all = false) => {
    if (geometryRef.current)
      cameraRef.current = fitModelCamera(
        all
          ? geometryRef.current
          : selectedModelGeometry(geometryRef.current, selectedPartIds),
      );
    drawRef.current();
  };
  return (
    // Delegate viewport shortcuts from its focused canvas and SVG handles; the region itself is not a focus target.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <section
      className="model-editor"
      aria-label="模型文档"
      data-model-status={status}
      data-model-triangles={triangles}
      data-model-kind={
        inspection ? 'inspection' : imported ? 'imported' : 'recipe'
      }
      onKeyDown={(event) => {
        if (
          showUv ||
          event.defaultPrevented ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          editing ||
          readOnlyModel ||
          !(event.target instanceof Element) ||
          !event.target.closest('.model-preview-stage')
        )
          return;
        const shortcut = 'wer'.indexOf(event.key.toLowerCase());
        if (shortcut >= 0) {
          event.preventDefault();
          setTransformMode((['move', 'rotate', 'scale'] as const)[shortcut]);
        }
      }}
    >
      <div
        className="model-editor-toolbar"
        role="toolbar"
        aria-label="模型文档工具"
      >
        <button
          disabled={disabled || !!inspection}
          onClick={() => {
            const bounds = geometryRef.current?.bounds;
            setPreviewFallback(
              previewConfig ?? {
                schemaVersion: '1.0.0',
                displayTransform: 'srgb',
                view: 'perspective',
                focus: {
                  center: bounds
                    ? (bounds.min.map((v, i) => (v + bounds.max[i]) / 2) as [
                        number,
                        number,
                        number,
                      ])
                    : [0, 0, 0],
                  radius: bounds
                    ? Math.max(
                        0.001,
                        Math.hypot(
                          ...bounds.min.map((v, i) => bounds.max[i] - v),
                        ) / 2,
                      )
                    : 1,
                },
                lighting: structuredClone(DEFAULT_MODEL_LIGHTING),
              },
            );
            setPreviewSettingsOpen(true);
          }}
        >
          预览配置
        </button>
        {previewConfig && (
          <button onClick={() => applyPreview(previewConfig)}>
            恢复配置视角
          </button>
        )}
        <button
          aria-pressed={mode === 'model' && !showUv}
          onClick={() => {
            setMode('model');
            setShowUv(false);
          }}
        >
          <Box />
          模型
        </button>
        {!readOnlyModel && (
          <button
            aria-label="UV 工作区"
            aria-pressed={mode === 'model' && showUv}
            disabled={editing}
            onClick={() => {
              setMode('model');
              setControlVertices(false);
              setRemesh(null);
              setShowUv(true);
            }}
          >
            UV
          </button>
        )}
        <button
          aria-pressed={mode === 'source'}
          onClick={() => setMode('source')}
        >
          <Code2 />
          {inspection ? '检查报告' : '源文件'}
        </button>
        {mode === 'model' && (
          <>
            <button
              onClick={() => focus()}
              disabled={status !== 'ready'}
              title="聚焦选中部件，无选择时聚焦全部 (F)"
            >
              <Focus />
              聚焦
            </button>
            <button
              onClick={() => focus(true)}
              disabled={status !== 'ready'}
              title="显示整个模型"
            >
              全部
            </button>
            {(['vertex', 'edge', 'face'] as const).map((kind, index) => (
              <button
                key={kind}
                aria-pressed={
                  controlVertices && controlKind === kind && !readOnlyModel
                }
                disabled={editing || readOnlyModel}
                onClick={() => {
                  setControlKind(kind);
                  setRemesh(null);
                  setControlVertices((value) =>
                    controlKind === kind ? !value : true,
                  );
                }}
              >
                {['控制顶点', '控制边', '控制面'][index]}
              </button>
            ))}
            <button aria-pressed={!!remesh} title="框选三角面，沿曲面引导线重排布线"
              disabled={disabled || editing || readOnlyModel || status !== 'ready' || activePart?.geometry.kind !== 'controlMesh' || !recipe}
              onClick={() => {
                if (remesh) {setRemesh(null);return;}
                if (!recipe || !activePart) return;
                setShowUv(false);setControlVertices(false);
                setRemesh({partId:activePart.id,source,matrix:modelPartTransforms(recipe).get(activePart.id)!,scene:geometryRef.current});
              }}>局部重拓扑</button>
            {(['move', 'rotate', 'scale'] as const).map((tool, index) => (
              <button
                key={tool}
                aria-pressed={
                  !readOnlyModel && !controlVertices && !remesh && transformMode === tool
                }
                title={
                  readOnlyModel
                    ? '导入后请在 Inspector 编辑变换；导入模型的视口变换控件尚未接通'
                    : `变换选中部件 (${'WER'[index]})`
                }
                disabled={editing || readOnlyModel}
                onClick={() => {
                  setControlVertices(false);
                  setRemesh(null);
                  setTransformMode(tool);
                }}
              >
                {['移动', '旋转', '缩放'][index]}
              </button>
            ))}
            <button
              onClick={() => {
                if (
                  diagnostic?.code === 'MODEL_VIEWPORT_CONTEXT_LOST' ||
                  diagnostic?.code === 'MODEL_VIEWPORT_UNAVAILABLE'
                )
                  setViewportRevision((value) => value + 1);
                setRetry((value) => value + 1);
              }}
              disabled={status === 'loading'}
            >
              <RotateCcw />
              重试
            </button>
            {status === 'loading' && (
              <button onClick={() => cancelRef.current()}>取消预览</button>
            )}
          </>
        )}
        <span>
          {inspection
            ? inspection.kind === 'reimport'
              ? '重导入预览 · 尚未应用'
              : '导入前预览 · 尚未写入项目'
            : imported
              ? '导入模型 · Inspector 编辑'
              : dirty
                ? '源文件未保存'
                : '源文件已保存'}
        </span>
        {imported && onReimport && (
          <button
            aria-label="重导入模型"
            disabled={
              disabled ||
              editing ||
              dirty ||
              !!externalConflict ||
              status !== 'ready'
            }
            title="更换源文件，预览身份匹配与编辑保留；已发布资源需另行更新"
            onClick={onReimport}
          >
            重导入
          </button>
        )}
        {onDuplicate && (
          <button
            aria-label="创建独立模型副本"
            disabled={
              disabled ||
              editing ||
              dirty ||
              !!externalConflict ||
              status !== 'ready' ||
              !!inspection
            }
            title={
              imported
                ? '复制源文件、编辑覆盖层和贴图快照；原模型不变，副本需单独发布'
                : '复制已保存配方；图片资源继续共享，副本需单独发布'
            }
            onClick={onDuplicate}
          >
            独立副本
          </button>
        )}
        <button
          aria-label="模型资源发布"
          disabled={
            disabled ||
            editing ||
            status !== 'ready' ||
            !!inspection ||
            (!!imported && !imported.resourceId)
          }
          title={imported ? '发布导入模型及其覆盖层，保留原始来源' : undefined}
          onClick={() =>
            setResourceOpen(
              imported?.resourceId ?? geometryRef.current?.modelId ?? '',
            )
          }
        >
          资源发布
        </button>
        <button
          aria-label="撤销模型修改"
          disabled={disabled || editing || !canUndo || readOnlyModel}
          onClick={onUndo}
        >
          撤销
        </button>
        <button
          aria-label="重做模型修改"
          disabled={disabled || editing || !canRedo || readOnlyModel}
          onClick={onRedo}
        >
          重做
        </button>
        {editing && <button onClick={onCancelEdit}>正在校验修改 · 取消</button>}
      </div>
      {resourceOpen !== null && (
        <ModelResourceDialog
          path={path}
          initialResourceId={resourceOpen}
          dirty={dirty || !!externalConflict || editing}
          onClose={() => setResourceOpen(null)}
        />
      )}
      {editError && (
        <div className="model-preview-conflict" role="alert">
          {editError}
        </div>
      )}
      {externalConflict && (
        <div className="model-preview-conflict" role="alert">
          磁盘模型已被其他操作修改，未保存草稿已保留。保存前请处理冲突。
          <button onClick={onReload}>重新载入磁盘版本</button>
        </div>
      )}
      {previewSettingsError && (
        <div className="model-preview-conflict" role="alert">
          预览配置读取失败，当前画面未同步：{previewSettingsError}
          <button onClick={() => void reloadPreviewRef.current()}>
            重载配置
          </button>
        </div>
      )}
      {mode === 'source' ? (
        <SourceEditor
          path={path}
          source={source}
          dirty={dirty}
          disabled={disabled || readOnlyModel}
          onChange={onChange}
          onSave={onSave}
          onDelete={onDelete}
          onDiagnostics={onDiagnostics}
        />
      ) : (
        <>
          <div
            className="model-preview-stage"
            role="presentation"
            data-uv-workspace={showUv && !readOnlyModel}
              onPointerDown={(event) => {
                const canvas=canvasRef.current;
                if(!canvas || !(event.target instanceof HTMLCanvasElement) || ![0,1,2].includes(event.button))return;
                canvas.focus();
                canvas.setPointerCapture(event.pointerId);
                pointer.current = {
                  id: event.pointerId,
                  x: event.clientX,
                  y: event.clientY,
                  pan: event.button !== 0 || event.shiftKey,
                  originX: event.clientX,
                  originY: event.clientY,
                  moved: false,
                  box: event.button === 0 && (event.ctrlKey || event.metaKey),
                  additive: event.ctrlKey || event.metaKey,
                };
              }}
              onKeyDown={(event) => {
                if (!(event.target instanceof HTMLCanvasElement)) return;
                if (
                  (event.ctrlKey || event.metaKey || event.altKey) &&
                  event.key !== 'Escape'
                )
                  return;
                if (event.key === 'Escape') {
                  event.preventDefault();
                  pointer.current = null;
                  setSelectionBox(null);
                  onSelectPart(null);
                }
                if (event.key.toLowerCase() === 'f') {
                  event.preventDefault();
                  focus();
                }
                if (event.key === '+' || event.key === '-') {
                  event.preventDefault();
                  cameraRef.current.distance *= event.key === '+' ? 0.9 : 1.1;
                  drawRef.current();
                }
                if (
                  ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(
                    event.key,
                  )
                ) {
                  event.preventDefault();
                  cameraRef.current.yaw +=
                    event.key === 'ArrowLeft'
                      ? 0.1
                      : event.key === 'ArrowRight'
                        ? -0.1
                        : 0;
                  cameraRef.current.pitch = Math.max(
                    -1.55,
                    Math.min(
                      1.55,
                      cameraRef.current.pitch +
                        (event.key === 'ArrowUp'
                          ? 0.1
                          : event.key === 'ArrowDown'
                            ? -0.1
                            : 0),
                    ),
                  );
                  drawRef.current();
                }
              }}

          >
            {showUv && !readOnlyModel && (
              <div
                className="model-uv-workspace model-inspector"
                aria-label="中央 UV 工作区"
              >
                {activePart?.geometry.kind === 'controlMesh' ? (
                  <ControlUvEditor
                    key={activePart.id}
                    assets={assets}
                    partId={activePart.id}
                    geometry={activePart.geometry}
                    disabled={disabled || editing || !!externalConflict}
                    onEdit={(operations) => onTransform(operations, source)}
                  />
                ) : (
                  <p>
                    从部件列表选择控制网格以编辑 UV。参数曲面和导入网格的 UV
                    工作流尚未接入此视图。
                  </p>
                )}
              </div>
            )}
            <div
              className="model-axis-navigation"
              role="toolbar"
              aria-label="模型观察方向"
            >
              {(['x', 'y', 'z'] as const).map((axis) => (
                <button
                  key={axis}
                  aria-label={`沿 ${axis.toUpperCase()} 轴观察`}
                  aria-pressed={
                    view?.camera.yaw === (axis === 'x' ? Math.PI / 2 : 0) &&
                    view?.camera.pitch === (axis === 'y' ? Math.PI / 2 : 0)
                  }
                  title={`从 +${axis.toUpperCase()} 方向观察，保留聚焦点与距离`}
                  disabled={status !== 'ready'}
                  onClick={() => {
                    cameraRef.current = axisModelCamera(
                      cameraRef.current,
                      axis,
                    );
                    drawRef.current();
                  }}
                >
                  {axis.toUpperCase()}
                </button>
              ))}
            </div>
            <canvas
              key={viewportRevision}
              ref={canvasRef}
              tabIndex={0}
              aria-label="模型视口：点击选择，Ctrl 点击多选，Ctrl 拖动穿透框选，Escape 取消，拖动旋转，右键或 Shift 拖动平移，滚轮缩放，F 聚焦"
              onContextMenu={(event) => event.preventDefault()}
              onPointerMove={(event) => {
                const start = pointer.current;
                if (!start || start.id !== event.pointerId) return;
                if (
                  !start.moved &&
                  Math.hypot(
                    event.clientX - start.originX,
                    event.clientY - start.originY,
                  ) < 4
                )
                  return;
                start.moved = true;
                if (start.box) {
                  const bounds = event.currentTarget.getBoundingClientRect();
                  setSelectionBox([
                    start.originX - bounds.x,
                    start.originY - bounds.y,
                    event.clientX - bounds.x,
                    event.clientY - bounds.y,
                  ]);
                  return;
                }
                const dx = event.clientX - start.x,
                  dy = event.clientY - start.y;
                start.x = event.clientX;
                start.y = event.clientY;
                if (start.pan)
                  cameraRef.current = panModelCamera(
                    cameraRef.current,
                    dx,
                    dy,
                    event.currentTarget.clientHeight,
                  );
                else {
                  cameraRef.current.yaw -= dx * 0.008;
                  cameraRef.current.pitch = Math.max(
                    -1.55,
                    Math.min(1.55, cameraRef.current.pitch + dy * 0.008),
                  );
                }
                drawRef.current();
              }}
              onPointerUp={(event) => {
                const start = pointer.current;
                if (
                  start?.id === event.pointerId &&
                  start.box &&
                  start.moved &&
                  status === 'ready' &&
                  geometryRef.current
                ) {
                  const bounds = event.currentTarget.getBoundingClientRect();
                  const ids = boxSelectModelParts(
                    geometryRef.current,
                    cameraRef.current,
                    bounds.width,
                    bounds.height,
                    [
                      start.originX - bounds.x,
                      start.originY - bounds.y,
                      event.clientX - bounds.x,
                      event.clientY - bounds.y,
                    ],
                  );
                  onSelectParts([...new Set([...selectedPartIds, ...ids])]);
                }
                if (
                  start?.id === event.pointerId &&
                  !start.moved &&
                  !start.pan &&
                  status === 'ready' &&
                  geometryRef.current
                ) {
                  const bounds = event.currentTarget.getBoundingClientRect();
                  const picked = pickModelPart(
                    geometryRef.current,
                    cameraRef.current,
                    event.clientX - bounds.x,
                    event.clientY - bounds.y,
                    bounds.width,
                    bounds.height,
                  );
                  if (start.additive && picked)
                    onSelectParts(
                      toggleModelSelection(selectedPartIds, picked),
                    );
                  else onSelectPart(picked);
                }
                pointer.current = null;
                setSelectionBox(null);
              }}
              onPointerCancel={() => {
                pointer.current = null;
                setSelectionBox(null);
              }}
              onLostPointerCapture={() => {
                pointer.current = null;
                setSelectionBox(null);
              }}
            />
            {selectionBox && (
              <div
                className="model-selection-box"
                style={{
                  left: Math.min(selectionBox[0], selectionBox[2]),
                  top: Math.min(selectionBox[1], selectionBox[3]),
                  width: Math.abs(selectionBox[2] - selectionBox[0]),
                  height: Math.abs(selectionBox[3] - selectionBox[1]),
                }}
              />
            )}
            {view && !readOnlyModel && controlVertices && (
              <ControlCageOverlay
                key={`${path}:${selectedPartId}:${source}:${controlKind}`}
                source={source}
                partId={selectedPartId}
                view={view}
                disabled={disabled || editing || status !== 'ready'}
                onCommit={onTransform}
                onPreview={(operations) => surfaceRequest.current(operations)}
                previewStatus={surfaceStatus}
                kind={controlKind}
                selection={controlSelection}
                onSelect={onControlSelect}
                pathSelection={pathSelection}
                onPathSelect={onPathSelect}
              />
            )}
            {view && remesh && activePart?.geometry.kind === 'controlMesh' && !readOnlyModel && (
              <RemeshOverlay key={remesh.partId} geometry={activePart.geometry} source={source} partId={activePart.id}
                matrix={remesh.matrix} scene={remesh.scene} view={view}
                paths={animationPaths} resourceIds={assets.filter(a => a.kind === 'mesh' && (a.source as {path?:string}|undefined)?.path === path).map(a=>String(a.id))}
                disabled={disabled || editing || status !== 'ready' || !!externalConflict}
                onSurface={operations=>surfaceRequest.current(operations)} surfaceStatus={surfaceStatus}
                onClose={()=>setRemesh(null)} onCommit={onTransform}/>
            )}
            {view && !readOnlyModel && !controlVertices && !remesh && (
              <ModelGizmo
                source={source}
                partId={selectedPartId}
                partIds={selectedPartIds}
                mode={transformMode}
                view={view}
                disabled={disabled || editing || status !== 'ready'}
                onPreview={(matrices) => {
                  transformsRef.current = matrices;
                  drawRef.current();
                }}
                onCommit={onTransform}
              />
            )}
            {status !== 'ready' && (
              <div
                className="model-preview-notice"
                role={status === 'failed' ? 'alert' : 'status'}
              >
                <strong>
                  {status === 'loading'
                    ? readOnlyModel
                      ? importPhase
                      : '正在构建模型预览…'
                    : status === 'cancelled'
                      ? '预览已取消'
                      : '模型预览不可用'}
                </strong>
                {diagnostic && (
                  <span>
                    {diagnostic.code} {diagnostic.path} · {diagnostic.message}
                  </span>
                )}
                {hasPreview && (
                  <span>当前画面为旧预览，不代表最新源文件。</span>
                )}
              </div>
            )}
            {status === 'ready' && triangles === 0 && (
              <div className="model-preview-notice">
                {readOnlyModel
                  ? '导入模型没有可绘制网格；删除后可在 Inspector 撤销，或检查源文件与场景选择。'
                  : '空模型 · 从左侧部件面板添加几何体'}
              </div>
            )}
          </div>
          <div className="model-preview-status">
            <span
              className="model-dimensions"
              title={`${dimensions ? `${dimensions.scope}尺寸 XYZ：${dimensions.size.map((value) => Number(value.toPrecision(6))).join(' × ')} 米。` : ''}已构建预览的轴对齐包围尺寸；拖动提交后更新，含选中部件的全部阵列实例，不是物理精度认证。`}
            >
              {status !== 'ready' ? '旧预览 · ' : ''}
              {dimensions
                ? `${dimensions.scope}尺寸 XYZ：${dimensions.size.map((value) => Number(value.toPrecision(6))).join(' × ')} 米`
                : '空模型 · 无尺寸'}
            </span>
            <span
              title={`${triangles} 三角形 · 米 · Y 向上 · 已选 ${selectedPartIds.length} 部件；Inspector 编辑活动部件，组合操作作用于所选部件；模型 Gizmo 旋转/缩放各自原点。`}
            >
              {triangles} 三角形 · 米 · Y 向上 · 已选 {selectedPartIds.length}{' '}
              部件
              {selectedPartIds.length > 1
                ? imported
                  ? '（Inspector 编辑活动部件；组合操作作用于所选部件）'
                  : '（Inspector 编辑活动部件；Gizmo 同步移动，旋转/缩放各自原点）'
                : ''}
            </span>
            <span title="Ctrl 点击多选/拖动穿透框选 · Esc 取消 · 拖动旋转 · Shift 平移 · F 聚焦">
              Ctrl 点击多选/拖动穿透框选 · Esc 取消 · 拖动旋转 · Shift 平移 · F
              聚焦
            </span>
          </div>
        </>
      )}
      {previewSettingsOpen && (
        <ModelPreviewSettingsDialog
          initial={previewFile}
          fallback={previewFallback}
          onPreview={applyPreview}
          onSaved={() => reloadPreviewRef.current()}
          onClose={() => {
            setPreviewSettingsOpen(false);
            void reloadPreviewRef.current();
          }}
        />
      )}
    </section>
  );
}
