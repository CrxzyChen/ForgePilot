import type { ModelGeometryResult } from '../../contracts/model-geometry.ts';
import type { MaterialSource } from '../../contracts/material-source.ts';
import { useEffect, useRef, useState } from 'react';
import { parseMaterialSource } from '../../model/material-source.ts';
import { MATERIAL_TEXTURE_CHANNELS } from '../../model/material-textures.ts';
import {
  ModelPreviewRenderer,
  fitModelCamera,
} from './model-preview-renderer.ts';
import { loadModelTextures } from './model-texture-loader.ts';
import { SourceEditor } from './SourceEditor.tsx';

import './material-editor.css';
import { loadPreviewSettings } from './ModelPreviewSettingsDialog.tsx';
import {
  MODEL_PREVIEW_SETTINGS_PATH,
  modelPreviewCamera,
  type ModelPreviewSettings,
} from '../../model/model-preview-settings.ts';
import {
  MATERIAL_GENERATION_CHANNELS,
  type MaterialGenerationChannel,
} from './material-generation-request.ts';

function MaterialField({
  label,
  value,
  disabled,
  commit,
  numeric = false,
  max = 1,
  min = 0,
  validate,
}: {
  label: string;
  value: string;
  disabled: boolean;
  commit: (value: string) => void;
  numeric?: boolean;
  max?: number;
  min?: number;
  validate?: (value: string) => string | null;
}) {
  const [draft, setDraft] = useState(value),
    [error, setError] = useState('');
  const apply = () => {
    if (disabled) return;
    const valid = numeric
      ? draft.trim() !== '' &&
        Number.isFinite(Number(draft)) &&
        Number(draft) >= min &&
        Number(draft) <= max
      : draft.trim().length > 0 && draft.length <= 256;
    if (!valid) {
      setError(
        numeric
          ? `请输入 ${min} 到 ${max} 的数值。`
          : '名称不能为空，且最多 256 字符。',
      );
      return;
    }
    const customError = validate?.(draft);
    if (customError) {
      setError(customError);
      return;
    }
    setError('');
    if (draft !== value) commit(draft);
  };
  return (
    <label className="model-property">
      <span>{label}</span>
      <input
        aria-label={label}
        aria-invalid={!!error}
        inputMode={numeric ? 'decimal' : undefined}
        disabled={disabled}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          setError('');
        }}
        onBlur={apply}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            setDraft(value);
            setError('');
          }
        }}
      />
      {error && <span role="alert">{error}</span>}
    </label>
  );
}

