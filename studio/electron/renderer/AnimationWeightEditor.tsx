import type { CommandResult } from '../../contracts/commands/result.ts';
import type { AnimationCommandInputs } from '../../contracts/commands/animation-inputs.generated.ts';
type WeightPreviewCommand =
  | 'animation.weights.edit_preview'
  | 'animation.weights.auto_preview'
  | 'animation.weights.brush_preview';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { AnimationWeightMirror } from './AnimationWeightMirror.tsx';
import { useAnimationQuery } from './use-animation-query.ts';
import { useViewportVisibility } from './use-viewport-visibility.ts';
import { useEffect, useRef, useState } from 'react';
import { parseModelRecipe } from '../../model/model-recipe.ts';
import { buildControlMesh, controlMeshGeometry } from '../../model/control-mesh-build.ts';
import { brushAnimationWeights, type WeightBrushOptions } from '../../animation/animation-weight-brush.ts';
import type { AnimationSource } from '../../contracts/animation-source.ts';
import type { AnimationVector3 } from '../../contracts/animation-bindings.ts';

import { ModelPreviewRenderer, fitModelCamera, type ModelCamera } from './model-preview-renderer.ts';
import { pickControlSurface, visibleControlVertices } from './control-face-picking.ts';
import { AnimationHistory } from './AnimationHistory.tsx';
import './animation-weight-editor.css';
const unwrap = <T,>(result: CommandResult<T>) => {
  if (!result.ok) throw Error(result.error.message);
  return result.value;
};
type Props = {
  path: string;
  sourceHash: string;
  sourceText: string;
  disabled: boolean;
  onChanged: () => Promise<void>;
};
type MeshData = {
  triangles: ReturnType<typeof buildControlMesh>;
  geometry: ReturnType<typeof controlMeshGeometry>;
  vertices: Map<string, AnimationVector3>;
  hash: string;
};
export function AnimationWeightEditor(props: Props) {
  let source: AnimationSource;
  try {
    source = JSON.parse(props.sourceText);
    if (!Array.isArray(source.skins)) throw Error();
  } catch {
    return <p>请先修正动画源。</p>;
  }
  return (
    <WeightFields
      key={props.path + props.sourceHash}
      {...props}
      source={source}
    />
  );
}
function WeightFields({
  path,
  sourceHash,
  disabled,
  source,
  onChanged,
}: Props & { source: AnimationSource }) {
  const api = window.aiGameStudio.workspace;
  const query = useAnimationQuery();
  const [skinId, setSkinId] = useState(source.skins[0]?.id ?? '');
  const skin = source.skins.find((s) => s.id === skinId);
  const [mesh, setMesh] = useState<MeshData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [paint, setPaint] = useState(false);
  const [boneId, setBoneId] = useState('');
  const [fallbackBoneId, setFallback] = useState('');
  const [radius, setRadius] = useState(0.25);
  const [strength, setStrength] = useState(0.5);
  const [hardness, setHardness] = useState(0.5);
  const [targetWeight, setTarget] = useState(1);
  const [maximum, setMaximum] = useState(4);
  const [distanceFloor, setDistanceFloor] = useState(0.01);
  const [excludedBones, setExcludedBones] = useState<string[]>([]);
  const [weightReport, setWeightReport] = useState('');
  const [visibleOnly, setVisibleOnly] = useState(true);
  const [dabs, setDabs] = useState<
    { center: AnimationVector3; vertexIds: string[] }[]
  >([]);
  const centers = dabs.map((dab) => dab.center);
  const [proposal, setProposal] = useState<StudioChangeSet | null>(null);
  const [camera, setCamera] = useState<ModelCamera>({
    target: [0, 0, 0],
    distance: 5,
    yaw: 0,
    pitch: 0,
  });
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewportVisible = useViewportVisibility(canvas);
  const rendererRef = useRef<ModelPreviewRenderer | null>(null);
  const redraw = useRef<() => void>(() => {});
  const [showWeights, setShowWeights] = useState(true);
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    startCount: number;
    startCamera: ModelCamera;
    painting: boolean;
  } | null>(null);
  const running = useRef(false);
  const pending =
    proposal?.status === 'awaitingApproval' || proposal?.status === 'approved';
  const locked = disabled || busy || pending;
  const selectedBone = boneId || skin?.bindings[0]?.boneId || '';
  const options: WeightBrushOptions = {
    skinId,
    boneId: selectedBone,
    fallbackBoneId: fallbackBoneId || null,
    vertexIds: skin?.vertices.map((v) => v.vertexId) ?? [],
    radius,
    strength,
    hardness,
    targetWeight,
    maxInfluences: maximum,
    centers,
    centerVertexIds: dabs.map((dab) => dab.vertexIds),
  };
  let changed = 0,
    draftError = '';
  let draftSource = source;
  if (mesh && centers.length) {
    try {
      const preview = brushAnimationWeights(source, mesh.vertices, options);
      changed = preview.reports.length;
      draftSource = preview.source;
    } catch (e) {
      draftError = String(e);
    }
  }
  if (pending) {
    const text = proposal.files.find((f) => f.path === path)?.afterText;
    if (text) {
      try {
        draftSource = JSON.parse(text) as AnimationSource;
      } catch {
        draftError = '权重提案无法预览，请取消后重试。';
      }
    }
  }
  useEffect(() => {
    let current = true;
    if (!skin) return;
    void (async () => {
      try {
        const dependencies = unwrap(
          await api.execute('animation.dependencies', {
            path,
            expectedSourceHash: sourceHash,
          }),
        ).data as {
          meshes: { skinId: string; sourcePath: string; sourceHash: string }[];
        };
        const link = dependencies.meshes.find((m) => m.skinId === skin.id);
        if (!link) throw Error('找不到蒙皮网格');
        const file = unwrap(await api.readText(link.sourcePath));
        if (file.hash !== link.sourceHash)
          throw Error('网格版本已变化，请重新读取');
        const model = parseModelRecipe(file.source),
          part = model.parts.find((p) => p.id === skin.meshPartId);
        if (!part || part.geometry.kind !== 'controlMesh')
          throw Error('权重绘制需要控制网格');
        if (part.geometry.mesh.vertices.length > 10000)
          throw Error('当前交互绘制支持最多 10000 个顶点');
        const geometry = controlMeshGeometry(part.geometry.mesh, {
          modelId: model.modelId,
          partId: part.id,
          materialId: 'material:weight-preview',
          color: [0.2, 0.45, 0.5, 1],
        });
        if (!current) return;
        setMesh({
          geometry,
          triangles: buildControlMesh(part.geometry.mesh),
          vertices: new Map(
            part.geometry.mesh.vertices.map((v) => [
              v.id,
              [...v.position] as AnimationVector3,
            ]),
          ),
          hash: file.hash,
        });
        setCamera(fitModelCamera(geometry));
      } catch (e) {
        if (current) setError(String(e));
      }
    })();
    return () => {
      current = false;
    };
  }, [api, path, sourceHash, skin]);
  useEffect(() => {
    if (!viewportVisible) {
      if (canvas.current) canvas.current.width = canvas.current.height = 1;
      redraw.current = () => {};
      return;
    }
    if (!canvas.current || !mesh) return;
    const element = canvas.current;
    let renderer: ModelPreviewRenderer;
    try {
      renderer = new ModelPreviewRenderer(element);
      renderer.setGeometry(mesh.geometry);
    } catch (e) {
      queueMicrotask(() => setError(String(e)));
      return;
    }
    rendererRef.current = renderer;
    const observer = new ResizeObserver(() => redraw.current());
    observer.observe(element);
    return () => {
      observer.disconnect();
      rendererRef.current = null;
      renderer.dispose();
    };
  }, [mesh, viewportVisible]);
  const weights = new Map(
    (draftSource.skins.find((s) => s.id === skinId)?.vertices ?? []).map(
      (v) => [
        v.vertexId,
        v.influences.find((i) => i.boneId === selectedBone)?.weight ?? 0,
      ],
    ),
  );
  const drawWeights = mesh?.triangles.flatMap((t) =>
    t.vertexIds.map((id) => weights.get(id) ?? 0),
  );
  useEffect(() => {
    const renderer = rendererRef.current,
      element = canvas.current;
    if (!renderer || !element || !mesh || !drawWeights) return;
    renderer.setVertexWeights(
      showWeights
        ? new Map([[mesh.geometry.meshes[0].partId, drawWeights]])
        : null,
    );
    const draw = () => {
      const r = element.getBoundingClientRect();
      renderer.draw(
        camera,
        r.width * devicePixelRatio,
        r.height * devicePixelRatio,
      );
    };
    redraw.current = draw;
    draw();
  }, [camera, mesh, drawWeights, showWeights, viewportVisible]);
  const run = async (work: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(String(e));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const dab = (x: number, y: number) => {
    if (!mesh || !canvas.current) return;
    const box = canvas.current.getBoundingClientRect();
    const hit = pickControlSurface(
      mesh.triangles,
      camera,
      x - box.left,
      y - box.top,
      box.width,
      box.height,
    );
    if (!hit) return;
    let vertexIds: string[];
    try {
      const boundVertices = new Set(options.vertexIds);
      const nearby = new Map(
        [...mesh.vertices].filter(
          ([id, p]) =>
            boundVertices.has(id) &&
            Math.hypot(...p.map((v, i) => v - hit.localPoint[i])) < radius,
        ),
      );
      vertexIds = visibleOnly
        ? visibleControlVertices(
            mesh.triangles,
            nearby,
            camera,
            box.width,
            box.height,
          )
        : [...nearby.keys()];
    } catch (e) {
      setError(String(e));
      return;
    }
    setDabs((prior) => {
      if (prior.length >= 256) return prior;
      const last = prior.at(-1);
      if (
        last &&
        Math.hypot(...last.center.map((v, i) => v - hit.localPoint[i])) <
          radius * 0.1
      )
        return prior;
      return [...prior, { center: hit.localPoint, vertexIds }];
    });
  };
  const cancelDrag = () => {
    const active = drag.current;
    if (!active) return;
    drag.current = null;
    if (active.painting) setDabs((prior) => prior.slice(0, active.startCount));
    else setCamera(active.startCamera);
    if (canvas.current?.hasPointerCapture(active.id))
      canvas.current.releasePointerCapture(active.id);
  };
  const proposeWeights = async <C extends WeightPreviewCommand>(
    command: C,
    input: Omit<
      AnimationCommandInputs[C],
      'path' | 'expectedSourceHash' | 'skinId'
    >,
    summary: string,
  ) => {
    const preview = unwrap(
      await query.execute(command, {
        path,
        expectedSourceHash: sourceHash,
        skinId,
        ...input,
      } as AnimationCommandInputs[C]),
    ).data as {
      operations: { command: string; input: Record<string, unknown> }[];
      dependencies: { meshes: { skinId: string; sourceHash: string }[] };
      weightReports: { removedWeightFraction: number }[];
    };
    if (
      preview.dependencies.meshes.find((m) => m.skinId === skinId)
        ?.sourceHash !== mesh?.hash
    )
      throw Error('绘制网格已变化，请重新打开动画源后重试。');
    setProposal(
      unwrap(
        await query.propose({
          summary,
          operations: preview.operations,
        }),
      ),
    );
    setWeightReport(
      `处理 ${preview.weightReports.length} 个顶点；最大丢弃权重 ${(preview.weightReports.reduce((maximum, r) => Math.max(maximum, r.removedWeightFraction), 0) * 100).toFixed(2)}%`,
    );
  };
  return (
    <section
      className="animation-machine-editor animation-weight-editor"
      aria-label="权重编辑"
      aria-busy={busy}
    >
      <label className="component-field">
        <span>蒙皮</span>
        <select
          aria-label="编辑权重蒙皮"
          disabled={locked || centers.length > 0}
          value={skinId}
          onChange={(e) => {
            setMesh(null);
            setError('');
            setSkinId(e.target.value);
            setBoneId('');
            setFallback('');
            setExcludedBones([]);
          }}
        >
          {source.skins.map((s) => (
            <option key={s.id}>{s.id}</option>
          ))}
        </select>
      </label>
      {!skin ? (
        <p>动画源没有蒙皮。</p>
      ) : (
        <>
          <label className="component-field">
            <span>骨骼</span>
            <select
              aria-label="绘制骨骼"
              disabled={locked || centers.length > 0}
              value={selectedBone}
              onChange={(e) => setBoneId(e.target.value)}
            >
              {skin.bindings.map((b) => (
                <option key={b.boneId}>{b.boneId}</option>
              ))}
            </select>
          </label>
          <label className="component-field">
            <span>回退骨骼</span>
            <select
              aria-label="权重回退骨骼"
              disabled={locked || centers.length > 0}
              value={fallbackBoneId}
              onChange={(e) => setFallback(e.target.value)}
            >
              <option value="">未指定</option>
              {skin.bindings
                .filter((b) => b.boneId !== selectedBone)
                .map((b) => (
                  <option key={b.boneId}>{b.boneId}</option>
                ))}
            </select>
          </label>
          {(
            [
              ['半径', radius, setRadius, 0.0001, undefined],
              ['强度', strength, setStrength, 0, 1],
              ['硬度', hardness, setHardness, 0, 1],
              ['目标权重', targetWeight, setTarget, 0, 1],
              ['影响数', maximum, setMaximum, 1, 8],
            ] as const
          ).map(([label, value, set, min, max]) => (
            <label className="component-field" key={label}>
              <span>{label}</span>
              <input
                aria-label={`权重${label}`}
                type="number"
                step={label === '影响数' ? 1 : 0.05}
                min={min}
                max={max}
                value={value}
                disabled={locked || centers.length > 0}
                onChange={(e) => set(e.target.valueAsNumber)}
              />
            </label>
          ))}
          <p>
            静止网格局部坐标。
            {visibleOnly
              ? '仅绘制当前可见顶点，每次落笔固定可见范围。'
              : '穿透绘制会影响范围内背面顶点。'}
          </p>
          <label className="component-field">
            <span>仅可见顶点</span>
            <input
              type="checkbox"
              aria-label="仅绘制可见顶点"
              checked={visibleOnly}
              disabled={locked || centers.length > 0}
              onChange={(e) => setVisibleOnly(e.target.checked)}
            />
          </label>
          {mesh && (
            <AnimationWeightMirror
              key={skin.id + sourceHash + mesh.hash}
              path={path}
              sourceHash={sourceHash}
              meshHash={mesh.hash}
              skin={skin}
              maximum={maximum}
              disabled={Boolean(locked) || centers.length > 0}
              onPreview={(input) =>
                run(() =>
                  proposeWeights(
                    'animation.weights.edit_preview',
                    input,
                    '镜像蒙皮权重',
                  ),
                )
              }
            />
          )}
          <details className="animation-auto-weights">
            <summary>自动权重与归一化</summary>
            <p>
              作用于当前蒙皮全部顶点；按静止骨段距离分配初始权重。使用上方影响数限制。
            </p>
            <label className="component-field">
              <span>距离下限</span>
              <input
                aria-label="自动权重距离下限"
                type="number"
                min="0.000001"
                step="0.01"
                disabled={locked || centers.length > 0}
                value={distanceFloor}
                onChange={(e) => setDistanceFloor(e.target.valueAsNumber)}
              />
            </label>
            <details>
              <summary>参与分配的骨骼</summary>
              {skin.bindings.map((b) => (
                <label className="component-field" key={b.boneId}>
                  <span title={b.boneId}>{b.boneId}</span>
                  <input
                    type="checkbox"
                    aria-label={`自动权重骨骼 ${b.boneId}`}
                    disabled={locked || centers.length > 0}
                    checked={!excludedBones.includes(b.boneId)}
                    onChange={(e) =>
                      setExcludedBones((prior) =>
                        e.target.checked
                          ? prior.filter((id) => id !== b.boneId)
                          : [...prior, b.boneId],
                      )
                    }
                  />
                </label>
              ))}
            </details>
            <div className="model-part-actions">
              <button
                disabled={
                  locked ||
                  !mesh ||
                  centers.length > 0 ||
                  skin.bindings.every((b) => excludedBones.includes(b.boneId))
                }
                onClick={() =>
                  void run(() =>
                    proposeWeights(
                      'animation.weights.auto_preview',
                      {
                        vertexIds: skin.vertices.map((v) => v.vertexId),
                        boneIds: skin.bindings
                          .filter((b) => !excludedBones.includes(b.boneId))
                          .map((b) => b.boneId),
                        distanceFloor,
                        maxInfluences: maximum,
                      },
                      '自动分配蒙皮权重',
                    ),
                  )
                }
              >
                预览自动权重
              </button>
              <button
                disabled={locked || !mesh || centers.length > 0}
                onClick={() =>
                  void run(() =>
                    proposeWeights(
                      'animation.weights.edit_preview',
                      {
                        edits: [
                          {
                            kind: 'weights.normalize',
                            vertexIds: skin.vertices.map((v) => v.vertexId),
                            maxInfluences: maximum,
                          },
                        ],
                      },
                      '归一化并限制蒙皮影响数',
                    ),
                  )
                }
              >
                预览归一化
              </button>
            </div>
          </details>
          <button
            disabled={locked || !mesh}
            aria-pressed={paint}
            onClick={() => setPaint((v) => !v)}
          >
            {paint ? '退出绘制' : '开始绘制'}
          </button>
          <button
            aria-pressed={showWeights}
            onClick={() => setShowWeights((v) => !v)}
          >
            权重着色
          </button>
          {showWeights && (
            <output>蓝 0 · 绿 0.5 · 红 1（绘制草稿实时预览）</output>
          )}
          <canvas
            ref={canvas}
            data-viewport-visible={viewportVisible ? 'true' : 'false'}
            aria-label="权重绘制视图"
            tabIndex={0}
            onKeyDown={(e) => {
              if (locked || !mesh) return;
              if (e.key === 'Escape') {
                e.preventDefault();
                cancelDrag();
                setPaint(false);
                return;
              }
              if (e.key === 'Enter' && paint) {
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                dab(r.x + r.width / 2, r.y + r.height / 2);
                return;
              }
              if (e.key === ' ') {
                e.preventDefault();
                setPaint((v) => !v);
                return;
              }
              if (
                [
                  'ArrowLeft',
                  'ArrowRight',
                  'ArrowUp',
                  'ArrowDown',
                  '+',
                  '-',
                ].includes(e.key)
              ) {
                e.preventDefault();
                setCamera((c) => ({
                  ...c,
                  yaw:
                    c.yaw +
                    (e.key === 'ArrowLeft'
                      ? -0.1
                      : e.key === 'ArrowRight'
                        ? 0.1
                        : 0),
                  pitch: Math.max(
                    -1.4,
                    Math.min(
                      1.4,
                      c.pitch +
                        (e.key === 'ArrowUp'
                          ? -0.1
                          : e.key === 'ArrowDown'
                            ? 0.1
                            : 0),
                    ),
                  ),
                  distance: Math.max(
                    0.01,
                    c.distance *
                      (e.key === '+' ? 0.9 : e.key === '-' ? 1.1 : 1),
                  ),
                }));
              }
            }}
            onPointerDown={(e) => {
              if (locked || e.button !== 0) return;
              e.currentTarget.focus();
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = {
                id: e.pointerId,
                x: e.clientX,
                y: e.clientY,
                startCount: centers.length,
                startCamera: camera,
                painting: paint,
              };
              if (paint) dab(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d || d.id !== e.pointerId || locked) return;
              if (paint) dab(e.clientX, e.clientY);
              else
                setCamera((c) => ({
                  ...c,
                  yaw: c.yaw + (e.clientX - d.x) * 0.01,
                  pitch: Math.max(
                    -1.4,
                    Math.min(1.4, c.pitch + (e.clientY - d.y) * 0.01),
                  ),
                }));
              drag.current = { ...d, x: e.clientX, y: e.clientY };
            }}
            onPointerUp={(e) => {
              drag.current = null;
              if (e.currentTarget.hasPointerCapture(e.pointerId))
                e.currentTarget.releasePointerCapture(e.pointerId);
            }}
            onPointerCancel={cancelDrag}
            onLostPointerCapture={cancelDrag}
            onWheel={(e) => {
              if (!locked && !paint)
                setCamera((c) => ({
                  ...c,
                  distance: Math.max(
                    0.01,
                    c.distance * Math.exp(e.deltaY * 0.001),
                  ),
                }));
            }}
          />
          <output>
            方向键旋转 · +/− 缩放 · 空格切换绘制 · Enter 中心落笔 · Esc
            取消当前拖动
          </output>
          {!mesh && !error && <output>正在读取绘制网格…</output>}
          <output>
            笔触 {centers.length}/256 · 修改 {changed} 个顶点
          </output>
          {draftError && <p role="alert">{draftError}</p>}
          <div className="model-part-actions">
            <button
              disabled={locked || !centers.length}
              onClick={() => setDabs([])}
            >
              清除笔触
            </button>
            <button
              disabled={locked || !changed || !!draftError}
              onClick={() =>
                void run(() =>
                  proposeWeights(
                    'animation.weights.brush_preview',
                    options,
                    '绘制蒙皮权重',
                  ),
                )
              }
            >
              预览权重绘制
            </button>
          </div>
        </>
      )}
      {query.phase && (
        <div className="model-part-actions">
          <output>{query.phase}</output>
          <button
            disabled={query.cancelling}
            onClick={() => void query.cancel()}
          >
            取消权重计算
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {pending && (
        <>
          <output>{weightReport}</output>
          <details>
            <summary>查看权重变更</summary>
            <pre>{proposal.files.map((f) => f.afterText).join('\n')}</pre>
          </details>
          <div className="model-part-actions">
            <button
              disabled={disabled || busy}
              onClick={() =>
                void run(async () => {
                  if (proposal.status === 'awaitingApproval')
                    unwrap(
                      await api.changeSets.requestApproval(
                        proposal.id,
                        proposal.operations.map((o) => o.id),
                      ),
                    );
                  unwrap(await api.changeSets.apply(proposal.id));
                  await onChanged();
                })
              }
            >
              确认权重变更
            </button>
            <button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  unwrap(await api.changeSets.reject(proposal.id));
                  setProposal(null);
                })
              }
            >
              取消权重变更
            </button>
          </div>
        </>
      )}
      <AnimationHistory
        path={path}
        sourceHash={sourceHash}
        disabled={Boolean(locked)}
        onChanged={onChanged}
      />
    </section>
  );
}
