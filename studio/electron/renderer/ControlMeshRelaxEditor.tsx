import { useRef, useState } from 'react';
import type { ControlMesh } from '../../model/control-mesh.ts';
import type { ControlSelection } from '../../model/control-selection.ts';

export function ControlMeshRelaxEditor({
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
  const initial =
    selection?.kind === 'face'
      ? mesh.faces.find((f) => f.id === selection.id)?.vertices
      : selection?.kind === 'edge'
        ? mesh.edges.find((e) => e.id === selection.id)?.vertices
        : selection?.kind === 'vertex'
          ? [selection.id]
          : [];
  const [ids, setIds] = useState((initial ?? []).join(', ')),
    [strength, setStrength] = useState('0.25'),
    [iterations, setIterations] = useState('1');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    pending = useRef(false);
  const selected = ids.split(/[\s,]+/u).filter(Boolean);
  async function submit() {
    if (disabled || pending.current) return;
    const existing = new Set(mesh.vertices.map((v) => v.id));
    if (
      !selected.length ||
      new Set(selected).size !== selected.length ||
      selected.some((id) => !existing.has(id)) ||
      !strength.trim() ||
      !iterations.trim() ||
      !Number.isFinite(Number(strength)) ||
      Number(strength) <= 0 ||
      Number(strength) > 1 ||
      !Number.isInteger(Number(iterations)) ||
      Number(iterations) < 1 ||
      Number(iterations) > 20
    ) {
      setError(
        '请填写现有且不重复的顶点 ID、0–1 之间的非零强度和 1–20 次迭代。',
      );
      return;
    }
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      if (
        !(await onEdit([
          {
            kind: 'mesh.vertices.relax',
            partId,
            vertexIds: selected,
            strength: Number(strength),
            iterations: Number(iterations),
          },
        ]))
      )
        setError('平滑未应用，请查看模型诊断；边界和折痕端点不会移动。');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '平滑失败。');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="control-mesh-vertices">
      <h4>局部形状平滑</h4>
      <form
        aria-label="控制网格局部平滑"
        aria-busy={busy}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label>
          顶点 ID（逗号分隔）
          <input
            aria-label="平滑顶点 ID"
            value={ids}
            disabled={disabled || busy}
            onChange={(e) => setIds(e.target.value)}
          />
        </label>
        <label>
          强度
          <input
            aria-label="局部平滑强度"
            inputMode="decimal"
            value={strength}
            disabled={disabled || busy}
            onChange={(e) => setStrength(e.target.value)}
          />
        </label>
        <label>
          迭代次数
          <input
            aria-label="局部平滑次数"
            inputMode="numeric"
            value={iterations}
            disabled={disabled || busy}
            onChange={(e) => setIterations(e.target.value)}
          />
        </label>
        <p>
          修改 {selected.length}{' '}
          个控制顶点的形状，可能收缩。边界、折痕端点及未选顶点保持不变；不会增加细分或修复拓扑。应用后检查轮廓，不合适可撤销。
        </p>
        {error && <p role="alert">{error}</p>}
        <button
          aria-label="应用局部平滑"
          type="submit"
          disabled={disabled || busy || !selected.length}
        >
          {busy ? '正在平滑…' : '应用局部平滑'}
        </button>
      </form>
    </div>
  );
}