export function MaterialEditor({
  path,
  source,
  assets,
  disabled,
  dirty,
  conflict,
  onChange,
  onSave,
  onReload,
  onDelete,
  onGenerate,
  modelPaths,
  canUndo,
  canRedo,
  historyTruncated,
  onUndo,
  onRedo,
}: {
  path: string;
  source: string;
  assets: Record<string, unknown>[];
  disabled: boolean;
  dirty: boolean;
  conflict: boolean;
  onChange: (source: string) => void;
  onSave: () => void;
  onReload: () => void;
  onDelete: () => void;
  onGenerate: (name: string, channel: MaterialGenerationChannel) => void;
  modelPaths: string[];
  canUndo: boolean;
  canRedo: boolean;
  historyTruncated: boolean;
  onUndo: () => void;
  onRedo: () => void;
}) {
  const [mode, setMode] = useState<'material' | 'source'>('material'),
    [status, setStatus] = useState('正在加载预览…');
  const canvas = useRef<HTMLCanvasElement>(null);
  const [previewShape, setPreviewShape] = useState<
    'sphere' | 'plane' | 'box' | 'project'
  >('sphere');
  const [previewModelPath, setPreviewModelPath] = useState('');
  const [previewRefresh, setPreviewRefresh] = useState(0);
  const [previewSettings, setPreviewSettings] =
    useState<ModelPreviewSettings | null>(null);
  const [previewSettingsError, setPreviewSettingsError] = useState('');
  const [previewSettingsLoading, setPreviewSettingsLoading] = useState(true);
  const reloadSettingsRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    let active = true,
      epoch = 0;
    const reload = async () => {
      const request = ++epoch;
      setPreviewSettingsLoading(true);
      try {
        const value = await loadPreviewSettings();
        if (!active || request !== epoch) return;
        setPreviewSettings(value?.settings ?? null);
        setPreviewSettingsError('');
      } catch (reason) {
        if (active && request === epoch)
          setPreviewSettingsError(String(reason));
      } finally {
        if (active && request === epoch) setPreviewSettingsLoading(false);
      }
    };
    reloadSettingsRef.current = reload;
    void reload();
    const off = window.aiGameStudio.workspace.onExternalChange((changed) => {
      if (changed === MODEL_PREVIEW_SETTINGS_PATH) void reload();
    });
    return () => {
      active = false;
      off();
    };
  }, [path]);
  const modelPathAvailable = modelPaths.includes(previewModelPath);
  const [generationChannel, setGenerationChannel] =
    useState<MaterialGenerationChannel>('baseColorTexture');
  let material: MaterialSource | null = null,
    error = '';
  try {
    material = parseMaterialSource(source);
  } catch (reason) {
    error = String(reason);
  }
  const assetRevision = JSON.stringify(
    assets.map((a) => [a.id, a.sha256, a.status]),
  );
  const assetsRef = useRef(assets);
  useEffect(() => {
    assetsRef.current = assets;
  }, [assets]);
  // GPU initialization/loading status follows the imperative renderer lifecycle.
  // oxlint-disable react/react-compiler
  useEffect(() => {
    if (mode !== 'material' || !canvas.current) return;
    let renderer: ModelPreviewRenderer;
    try {
      renderer = new ModelPreviewRenderer(canvas.current);
    } catch (reason) {
      setStatus(String(reason));
      return;
    }
    const controller = new AbortController(),
      worker = new Worker(
        new URL('./model-preview.worker.ts', import.meta.url),
        { type: 'module' },
      );
    let active = true,
      geometry: ModelGeometryResult | undefined;
    const draw = () => {
      if (geometry && canvas.current) {
        const rect = canvas.current.getBoundingClientRect();
        renderer.draw(
          previewSettings && previewShape === 'project'
            ? modelPreviewCamera(previewSettings, rect.width, rect.height)
            : previewShape === 'plane'
              ? { ...fitModelCamera(geometry), yaw: 0, pitch: 0 }
              : fitModelCamera(geometry),
          rect.width * devicePixelRatio,
          rect.height * devicePixelRatio,
          [],
          null,
          previewSettings?.lighting,
        );
      }
    };
    const observer = new ResizeObserver(draw);
    observer.observe(canvas.current);
    const timer = setTimeout(() => {
      if (active) {
        controller.abort();
        worker.terminate();
        setStatus('预览超时；请修改材质或重新打开文档。');
      }
    }, 15000);
    const fail = (reason: unknown) => {
      if (active) {
        clearTimeout(timer);
        setStatus(`预览失败：${String(reason)}`);
      }
    };
    worker.onerror = (event) => fail(event.message);
    worker.onmessage = async (event) => {
      let textures: Map<string, ImageBitmap> | undefined;
      try {
        if (event.data.error) throw new Error(event.data.error.message);
        const result = event.data.geometry as ModelGeometryResult;
        textures = await loadModelTextures(
          result.materials,
          assetsRef.current,
          async (id, hash) => {
            const response =
              await window.aiGameStudio.workspace.modelTexturePreview(id, hash);
            if (!response.ok) throw new Error(response.error.message);
            return response.value;
          },
          controller.signal,
        );
        if (!active) return;
        renderer.setGeometry(result, textures, {
          shadow: previewSettings?.lighting.shadow,
        });
        geometry = result;
        draw();
        clearTimeout(timer);
        setStatus(
          previewShape === 'project'
            ? '预览就绪 · 磁盘模型，全部材质槽临时替换'
            : '预览就绪 · 与模型视口共用渲染器',
        );
      } catch (reason) {
        fail(reason);
      } finally {
        textures?.forEach((t) => t.close());
      }
    };
    try {
      const value = parseMaterialSource(source);
      setStatus('正在加载预览…');
      const { materialId, schemaVersion: _schema, ...surface } = value;
      if (previewShape === 'project') {
        if (!modelPathAvailable)
          throw new Error('请选择可用的项目 .model.json 模型。');
        void window.aiGameStudio.workspace
          .readText(previewModelPath)
          .then((result) => {
            if (!active || controller.signal.aborted) return;
            if (!result.ok) {
              fail(result.error.message);
              return;
            }
            worker.postMessage({
              revision: 0,
              source: result.value.source,
              previewMaterialSource: source,
            });
          })
          .catch(fail);
      } else
        worker.postMessage({
          revision: 0,
          source: JSON.stringify({
            schemaVersion: '1.1.0',
            generatorVersion: 'forgepilot-static-2',
            modelId: 'model:material-preview',
            name: 'Material preview',
            units: 'meters',
            coordinateSystem: 'right-handed-y-up',
            parameters: [],
            materials: [{ ...surface, id: materialId }],
            parts: [
              {
                id: 'part:preview',
                name: `Preview ${previewShape}`,
                parentId: null,
                materialId: value.materialId,
                geometry:
                  previewShape === 'plane'
                    ? { kind: 'plane', size: [2, 2] }
                    : previewShape === 'box'
                      ? { kind: 'box', size: [2, 2, 2] }
                      : { kind: 'sphere', radius: 1, segments: 32, rings: 16 },
                transform: {
                  translation: [0, 0, 0],
                  rotation:
                    previewShape === 'plane'
                      ? [Math.SQRT1_2, 0, 0, Math.SQRT1_2]
                      : [0, 0, 0, 1],
                  scale: [1, 1, 1],
                },
              },
            ],
          }),
        });
    } catch (reason) {
      fail(reason);
    }
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
      worker.terminate();
      observer.disconnect();
      renderer.dispose();
    };
  }, [
    source,
    mode,
    assetRevision,
    previewShape,
    previewModelPath,
    modelPathAvailable,
    previewRefresh,
    previewSettings,
  ]);
  // oxlint-enable react/react-compiler
  const update = (patch: Partial<MaterialSource>) => {
    if (material)
      onChange(JSON.stringify({ ...material, ...patch }, null, 2) + '\n');
  };
  return (
    <div
      className="material-document"
      aria-label="共享材质编辑器"
      onKeyDownCapture={(event) => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
        const key = event.key.toLowerCase();
        if (key !== 'z' && key !== 'y') return;
        // Numeric/name fields keep native text undo until their value is committed.
        if (
          mode === 'material' &&
          event.target instanceof Element &&
          event.target.closest('input,textarea')
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        if (disabled || conflict) return;
        if (key === 'y' || event.shiftKey) {
          if (canRedo) onRedo();
        } else if (canUndo) onUndo();
      }}
    >
      <div className="model-editor-toolbar">
        <button
          aria-pressed={mode === 'material'}
          onClick={() => setMode('material')}
        >
          材质
        </button>
        <button
          aria-pressed={mode === 'source'}
          onClick={() => setMode('source')}
        >
          源文件
        </button>
        <button
          disabled={disabled || !!error || conflict || !dirty}
          onClick={onSave}
        >
          保存材质
        </button>
        <span>{dirty ? '源文件未保存' : '源文件已保存'}</span>
        <button
          aria-label="撤销材质修改"
          disabled={disabled || conflict || !canUndo}
          onClick={onUndo}
        >
          撤销
        </button>
        <button
          aria-label="重做材质修改"
          disabled={disabled || conflict || !canRedo}
          onClick={onRedo}
        >
          重做
        </button>
        {historyTruncated && (
          <span title="历史最多保留 64 步、16 MiB；关闭文档或载入外部版本会清空历史。">
            较早历史已释放
          </span>
        )}
      </div>
      {conflict && (
        <div className="model-preview-conflict" role="alert">
          磁盘版本已变化，请先载入后再编辑。
          <button disabled={disabled} onClick={onReload}>
            载入磁盘版本
          </button>
        </div>
      )}
      {mode === 'source' ? (
        <SourceEditor
          path={path}
          source={source}
          dirty={dirty}
          disabled={disabled || conflict}
          onChange={onChange}
          onSave={onSave}
          onDelete={onDelete}
          onDiagnostics={() => {}}
        />
      ) : (
        <div className="material-document-body">
          <section className="material-document-preview">
            <label className="model-property model-inspector">
              <span>项目模型预览（不写入绑定）</span>
              <select
                aria-label="材质预览项目模型"
                value={previewModelPath}
                onChange={(event) => {
                  setPreviewModelPath(event.target.value);
                  if (event.target.value) setPreviewShape('project');
                }}
              >
                <option value="">选择 .model.json</option>
                {modelPaths.map((modelPath) => (
                  <option key={modelPath} value={modelPath}>
                    {modelPath}
                  </option>
                ))}
                {previewModelPath && !modelPathAvailable && (
                  <option value={previewModelPath}>
                    不可用：{previewModelPath}
                  </option>
                )}
              </select>
            </label>
            <div
              className="model-editor-toolbar"
              role="toolbar"
              aria-label="材质预览形状"
            >
              {(['sphere', 'plane', 'box'] as const).map((shape) => (
                <button
                  key={shape}
                  aria-label={`材质预览${{ sphere: '球体', plane: '平面', box: '方盒' }[shape]}`}
                  aria-pressed={previewShape === shape}
                  onClick={() => setPreviewShape(shape)}
                >
                  {{ sphere: '球体', plane: '平面', box: '方盒' }[shape]}
                </button>
              ))}
              <button
                aria-label="刷新材质项目模型预览"
                disabled={!modelPathAvailable}
                aria-pressed={previewShape === 'project'}
                onClick={() => {
                  setPreviewShape('project');
                  setPreviewRefresh((value) => value + 1);
                }}
              >
                重读项目模型
              </button>
              <button
                aria-label="重载材质预览配置"
                disabled={previewSettingsLoading}
                onClick={() => void reloadSettingsRef.current()}
                title="读取 settings/model-preview.json；不修改材质或场景"
              >
                {previewSettingsLoading ? '读取配置…' : '重载预览配置'}
              </button>
            </div>
            <div
              className="material-preview-settings-state"
              role={previewSettingsError ? 'alert' : 'status'}
            >
              {previewSettingsError
                ? `预览配置未同步，保留上次有效画面设置：${previewSettingsError}`
                : previewSettingsLoading
                  ? '正在读取项目预览配置…'
                  : previewSettings
                    ? previewShape === 'project'
                      ? '项目灯光与相机 · sRGB'
                      : '项目灯光 · 标准形状构图 · sRGB'
                    : '默认预览灯光与构图 · sRGB'}
            </div>
            <canvas
              ref={canvas}
              aria-label="材质预览"
              data-preview-shape={previewShape}
            />
            <output>{status}</output>
          </section>
          <section className="model-inspector material-document-fields">
            {error ? (
              <p role="alert">{error}。切换源文件修复。</p>
            ) : (
              material && (
                <>
                  <h3>共享材质</h3>
                  <p>{material.materialId}</p>
                  <label className="model-property">
                    <span>生成贴图通道</span>
                    <select
                      aria-label="材质生成通道"
                      value={generationChannel}
                      disabled={disabled || conflict}
                      onChange={(event) =>
                        setGenerationChannel(
                          event.target.value as MaterialGenerationChannel,
                        )
                      }
                    >
                      {Object.entries(MATERIAL_GENERATION_CHANNELS).map(
                        ([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <button
                    aria-label="为材质生成贴图"
                    disabled={disabled || conflict}
                    onClick={() =>
                      onGenerate(material!.name, generationChannel)
                    }
                  >
                    生成该通道贴图…
                  </button>
                  <p>
                    在左侧生成面板编辑要求并提交。审阅候选、应用导入后，在下方通道选择新资源并保存；不会自动替换现有贴图。数据贴图须检查通道和方向。
                  </p>
                  <MaterialField
                    key={`name:${material.name}`}
                    label="共享材质名称"
                    value={material.name}
                    disabled={disabled || conflict}
                    commit={(name) => update({ name })}
                  />
                  {material.baseColor.map((value, index) => (
                    <MaterialField
                      key={`${index}:${value}`}
                      label={`材质通道 ${'RGBA'[index]}`}
                      value={String(value)}
                      numeric
                      disabled={disabled || conflict}
                      commit={(text) => {
                        const color = [
                          ...material!.baseColor,
                        ] as MaterialSource['baseColor'];
                        color[index] = Number(text);
                        update({ baseColor: color });
                      }}
                    />
                  ))}
                  {(material.emissiveFactor ?? [0, 0, 0]).map(
                    (value, index) => (
                      <MaterialField
                        key={`emission:${index}:${value}`}
                        label={`自发光颜色 ${'RGB'[index]}`}
                        value={String(value)}
                        numeric
                        disabled={disabled || conflict}
                        commit={(text) => {
                          const color = [
                            ...(material!.emissiveFactor ?? [0, 0, 0]),
                          ] as [number, number, number];
                          color[index] = Number(text);
                          update({ emissiveFactor: color });
                        }}
                      />
                    ),
                  )}
                  <p className="model-diagnostic">
                    自发光为线性 RGB 0–1，乘以自发光贴图的 sRGB
                    解码颜色；不产生泛光，也不照亮其他物体。自发光颜色为零时贴图不发亮。
                  </p>
                  {MATERIAL_TEXTURE_CHANNELS.map((channel) => (
                    <label key={channel} className="model-property">
                      <span>
                        {channel === 'baseColorTexture'
                          ? '底色贴图'
                          : '自发光贴图'}
                      </span>
                      <select
                        aria-label={
                          channel === 'baseColorTexture'
                            ? '共享材质底色贴图'
                            : '共享材质自发光贴图'
                        }
                        disabled={disabled || conflict}
                        value={material![channel]?.resourceId ?? ''}
                        onChange={(event) =>
                          update({
                            [channel]: event.target.value
                              ? { resourceId: event.target.value }
                              : undefined,
                          })
                        }
                      >
                        <option value="">无贴图</option>
                        {material![channel] &&
                          !assets.some(
                            (a) => a.id === material![channel]!.resourceId,
                          ) && (
                            <option value={material![channel]!.resourceId}>
                              不可用：{material![channel]!.resourceId}
                            </option>
                          )}
                        {assets
                          .filter(
                            (a) =>
                              a.kind === 'image' &&
                              a.status === 'ready' &&
                              ['image/png', 'image/jpeg'].includes(
                                String(a.mime),
                              ),
                          )
                          .map((a) => (
                            <option key={String(a.id)} value={String(a.id)}>
                              {String(a.id)}
                            </option>
                          ))}
                      </select>
                    </label>
                  ))}
                  <label className="model-property">
                    <span>法线贴图</span>
                    <select
                      aria-label="共享材质法线贴图"
                      disabled={disabled || conflict}
                      value={material.normalTexture?.resourceId ?? ''}
                      onChange={(event) =>
                        update({
                          normalTexture: event.target.value
                            ? {
                                resourceId: event.target.value,
                                scale: material!.normalTexture?.scale ?? 1,
                              }
                            : undefined,
                        })
                      }
                    >
                      <option value="">无贴图</option>
                      {material.normalTexture &&
                        !assets.some(
                          (a) => a.id === material!.normalTexture!.resourceId,
                        ) && (
                          <option value={material.normalTexture.resourceId}>
                            不可用：{material.normalTexture.resourceId}
                          </option>
                        )}
                      {assets
                        .filter(
                          (a) =>
                            a.kind === 'image' &&
                            a.status === 'ready' &&
                            ['image/png', 'image/jpeg'].includes(
                              String(a.mime),
                            ),
                        )
                        .map((a) => (
                          <option key={String(a.id)} value={String(a.id)}>
                            {String(a.id)}
                          </option>
                        ))}
                    </select>
                  </label>
                  <MaterialField
                    key={`normal:${material.normalTexture?.resourceId}:${material.normalTexture?.scale ?? 1}`}
                    label="法线强度"
                    value={String(material.normalTexture?.scale ?? 1)}
                    numeric
                    max={4}
                    disabled={disabled || conflict || !material.normalTexture}
                    commit={(value) =>
                      update({
                        normalTexture: {
                          ...material!.normalTexture!,
                          scale: Number(value),
                        },
                      })
                    }
                  />
                  <p className="model-diagnostic">
                    切线空间法线使用线性 RGB，忽略透明度；强度 0 关闭、1
                    为原始强度，最大 4。需要有效
                    UV0，只改变光照细节，不改变轮廓或修复网格。
                  </p>
                  <label className="model-property">
                    <span>表面可见性</span>
                    <select
                      aria-label="材质双面设置"
                      disabled={disabled || conflict}
                      value={material.doubleSided ? 'double' : 'single'}
                      onChange={(event) =>
                        update({ doubleSided: event.target.value === 'double' })
                      }
                    >
                      <option value="single">单面 · 剔除背面</option>
                      <option value="double">双面 · 显示两侧</option>
                    </select>
                  </label>
                  <label className="model-property">
                    <span>透明模式</span>
                    <select
                      aria-label="材质透明模式"
                      disabled={disabled || conflict}
                      value={material.alphaMode ?? 'OPAQUE'}
                      onChange={(event) =>
                        update({
                          alphaMode: event.target.value as
                            | 'OPAQUE'
                            | 'MASK'
                            | 'BLEND',
                          alphaCutoff:
                            event.target.value === 'MASK'
                              ? (material!.alphaCutoff ?? 0.5)
                              : undefined,
                        })
                      }
                    >
                      <option value="OPAQUE">不透明</option>
                      <option value="MASK">透明裁切</option>
                      <option value="BLEND">透明混合</option>
                    </select>
                  </label>
                  {material.alphaMode === 'BLEND' && (
                    <p className="model-diagnostic">
                      底色 A 与贴图 alpha
                      相乘；按部件深度排序，相交透明面可能有误差。不投射不透明阴影，暂不兼容描边。
                    </p>
                  )}
                  {material.alphaMode === 'MASK' && (
                    <MaterialField
                      key={`cutoff:${material.alphaCutoff ?? 0.5}`}
                      label="透明裁切阈值"
                      value={String(material.alphaCutoff ?? 0.5)}
                      numeric
                      disabled={disabled || conflict}
                      commit={(value) => update({ alphaCutoff: Number(value) })}
                    />
                  )}
                  <label className="model-property">
                    <span>着色方式</span>
                    <select
                      aria-label="材质着色方式"
                      disabled={disabled || conflict}
                      value={
                        material.pbr
                          ? 'pbr'
                          : material.toon
                            ? 'toon'
                            : 'diffuse'
                      }
                      onChange={(event) =>
                        update({
                          pbr:
                            event.target.value === 'pbr'
                              ? { metallic: 0, roughness: 0.5 }
                              : undefined,
                          metallicRoughnessTexture:
                            event.target.value === 'pbr'
                              ? material.metallicRoughnessTexture
                              : undefined,
                          toon:
                            event.target.value === 'toon'
                              ? {
                                  threshold: 0.5,
                                  softness: 0.05,
                                  shadowColor: [0.35, 0.3, 0.45],
                                }
                              : undefined,
                        })
                      }
                    >
                      <option value="diffuse">基础漫反射</option>
                      <option value="toon">Toon · 分段明暗</option>
                      <option value="pbr">PBR · 金属／粗糙度</option>
                    </select>
                  </label>
                  {material.pbr && (
                    <>
                      <MaterialField
                        key={`metallic:${material.pbr.metallic}`}
                        label="金属度"
                        numeric
                        value={String(material.pbr.metallic)}
                        disabled={disabled || conflict}
                        commit={(value) =>
                          update({
                            pbr: { ...material!.pbr!, metallic: Number(value) },
                          })
                        }
                      />
                      <MaterialField
                        key={`roughness:${material.pbr.roughness}`}
                        label="粗糙度"
                        numeric
                        value={String(material.pbr.roughness)}
                        disabled={disabled || conflict}
                        commit={(value) =>
                          update({
                            pbr: {
                              ...material!.pbr!,
                              roughness: Number(value),
                            },
                          })
                        }
                      />
                      <label className="model-property">
                        <span>金属／粗糙度贴图</span>
                        <select
                          aria-label="共享材质金属粗糙度贴图"
                          disabled={disabled || conflict}
                          value={
                            material.metallicRoughnessTexture?.resourceId ?? ''
                          }
                          onChange={(event) =>
                            update({
                              metallicRoughnessTexture: event.target.value
                                ? { resourceId: event.target.value }
                                : undefined,
                            })
                          }
                        >
                          <option value="">无贴图</option>
                          {material.metallicRoughnessTexture &&
                            !assets.some(
                              (a) =>
                                a.id ===
                                material.metallicRoughnessTexture!.resourceId,
                            ) && (
                              <option
                                value={
                                  material.metallicRoughnessTexture.resourceId
                                }
                              >
                                不可用：
                                {material.metallicRoughnessTexture.resourceId}
                              </option>
                            )}
                          {assets
                            .filter(
                              (a) =>
                                a.kind === 'image' &&
                                a.status === 'ready' &&
                                ['image/png', 'image/jpeg'].includes(
                                  String(a.mime),
                                ),
                            )
                            .map((a) => (
                              <option key={String(a.id)} value={String(a.id)}>
                                {String(a.id)}
                              </option>
                            ))}
                        </select>
                      </label>
                      <p className="model-diagnostic">
                        贴图以线性数据读取：G × 粗糙度，B × 金属度，忽略
                        R/A。关闭 PBR
                        会移除此通道。当前只有直接光照，尚无环境反射，金属暗部可能很黑。
                      </p>
                    </>
                  )}
                  <label className="model-property">
                    <span>AO 贴图</span>
                    <select
                      aria-label="共享材质 AO 贴图"
                      disabled={disabled || conflict}
                      value={material.occlusionTexture?.resourceId ?? ''}
                      onChange={(event) =>
                        update({
                          occlusionTexture: event.target.value
                            ? {
                                resourceId: event.target.value,
                                strength:
                                  material.occlusionTexture?.strength ?? 1,
                              }
                            : undefined,
                        })
                      }
                    >
                      <option value="">无贴图</option>
                      {material.occlusionTexture &&
                        !assets.some(
                          (a) => a.id === material.occlusionTexture!.resourceId,
                        ) && (
                          <option value={material.occlusionTexture.resourceId}>
                            不可用：{material.occlusionTexture.resourceId}
                          </option>
                        )}
                      {assets
                        .filter(
                          (a) =>
                            a.kind === 'image' &&
                            a.status === 'ready' &&
                            ['image/png', 'image/jpeg'].includes(
                              String(a.mime),
                            ),
                        )
                        .map((a) => (
                          <option key={String(a.id)} value={String(a.id)}>
                            {String(a.id)}
                          </option>
                        ))}
                    </select>
                  </label>
                  {material.occlusionTexture && (
                    <MaterialField
                      key={`ao:${material.occlusionTexture.strength ?? 1}`}
                      label="AO 强度"
                      numeric
                      value={String(material.occlusionTexture.strength ?? 1)}
                      disabled={disabled || conflict}
                      commit={(value) =>
                        update({
                          occlusionTexture: {
                            ...material!.occlusionTexture!,
                            strength: Number(value),
                          },
                        })
                      }
                    />
                  )}
                  <p className="model-diagnostic">
                    AO 读取线性红通道，强度
                    0–1，仅影响环境底光，不修改直接光照、自发光或轮廓。
                  </p>
                  {material.toon && (
                    <>
                      <label className="model-property">
                        <span>Toon 明暗分段</span>
                        <select
                          aria-label="Toon 明暗分段"
                          disabled={disabled || conflict}
                          value={material.toon.bands ?? 2}
                          onChange={(event) =>
                            update({
                              toon: {
                                ...material!.toon!,
                                bands: Number(event.target.value),
                              },
                            })
                          }
                        >
                          {[2, 3, 4, 5, 6, 7, 8].map((bands) => (
                            <option key={bands} value={bands}>
                              {bands} 段
                            </option>
                          ))}
                        </select>
                      </label>
                      {(['threshold', 'softness'] as const).map(
                        (field, index) => (
                          <MaterialField
                            key={`toon:${field}:${material.toon![field]}`}
                            label={
                              index === 0 ? 'Toon 明暗阈值' : 'Toon 过渡柔化'
                            }
                            value={String(material.toon![field])}
                            numeric
                            disabled={disabled || conflict}
                            commit={(value) =>
                              update({
                                toon: {
                                  ...material!.toon!,
                                  [field]: Number(value),
                                },
                              })
                            }
                          />
                        ),
                      )}
                      {material.toon.shadowColor.map((value, index) => (
                        <MaterialField
                          key={`shadow:${index}:${value}`}
                          label={`Toon 阴影色 ${'RGB'[index]}`}
                          value={String(value)}
                          numeric
                          disabled={disabled || conflict}
                          commit={(text) => {
                            const color = [...material!.toon!.shadowColor] as [
                              number,
                              number,
                              number,
                            ];
                            color[index] = Number(text);
                            update({
                              toon: { ...material!.toon!, shadowColor: color },
                            });
                          }}
                        />
                      ))}
                      <label className="model-property">
                        <span>Toon 明暗方向来源</span>
                        <select
                          aria-label="Toon 明暗方向来源"
                          disabled={disabled || conflict}
                          value={
                            material.toon.lightDirection ? 'local' : 'scene'
                          }
                          onChange={(event) =>
                            update({
                              toon: {
                                ...material.toon!,
                                lightDirection:
                                  event.target.value === 'local'
                                    ? [0, 0, 1]
                                    : undefined,
                              },
                            })
                          }
                        >
                          <option value="scene">跟随场景灯光</option>
                          <option value="local">材质局部方向</option>
                        </select>
                      </label>
                      {material.toon.lightDirection?.map((value, index) => (
                        <MaterialField
                          key={`direction:${index}:${value}`}
                          label={`Toon 局部方向 ${'XYZ'[index]}`}
                          value={String(value)}
                          numeric
                          min={-1}
                          max={1}
                          disabled={disabled || conflict}
                          validate={(text) => {
                            const direction = [
                              ...material.toon!.lightDirection!,
                            ];
                            direction[index] = Number(text);
                            return Math.hypot(...direction) < 1e-8
                              ? '方向不能为零；请先设置另一个轴。'
                              : null;
                          }}
                          commit={(text) => {
                            const direction = [
                              ...material.toon!.lightDirection!,
                            ] as [number, number, number];
                            direction[index] = Number(text);
                            update({
                              toon: {
                                ...material.toon!,
                                lightDirection: direction,
                              },
                            });
                          }}
                        />
                      ))}
                      <p>
                        局部方向指向亮面，基于模型资源坐标并随场景对象变换。仅控制此材质的明暗分段，不旋转真实灯光或投影阴影；清除后跟随场景灯光。
                      </p>
                    </>
                  )}
                  <label className="model-property">
                    <span>轮廓描边</span>
                    <select
                      aria-label="材质轮廓描边"
                      disabled={disabled || conflict}
                      value={material.outline ? 'on' : 'off'}
                      onChange={(event) =>
                        update({
                          outline:
                            event.target.value === 'on'
                              ? { width: 0.01, color: [0.01, 0.01, 0.01] }
                              : undefined,
                        })
                      }
                    >
                      <option value="off">关闭</option>
                      <option value="on">法线扩张描边</option>
                    </select>
                  </label>
                  {material.outline && (
                    <>
                      <MaterialField
                        key={`outline:${material.outline.width}`}
                        label="描边宽度（模型单位）"
                        numeric
                        value={String(material.outline.width)}
                        disabled={disabled || conflict}
                        commit={(value) =>
                          update({
                            outline: {
                              ...material!.outline!,
                              width: Number(value),
                            },
                          })
                        }
                      />
                      {material.outline.color.map((value, index) => (
                        <MaterialField
                          key={`outline-color:${index}:${value}`}
                          label={`描边颜色 ${'RGB'[index]}`}
                          numeric
                          value={String(value)}
                          disabled={disabled || conflict}
                          commit={(text) => {
                            const color = [...material!.outline!.color] as [
                              number,
                              number,
                              number,
                            ];
                            color[index] = Number(text);
                            update({
                              outline: { ...material!.outline!, color },
                            });
                          }}
                        />
                      ))}
                    </>
                  )}
                  <p aria-label="材质渲染边界">
                    描边宽度随模型缩放，适合闭合法线连续表面；硬边接缝、开放面及透明贴图内部轮廓可能不完整。Toon
                    阴影色为线性 RGB 倍率，明暗分段不是投影阴影。PBR
                    支持金属度/粗糙度；半透明按部件深度排序，相交或自重叠可能不正确，不支持折射。
                  </p>
                </>
              )
            )}
          </section>
        </div>
      )}
    </div>
  );
}
