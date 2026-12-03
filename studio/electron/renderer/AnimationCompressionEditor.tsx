import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { useRef, useState } from 'react';
import type { compressAnimationSource } from '../../animation/animation-compression.ts';

import { AnimationHistory } from './AnimationHistory.tsx';
import { useAnimationQuery } from './use-animation-query.ts';

type Report = ReturnType<typeof compressAnimationSource>['report'];
type Props = {
  path: string;
  sourceHash: string;
  disabled: boolean;
  onChanged: () => Promise<void>;
};
const unwrap = <T,>(result: CommandResult<T>) => {
  if (!result.ok) throw Error(result.error.message);
  return result.value;
};
const fields = [
  ['translationError', '位置误差上限', '0.001'],
  ['rotationErrorRadians', '旋转误差上限（弧度）', '0.001'],
  ['scaleError', '缩放误差上限', '0.001'],
  ['sampleStepTicks', '误差采样间隔（tick）', '0.25'],
] as const;
const guarantees: Record<string, string> = {
  'exact-plateaus': '阶跃平台精确保留',
  'sampled-angular-error': '采样角度误差',
  'continuous-local-vector-error': '连续局部向量误差',
  'continuous-angular-bernstein-bound': '连续角度误差界',
  'continuous-local-vector-bernstein-bound': '连续局部向量误差界',
};
export function AnimationCompressionEditor(props: Props) {
  return <Fields key={props.path + props.sourceHash} {...props} />;
}
function Fields({ path, sourceHash, disabled, onChanged }: Props) {
  const api = window.aiGameStudio.workspace;
  const query = useAnimationQuery();
  const [values, setValues] = useState<Record<string, string>>(
    Object.fromEntries(fields.map(([key, , value]) => [key, value])),
  );
  const [report, setReport] = useState<Report | null>(null);
  const [proposal, setProposal] = useState<StudioChangeSet | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const running = useRef(false);
  const pending =
    proposal?.status === 'awaitingApproval' || proposal?.status === 'approved';
  const locked = disabled || busy || pending;
  const valid =
    Object.values(values).every(
      (v) => v.trim() !== '' && Number.isFinite(Number(v)) && Number(v) >= 0,
    ) &&
    Number(values.rotationErrorRadians) <= Math.PI &&
    Number(values.sampleStepTicks) > 0 &&
    Number(values.sampleStepTicks) <= 1;
  const run = async (work: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (reason) {
      setError(String(reason));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const preview = async () => {
    setReport(null);
    const data = unwrap(
      await query.execute('animation.compress.preview', {
        path,
        expectedSourceHash: sourceHash,
        translationError: Number(values.translationError),
        rotationErrorRadians: Number(values.rotationErrorRadians),
        scaleError: Number(values.scaleError),
        sampleStepTicks: Number(values.sampleStepTicks),
      }),
    ).data as {
      compressionReport: Report;
      operations: { command: string; input: Record<string, unknown> }[];
    };
    setReport(data.compressionReport);
    if (
      data.compressionReport.tracks.every((t) => t.inputKeys === t.outputKeys)
    )
      return;
    setProposal(
      unwrap(
        await query.propose({
          summary: '压缩动画关键帧',
          operations: data.operations,
        }),
      ),
    );
  };
  return (
    <section
      className="directional-shadow-editor animation-machine-editor"
      aria-label="动画压缩"
      aria-busy={busy}
    >
      <p>
        削减冗余关键帧，保留片段时长。误差按局部通道计算，不代表最终蒙皮位移；变形目标保持原样。
      </p>
      {disabled && <output>请先保存修改并解决外部文件冲突。</output>}
      {fields.map(([key, label]) => (
        <label className="component-field" key={key}>
          <span>{label}</span>
          <input
            aria-label={label}
            inputMode="decimal"
            value={values[key]}
            disabled={locked}
            onChange={(e) => {
              setValues({ ...values, [key]: e.target.value });
              setReport(null);
            }}
          />
        </label>
      ))}
      <p>
        旋转误差范围 0–π；采样间隔大于 0、至多 1
        tick。线性旋转仅验证采样点，不能保证点间误差。
      </p>
      <div className="model-part-actions">
        <button disabled={locked || !valid} onClick={() => void run(preview)}>
          {busy ? '处理中…' : '预览动画压缩'}
        </button>
      </div>
      {query.phase && (
        <div className="model-part-actions">
          <output>{query.phase}</output>
          <button
            disabled={query.cancelling}
            onClick={() => void query.cancel()}
          >
            取消动画计算
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {report && (
        <div aria-label="动画压缩误差报告">
          <output>
            关键帧 {report.tracks.reduce((n, t) => n + t.inputKeys, 0)} →{' '}
            {report.tracks.reduce((n, t) => n + t.outputKeys, 0)} · 紧凑源数据{' '}
            {report.inputBytes} → {report.outputBytes} 字节
          </output>
          {report.tracks.every((t) => t.inputKeys === t.outputKeys) && (
            <p>当前容差下没有可削减的关键帧，无需保存。</p>
          )}
          <details>
            <summary>逐轨道误差</summary>
            {report.tracks.map((t) => (
              <div key={t.clipId + '/' + t.trackId}>
                <code>
                  {t.clipId} / {t.trackId}
                </code>
                <p>
                  {t.inputKeys} → {t.outputKeys} 帧 · 最大采样误差{' '}
                  {t.maxError.toPrecision(5)} · 上限 {t.tolerance} · 最差 tick{' '}
                  {t.worstTick} · {t.sampleCount} 个采样点
                </p>
                <p>
                  {guarantees[t.guarantee] ?? t.guarantee}
                  {t.continuousErrorUpperBound !== undefined
                    ? ` · 连续误差界 ${t.continuousErrorUpperBound.toPrecision(5)}`
                    : ''}
                </p>
              </div>
            ))}
          </details>
        </div>
      )}
      {pending && (
        <>
          <p>压缩已预览，确认后保存。依赖旧修订的场景或资源需重新校验。</p>
          <details>
            <summary>查看源文件变更</summary>
            <pre>{proposal.files.map((f) => f.afterText).join('\n')}</pre>
          </details>
          <div className="model-part-actions">
            <button
              disabled={busy || disabled}
              onClick={() =>
                void run(async () => {
                  if (proposal.status === 'awaitingApproval')
                    unwrap(
                      await query.approve(
                        proposal.id,
                        proposal.operations.map((o) => o.id),
                        setProposal,
                      ),
                    );
                  setProposal(unwrap(await api.changeSets.apply(proposal.id)));
                  await onChanged();
                })
              }
            >
              确认动画压缩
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
              取消动画压缩
            </button>
          </div>
        </>
      )}
      <AnimationHistory
        path={path}
        sourceHash={sourceHash}
        disabled={locked}
        onChanged={onChanged}
      />
    </section>
  );
}
