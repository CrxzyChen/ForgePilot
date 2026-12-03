import { useRef, useState } from 'react';
import type { Geometry } from '../../model/model-types.ts';

export function ControlMeshSurfaceEditor({
  partId,
  geometry,
  disabled,
  onEdit,
}: {
  partId: string;
  geometry: Extract<Geometry, { kind: 'controlMesh' }>;
  disabled: boolean;
  onEdit: (operations: unknown[]) => Promise<boolean>;
}) {
  const [shading, setShading] = useState(geometry.shading ?? 'flat');
  const [subdivision, setSubdivision] = useState(geometry.subdivision ?? 0);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const pending = useRef(false);
  const changed =
    shading !== (geometry.shading ?? 'flat') ||
    subdivision !== (geometry.subdivision ?? 0);
  async function submit() {
    if (disabled || pending.current || !changed) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const applied = await onEdit([
        {
          kind: 'part.update',
          partId,
          patch: { geometry: { ...geometry, shading, subdivision } },
        },
      ]);
      if (!applied) setError('曲面设置未应用，请查看模型诊断后重试。');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '曲面设置失败。');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="control-mesh-vertices">
      <h4>曲面</h4>
      <form
        aria-label="控制网格曲面设置"
        aria-busy={busy}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label>
          着色
          <select
            aria-label="控制网格着色"
            value={shading}
            disabled={disabled || busy}
            onChange={(e) => setShading(e.target.value as 'flat' | 'smooth')}
          >
            <option value="flat">平面 · 保留棱角</option>
            <option value="smooth">平滑 · 连续明暗</option>
          </select>
        </label>
        <label>
          细分
          <select
            aria-label="控制网格细分层数"
            value={subdivision}
            disabled={disabled || busy}
            onChange={(e) => setSubdivision(Number(e.target.value))}
          >
            {[0, 1, 2, 3].map((level) => (
              <option key={level} value={level}>
                {level === 0 ? '0 · 原始控制网格' : `${level} 层`}
              </option>
            ))}
          </select>
        </label>
        <p>
          细分改变曲面轮廓，不改写控制网格。层数越高，预览与构建开销越大；超出预算时不会应用。
        </p>
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={disabled || busy || !changed}>
          {busy ? '正在应用曲面…' : '应用曲面设置'}
        </button>
      </form>
    </div>
  );
}
