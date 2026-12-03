import { useRef, useState } from 'react';
import type { ControlMesh } from '../../model/control-mesh.ts';
import type { ControlSelection } from '../../model/control-selection.ts';

export function ControlMeshTopologyEditor({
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
  const [localKind, setLocalKind] = useState<'edge' | 'face'>('edge');
  const kind =
    selection?.partId === partId && selection.kind !== 'vertex'
      ? selection.kind
      : localKind;
  const setKind = (value: 'edge' | 'face') => {
    setLocalKind(value);
    const first = (value === 'edge' ? mesh.edges : mesh.faces)[0];
    if (first) onSelect?.({ partId, kind: value, id: first.id });
  };
  const [query, setQuery] = useState('');
  const [localSelected, setLocalSelected] = useState('');
  const selected =
    selection?.partId === partId && selection.kind === kind
      ? selection.id
      : localSelected;
  const setSelected = (id: string) => {
    setLocalSelected(id);
    if (id) onSelect?.({ partId, kind, id });
  };
  const [fraction, setFraction] = useState('0.5');
  const [offset, setOffset] = useState(['0', '0', '0.1']);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const items = kind === 'edge' ? mesh.edges : mesh.faces;
  const matches = items.filter((item) => item.id.includes(query)).slice(0, 100);
  const selectedItem = items.find((item) => item.id === selected);
  if (selectedItem && !matches.includes(selectedItem))
    matches.unshift(selectedItem);
  const target = selectedItem;
  const invalidated = !!selected && !target;
  async function submit() {
    if (disabled || pending.current || !target) return;
    const value = Number(fraction),
      position = offset.map(Number);
    if (
      kind === 'edge'
        ? !fraction.trim() ||
          !Number.isFinite(value) ||
          value <= 0 ||
          value >= 1
        : offset.some((v) => !v.trim()) ||
          position.some(
            (v) => !Number.isFinite(v) || Math.abs(v) > 1_000_000,
          ) ||
          position.every((v) => v === 0)
    ) {
      setError(
        kind === 'edge'
          ? '分割比例必须大于 0 且小于 1。'
          : '挤出位移必须有限、非零且在坐标范围内。',
      );
      return;
    }
    const id = crypto.randomUUID();
    const operation =
      kind === 'edge'
        ? {
            kind: 'mesh.edge.split',
            partId,
            edgeId: target.id,
            fraction: value,
            vertexId: `vertex:split-${id}`,
            firstEdgeId: `edge:split-a-${id}`,
            secondEdgeId: `edge:split-b-${id}`,
          }
        : {
            kind: 'mesh.face.extrude',
            partId,
            faceId: target.id,
            offset: position,
            corners: mesh.faces
              .find((face) => face.id === target.id)!
              .vertices.map((sourceVertexId, index) => ({
                sourceVertexId,
                vertexId: `vertex:extrude-${id}-${index}`,
                verticalEdgeId: `edge:vertical-${id}-${index}`,
                topEdgeId: `edge:top-${id}-${index}`,
                sideFaceId: `face:side-${id}-${index}`,
              })),
          };
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      if (!(await onEdit([operation])))
        setError('拓扑修改未应用，请检查模型诊断；输入已保留。');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="control-mesh-vertices" aria-label="控制网格拓扑">
      <h4>拓扑编辑</h4>
      <form
        aria-label="控制网格拓扑操作"
        aria-busy={busy}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label>
          操作
          <select
            aria-label="拓扑操作类型"
            value={kind}
            disabled={disabled || busy}
            onChange={(e) => {
              setKind(e.target.value as 'edge' | 'face');
              setQuery('');
              setSelected('');
              setError('');
            }}
          >
            <option value="edge">分割边</option>
            <option value="face">挤出面</option>
          </select>
        </label>
        <label>
          查找
          <input
            aria-label="查找拓扑元素"
            value={query}
            disabled={disabled || busy}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <label>
          {kind === 'edge' ? '边' : '面'}
          <select
            aria-label="拓扑目标"
            value={target?.id ?? ''}
            disabled={disabled || busy}
            onChange={(e) => setSelected(e.target.value)}
          >
            {!target && <option value="">请选择目标</option>}
            {matches.map((item) => (
              <option key={item.id} value={item.id}>
                {item.id}
              </option>
            ))}
          </select>
        </label>
        {invalidated && (
          <output>原目标已失效，请重新选择；不会自动操作其他元素。</output>
        )}
        <p>
          共 {items.length} 个{kind === 'edge' ? '边' : '面'}，最多显示 100
          个匹配项。目标使用稳定 ID。
        </p>
        {kind === 'edge' ? (
          <label>
            比例
            <input
              aria-label="边分割比例"
              value={fraction}
              disabled={disabled || busy}
              onChange={(e) => setFraction(e.target.value)}
            />
          </label>
        ) : (
          offset.map((value, index) => (
            <label key={index}>
              位移 {'XYZ'[index]}
              <input
                aria-label={`面挤出 ${'XYZ'[index]}`}
                value={value}
                disabled={disabled || busy}
                onChange={(e) =>
                  setOffset((values) =>
                    values.map((v, i) => (i === index ? e.target.value : v)),
                  )
                }
              />
            </label>
          ))
        )}
        <p>
          {kind === 'edge'
            ? '在边内插入一个顶点，相邻面保持连接。'
            : '沿部件局部坐标挤出，保留顶面 ID 并生成相连侧面。'}{' '}
          应用后可撤销，保存前不会改写文件。
        </p>
        {error && <p role="alert">{error}</p>}
        <button
          aria-label="应用拓扑操作"
          type="submit"
          disabled={disabled || busy || !target}
        >
          {busy
            ? '正在校验拓扑…'
            : kind === 'edge'
              ? '分割选中边'
              : '挤出选中面'}
        </button>
      </form>
    </section>
  );
}
