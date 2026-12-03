import { useRef, useState } from 'react';
import type { ControlMesh } from '../../model/control-mesh.ts';
import type { ControlSelection } from '../../model/control-selection.ts';

export function ControlMeshVertexEditor({
  mesh,
  partId,
  disabled,
  onEdit,
  selection,
  onSelect,
}: {
  mesh: ControlMesh;
  partId: string;
  disabled: boolean;
  onEdit: (operations: unknown[]) => Promise<boolean>;
  selection?: ControlSelection | null;
  onSelect?: (selection: ControlSelection) => void;
}) {
  const [query, setQuery] = useState('');
  const [localSelected, setLocalSelected] = useState(
    mesh.vertices[0]?.id ?? '',
  );
  const selected = selection?.kind === 'vertex' ? selection.id : localSelected;
  const setSelected = (id: string) => {
    setLocalSelected(id);
    onSelect?.({ partId, kind: 'vertex', id });
  };
  const vertex = mesh.vertices.find((v) => v.id === selected);
  const matches = mesh.vertices
    .filter((v) => v.id.includes(query))
    .slice(0, 100);
  const options =
    vertex && !matches.some((v) => v.id === vertex.id)
      ? [vertex, ...matches]
      : matches;
  return (
    <div className="control-mesh-vertices">
      <label>
        查找顶点
        <input
          aria-label="查找控制网格顶点"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          disabled={disabled}
        />
      </label>
      <label>
        顶点
        <select
          aria-label="控制网格顶点"
          value={vertex?.id ?? ''}
          disabled={disabled}
          onChange={(e) => setSelected(e.target.value)}
        >
          {!vertex && <option value="">请选择顶点</option>}
          {options.map((v) => (
            <option key={v.id} value={v.id}>
              {v.id}
            </option>
          ))}
        </select>
      </label>
      <p>
        共 {mesh.vertices.length} 个顶点；最多列出 100
        个匹配项。坐标为部件局部坐标。
      </p>
      {vertex && (
        <VertexPosition
          key={`${partId}:${vertex.id}:${JSON.stringify(vertex.position)}`}
          partId={partId}
          vertex={vertex}
          disabled={disabled}
          onEdit={onEdit}
        />
      )}
    </div>
  );
}

function VertexPosition({
  partId,
  vertex,
  disabled,
  onEdit,
}: {
  partId: string;
  vertex: ControlMesh['vertices'][number];
  disabled: boolean;
  onEdit: (operations: unknown[]) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(vertex.position.map(String));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const changed = draft.some((v, i) => v !== String(vertex.position[i]));
  const submit = async () => {
    if (disabled || inFlight.current || !changed) return;
    const position = draft.map(Number);
    if (
      draft.some((v) => !v.trim()) ||
      position.some((v) => !Number.isFinite(v) || Math.abs(v) > 1_000_000)
    ) {
      setError('坐标必须是范围内的有限数字。');
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      if (
        !(await onEdit([
          {
            kind: 'mesh.vertices.set',
            partId,
            vertices: [{ id: vertex.id, position }],
          },
        ]))
      )
        setError('修改未应用，请查看模型诊断后重试。');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '修改失败。');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      aria-busy={busy}
    >
      {draft.map((value, axis) => (
        <label key={axis}>
          {'XYZ'[axis]}（米）
          <input
            aria-label={`顶点 ${'XYZ'[axis]}`}
            inputMode="decimal"
            value={value}
            disabled={disabled || busy}
            onChange={(e) =>
              setDraft((old) =>
                old.map((v, i) => (i === axis ? e.target.value : v)),
              )
            }
          />
        </label>
      ))}
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={disabled || busy || !changed}>
        {busy ? '正在应用…' : '应用顶点坐标'}
      </button>
    </form>
  );
}
