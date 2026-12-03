import { useMemo, useRef, useState } from 'react';
/* SVG polygon targets retain geometry hit-testing; native buttons cannot replace them. */
/* oxlint-disable jsx-a11y/prefer-tag-over-role */
import type { ModelPart } from '../../model/model-types.ts';
import { controlUvIslands } from '../../model/control-uv-islands.ts';
import './control-uv.css';
import { useControlUvDrag } from './control-uv-drag.ts';
import { useUvBackground } from './use-uv-background.ts';
import { uvFaceOptions } from './uv-face-options.ts';
type Geometry = Extract<ModelPart['geometry'], { kind: 'controlMesh' }>;
export function ControlUvEditor({
  partId,
  geometry,
  disabled,
  onEdit,
  assets,
}: {
  partId: string;
  geometry: Geometry;
  disabled: boolean;
  onEdit: (ops: unknown[]) => Promise<boolean>;
  assets: Record<string, unknown>[];
}) {
  const [selected, setSelected] = useState(''),
    [selectionMode, setSelectionMode] = useState<'face' | 'island'>('face'),
    [axes, setAxes] = useState('xy'),
    [padding, setPadding] = useState('.01'),
    [search, setSearch] = useState('');
  const [values, setValues] = useState(['0', '0', '1', '1', '0', '.5', '.5']);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const pending = useRef(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const [backgroundId, setBackgroundId] = useState('');
  const background = useUvBackground(backgroundId, assets);
  const faces = useMemo(
    () => new Map(geometry.mesh.faces.map((f) => [f.id, f])),
    [geometry.mesh],
  );
  const uv = geometry.uv,
    live = faces.has(selected),
    numbers = values.map(Number);
  const islands = useMemo(
    () => (uv ? controlUvIslands(geometry.mesh, uv) : []),
    [geometry.mesh, uv],
  );
  const targetFaces = !live
    ? []
    : selectionMode === 'face'
      ? [selected]
      : (islands.find((island) => island.faceIds.includes(selected))?.faceIds ??
        []);
  const selectedFaces = new Set(targetFaces);
  const valid =
    values.every(
      (v) =>
        v.trim() &&
        Number.isFinite(Number(v)) &&
        Math.abs(Number(v)) <= 1_000_000,
    ) &&
    numbers[2] !== 0 &&
    numbers[3] !== 0 &&
    Math.abs(numbers[4]) <= 360_000;
  const submit = async (op: unknown) => {
    if (disabled || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      if (!(await onEdit([op]))) setError('UV 修改未应用，请查看模型诊断。');
    } catch (e) {
      setError(String(e));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const drawing = useMemo(() => {
    let u = 0,
      v = 0,
      right = 1,
      top = 1;
    for (const face of uv ?? [])
      for (const c of face.corners) {
        u = Math.min(u, c.uv[0]);
        v = Math.min(v, c.uv[1]);
        right = Math.max(right, c.uv[0]);
        top = Math.max(top, c.uv[1]);
      }
    const span = Math.max(right - u, top - v, 1e-6),
      margin = span * 0.04;
    return {
      box: `${u - margin} ${-top - margin} ${span + margin * 2} ${span + margin * 2}`,
      rows: (uv ?? []).slice(0, 2000).map((row) => {
        const corners = new Map(row.corners.map((c) => [c.vertexId, c.uv]));
        return {
          id: row.faceId,
          points: faces
            .get(row.faceId)!
            .vertices.map((id) => {
              const p = corners.get(id)!;
              return `${p[0]},${-p[1]}`;
            })
            .join(' '),
        };
      }),
    };
  }, [uv, faces]);
  useControlUvDrag(
    svgRef,
    geometry,
    disabled || busy,
    (id) =>
      selectionMode === 'face'
        ? [id]
        : (islands.find((island) => island.faceIds.includes(id))?.faceIds ??
          []),
    setSelected,
    async (faceIds, uvOffset) =>
      submit({
        kind: 'mesh.uv.transform',
        partId,
        faceIds,
        uvOffset,
        uvScale: [1, 1],
        uvRotationDegrees: 0,
        uvPivot: [0, 0],
      }),
  );
  return (
    <section
      className="control-mesh-vertices"
      aria-label="UV 编辑"
      aria-busy={busy}
    >
      <h4>UV 映射</h4>
      {!uv ? (
        <p>尚无 UV。平面投影可能重叠，不等于自动展开。</p>
      ) : (
        <>
          <label>
            选择范围
            <select
              aria-label="UV 选择范围"
              value={selectionMode}
              disabled={disabled || busy}
              onChange={(e) =>
                setSelectionMode(
                  e.target.value === 'island' ? 'island' : 'face',
                )
              }
            >
              <option value="face">单面</option>
              <option value="island">整座 UV 岛</option>
            </select>
          </label>
          <svg
            ref={svgRef}
            className="control-uv-canvas"
            viewBox={drawing.box}
            aria-label="UV 面选择图"
          >
            <rect
              className="control-uv-tile"
              x="0"
              y="-1"
              width="1"
              height="1"
            />
            {background.url && (
              <image
                aria-label="UV 背景贴图"
                href={background.url}
                x="0"
                y="0"
                width="1"
                height="1"
                transform="scale(1 -1)"
                preserveAspectRatio="none"
                pointerEvents="none"
              />
            )}
            {drawing.rows.map((row) => (
              <polygon
                key={row.id}
                data-uv-face={row.id}
                points={row.points}
                role="button"
                tabIndex={disabled || busy ? -1 : 0}
                aria-label={`UV 面 ${row.id}`}
                aria-pressed={selectedFaces.has(row.id)}
                aria-disabled={disabled || busy}
                onClick={() => {
                  if (!disabled && !busy) setSelected(row.id);
                }}
                onKeyDown={(e) => {
                  if (
                    !disabled &&
                    !busy &&
                    (e.key === 'Enter' || e.key === ' ')
                  ) {
                    e.preventDefault();
                    setSelected(row.id);
                  }
                }}
              />
            ))}
          </svg>
          <label>
            背景贴图
            <select
              aria-label="UV 背景资源"
              value={backgroundId}
              onChange={(e) => setBackgroundId(e.target.value)}
            >
              <option value="">无贴图</option>
              {assets
                .filter(
                  (asset) =>
                    asset.kind === 'image' && typeof asset.id === 'string',
                )
                .map((asset) => (
                  <option
                    key={String(asset.id)}
                    value={String(asset.id)}
                    disabled={asset.status !== 'ready'}
                  >
                    {String(asset.name ?? asset.id)}
                    {asset.status !== 'ready' ? '（不可用）' : ''}
                  </option>
                ))}
              {backgroundId &&
                !assets.some((asset) => asset.id === backgroundId) && (
                  <option value={backgroundId}>已移除：{backgroundId}</option>
                )}
            </select>
          </label>
          <p
            aria-label="UV 背景状态"
            role={background.error ? 'alert' : 'status'}
          >
            {background.loading
              ? '正在校验并加载贴图…'
              : background.error ||
                (background.url
                  ? '已加载；仅用于观察，不修改材质绑定。图像首行对应 V=0，与引擎采样一致。'
                  : '选择项目图片作为 0–1 区间背景；不会自动绑定材质。')}
          </p>
          <p>
            点击或键盘选择，拖动移动选面或整岛，Esc 取消。岛按共享边两端 UV
            连续性识别，框线为 0–1。
            {uv.length > 2000 ? '图中仅显示前 2000 面，其他面可搜索 ID。' : ''}
          </p>
          <p aria-label="UV 选择摘要">
            {islands.length} 座 UV 岛；已选 {targetFaces.length} 面。
          </p>
          <label>
            搜索面
            <input
              aria-label="搜索 UV 面"
              value={search}
              disabled={disabled || busy}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <label>
            选择面
            <select
              aria-label="UV 面 ID"
              value={live ? selected : ''}
              disabled={disabled || busy}
              onChange={(e) => setSelected(e.target.value)}
            >
              <option value="">请选择面</option>
              {uvFaceOptions(geometry.mesh.faces, search, selected).map((f) => (
                <option key={f.id} value={f.id}>
                  {f.id}
                </option>
              ))}
            </select>
          </label>
          {selected && !live && <p role="alert">原面已失效，请重新选择。</p>}
          <form
            aria-busy={busy}
            onSubmit={(e) => {
              e.preventDefault();
              if (valid && live)
                void submit({
                  kind: 'mesh.uv.transform',
                  partId,
                  faceIds: targetFaces,
                  uvOffset: numbers.slice(0, 2),
                  uvScale: numbers.slice(2, 4),
                  uvRotationDegrees: numbers[4],
                  uvPivot: numbers.slice(5, 7),
                });
            }}
          >
            {[
              '移动 U',
              '移动 V',
              '缩放 U',
              '缩放 V',
              '旋转角度',
              '中心 U',
              '中心 V',
            ].map((label, i) => (
              <label key={label}>
                {label}
                <input
                  aria-label={`UV ${label}`}
                  value={values[i]}
                  disabled={disabled || busy}
                  onChange={(e) =>
                    setValues((old) =>
                      old.map((v, j) => (j === i ? e.target.value : v)),
                    )
                  }
                />
              </label>
            ))}
            {!valid && <p role="alert">请输入有限数值；缩放不能为零。</p>}
            <button
              aria-label="应用 UV 变换"
              disabled={disabled || busy || !valid || targetFaces.length === 0}
            >
              {selectionMode === 'island' ? '应用整岛变换' : '应用选面变换'}
            </button>
          </form>
        </>
      )}
      <form
        aria-busy={busy}
        onSubmit={(e) => {
          e.preventDefault();
          void submit({
            kind: 'mesh.uv.project',
            partId,
            projectionAxes: axes,
            uvScale: [1, 1],
            uvOffset: [0, 0],
          });
        }}
      >
        <label>
          投影平面
          <select
            aria-label="UV 投影平面"
            value={axes}
            disabled={disabled || busy}
            onChange={(e) => setAxes(e.target.value)}
          >
            {['xy', 'xz', 'yz'].map((axis) => (
              <option key={axis} value={axis}>
                {axis.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
        <button aria-label="生成 UV 投影" disabled={disabled || busy}>
          {uv ? '替换全部 UV 为投影' : '生成 UV 投影'}
        </button>
      </form>
      <label>
        岛间距
        <input
          aria-label="UV 岛间距"
          value={padding}
          disabled={disabled || busy}
          onChange={(e) => setPadding(e.target.value)}
        />
      </label>
      <button
        aria-label="打包 UV 岛"
        disabled={
          disabled ||
          busy ||
          !uv ||
          !padding.trim() ||
          !Number.isFinite(Number(padding)) ||
          Number(padding) < 0 ||
          Number(padding) >= 0.5
        }
        onClick={() =>
          void submit({
            kind: 'mesh.uv.pack',
            partId,
            uvPadding: Number(padding),
          })
        }
      >
        排入 0–1
      </button>
      <p>
        排布保持相对比例，不修复岛内折叠。局部变换可能产生接缝；修改可撤销。
      </p>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
