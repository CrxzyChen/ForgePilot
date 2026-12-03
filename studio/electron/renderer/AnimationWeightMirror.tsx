import type { AnimationCommandInputs } from '../../contracts/commands/animation-inputs.generated.ts';
import { useState } from 'react';
import { useAnimationQuery } from './use-animation-query.ts';
import type { AnimationSkin } from '../../contracts/animation-source.ts';
type PairReport = {
  complete: boolean;
  vertexMap: { fromVertexId: string; toVertexId: string }[];
  unmatched: string[];
  ambiguous: { vertexId: string; candidates: string[] }[];
  dependencies: { meshes: { skinId: string; sourceHash: string }[] };
};
export function AnimationWeightMirror({
  path,
  sourceHash,
  meshHash,
  skin,
  maximum,
  disabled,
  onPreview,
}: {
  path: string;
  sourceHash: string;
  meshHash: string;
  skin: AnimationSkin;
  maximum: number;
  disabled: boolean;
  onPreview: (
    input: Omit<
      AnimationCommandInputs['animation.weights.edit_preview'],
      'path' | 'expectedSourceHash' | 'skinId'
    >,
  ) => Promise<void>;
}) {
  const background = useAnimationQuery();
  const [axis, setAxis] = useState<'x' | 'y' | 'z'>('x');
  const [offset, setOffset] = useState(0);
  const [tolerance, setTolerance] = useState(0.001);
  const [direction, setDirection] = useState<
    'positive-to-negative' | 'negative-to-positive'
  >('positive-to-negative');
  const [report, setReport] = useState<PairReport | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [partial, setPartial] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const locked = disabled || busy;
  const values = skin.bindings.map((b) => mapping[b.boneId]);
  const mapped =
    values.every((id) => skin.bindings.some((b) => b.boneId === id)) &&
    new Set(values).size === values.length;
  const invalidate = () => {
    setReport(null);
    setPartial(false);
    setError('');
  };
  const query = async () => {
    setBusy(true);
    setError('');
    setReport(null);
    setPartial(false);
    try {
      const result = await background.execute(
        'animation.weights.mirror_pairs',
        {
          path,
          expectedSourceHash: sourceHash,
          skinId: skin.id,
          axis,
          offset,
          tolerance,
          direction,
        },
      );
      const data = result.value.data as PairReport;
      if (
        data.dependencies.meshes.find((m) => m.skinId === skin.id)
          ?.sourceHash !== meshHash
      )
        throw Error('网格版本已变化，请重新打开动画源。');
      setReport(data);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="animation-weight-mirror" aria-busy={busy}>
      <summary>权重镜像</summary>
      <label className="component-field">
        <span>镜像轴</span>
        <select
          aria-label="权重镜像轴"
          value={axis}
          disabled={locked}
          onChange={(e) => {
            const value = e.target.value;
            if (value === 'x' || value === 'y' || value === 'z') setAxis(value);
            invalidate();
          }}
        >
          {['x', 'y', 'z'].map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
      </label>
      <label className="component-field">
        <span>平面偏移</span>
        <input
          type="number"
          step="any"
          aria-label="权重镜像偏移"
          value={offset}
          disabled={locked}
          onChange={(e) => {
            setOffset(e.target.valueAsNumber);
            invalidate();
          }}
        />
      </label>
      <label className="component-field">
        <span>配对容差</span>
        <input
          type="number"
          min="0.000001"
          step="0.001"
          aria-label="权重镜像容差"
          value={tolerance}
          disabled={locked}
          onChange={(e) => {
            setTolerance(e.target.valueAsNumber);
            invalidate();
          }}
        />
      </label>
      <label className="component-field">
        <span>方向</span>
        <select
          aria-label="权重镜像方向"
          value={direction}
          disabled={locked}
          onChange={(e) => {
            const value = e.target.value;
            if (
              value === 'positive-to-negative' ||
              value === 'negative-to-positive'
            )
              setDirection(value);
            invalidate();
          }}
        >
          <option value="positive-to-negative">正侧 → 负侧</option>
          <option value="negative-to-positive">负侧 → 正侧</option>
        </select>
      </label>
      <button disabled={locked} onClick={() => void query()}>
        检查镜像配对
      </button>
      {report && (
        <>
          <output>
            配对 {report.vertexMap.length} · 缺失 {report.unmatched.length} ·
            歧义 {report.ambiguous.length}
          </output>
          <details>
            <summary>配对详情</summary>
            {report.vertexMap.map((p) => (
              <p key={p.fromVertexId}>
                {p.fromVertexId} → {p.toVertexId}
              </p>
            ))}
            {report.unmatched.map((id) => (
              <p key={id}>缺失：{id}</p>
            ))}
            {report.ambiguous.map((r) => (
              <p key={r.vertexId}>
                歧义：{r.vertexId} → {r.candidates.join('、')}
              </p>
            ))}
          </details>
          {!report.complete && (
            <label className="component-field">
              <span>仅处理已配对顶点</span>
              <input
                type="checkbox"
                aria-label="仅镜像已配对顶点"
                checked={partial}
                disabled={locked}
                onChange={(e) => setPartial(e.target.checked)}
              />
            </label>
          )}
        </>
      )}
      <details>
        <summary>骨骼对应</summary>
        <p>逐一指定目标骨骼；左右互换须显式设置，中线骨骼可保持自身。</p>
        <button
          disabled={locked}
          onClick={() =>
            setMapping(
              Object.fromEntries(
                skin.bindings.map((b) => [b.boneId, b.boneId]),
              ),
            )
          }
        >
          全部保持原骨骼
        </button>
        {skin.bindings.map((b) => (
          <label className="component-field" key={b.boneId}>
            <span title={b.boneId}>{b.boneId}</span>
            <select
              aria-label={`镜像骨骼 ${b.boneId}`}
              disabled={locked}
              value={mapping[b.boneId] ?? ''}
              onChange={(e) =>
                setMapping((prior) => ({
                  ...prior,
                  [b.boneId]: e.target.value,
                }))
              }
            >
              <option value="">选择对应骨骼</option>
              {skin.bindings.map((target) => (
                <option
                  key={target.boneId}
                  disabled={Object.entries(mapping).some(
                    ([from, to]) => from !== b.boneId && to === target.boneId,
                  )}
                >
                  {target.boneId}
                </option>
              ))}
            </select>
          </label>
        ))}
      </details>
      {!mapped && <output>请完成一对一骨骼对应。</output>}
      {background.phase && (
        <div className="model-part-actions">
          <output>{background.phase}</output>
          <button
            disabled={background.cancelling}
            onClick={() => void background.cancel()}
          >
            取消镜像检测
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <button
        disabled={
          locked ||
          !mapped ||
          !report?.vertexMap.length ||
          (!report.complete && !partial)
        }
        onClick={() =>
          void onPreview({
            edits: [
              {
                kind: 'weights.mirror',
                vertexMap: report!.vertexMap,
                boneMap: skin.bindings.map((b) => ({
                  fromBoneId: b.boneId,
                  toBoneId: mapping[b.boneId],
                })),
                maxInfluences: maximum,
              },
            ],
          })
        }
      >
        预览权重镜像
      </button>
    </details>
  );
}
