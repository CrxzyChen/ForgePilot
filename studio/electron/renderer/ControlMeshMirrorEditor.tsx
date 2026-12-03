import { useRef, useState } from 'react';
import type { ControlMesh } from '../../model/control-mesh.ts';
import type { ControlSelection } from '../../model/control-selection.ts';

export function ControlMeshMirrorEditor({
  mesh,
  partId,
  selection,
  disabled,
  onEdit,
}: {
  mesh: ControlMesh;
  partId: string;
  selection?: ControlSelection | null;
  disabled: boolean;
  onEdit: (operations: unknown[]) => Promise<boolean>;
}) {
  const [axis, setAxis] = useState('x'),
    [plane, setPlane] = useState('0');
  const [target, setTarget] = useState(''),
    [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const pending = useRef(false);
  const source =
    selection?.partId === partId && selection.kind === 'vertex'
      ? mesh.vertices.find((v) => v.id === selection.id)
      : undefined;
  const destination = mesh.vertices.find((v) => v.id === target);
  const matches = mesh.vertices
    .filter((v) => v.id.includes(query))
    .slice(0, 100);
  if (destination && !matches.includes(destination))
    matches.unshift(destination);
  async function submit() {
    if (disabled || pending.current || !source || !destination) return;
    const coordinate = Number(plane);
    if (
      !plane.trim() ||
      !Number.isFinite(coordinate) ||
      Math.abs(coordinate) > 1_000_000
    ) {
      setError('镜像平面必须是范围内的有限数字。');
      return;
    }
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      if (
        !(await onEdit([
          {
            kind: 'mesh.vertices.mirror',
            partId,
            axis,
            plane: coordinate,
            pairs: [{ sourceId: source.id, targetId: destination.id }],
          },
        ]))
      )
        setError('镜像未应用，请查看诊断。');
    } catch (error) {
      setError(error instanceof Error ? error.message : '镜像失败。');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="control-mesh-vertices" aria-label="控制网格镜像">
      <h4>顶点镜像</h4>
      <form
        aria-busy={busy}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <p>源顶点：{source?.id ?? '请先在视口或顶点坐标中选择'}</p>
        <label>
          查找目标
          <input
            aria-label="查找镜像目标"
            value={query}
            disabled={disabled || busy}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <label>
          目标顶点
          <select
            aria-label="镜像目标顶点"
            value={destination?.id ?? ''}
            disabled={disabled || busy}
            onChange={(e) => setTarget(e.target.value)}
          >
            <option value="">请选择目标</option>
            {matches.map((v) => (
              <option key={v.id} value={v.id}>
                {v.id}
              </option>
            ))}
          </select>
        </label>
        {target && !destination && (
          <output>目标顶点已失效，请重新选择。</output>
        )}
        <label>
          轴
          <select
            aria-label="镜像轴"
            value={axis}
            disabled={disabled || busy}
            onChange={(e) => setAxis(e.target.value)}
          >
            {['x', 'y', 'z'].map((a) => (
              <option key={a} value={a}>
                {a.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
        <label>
          平面坐标（米）
          <input
            aria-label="镜像平面坐标"
            value={plane}
            disabled={disabled || busy}
            onChange={(e) => setPlane(e.target.value)}
          />
        </label>
        <p>
          按部件局部坐标执行一次镜像，不是持续对称。选择同一顶点作为目标会将它投影到平面；保存前可撤销。
        </p>
        {error && <p role="alert">{error}</p>}
        <button
          aria-label="应用顶点镜像"
          disabled={disabled || busy || !source || !destination}
          type="submit"
        >
          {busy ? '正在校验镜像…' : '应用镜像'}
        </button>
      </form>
    </section>
  );
}
