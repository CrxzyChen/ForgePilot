import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { AnimationHistory } from './AnimationHistory.tsx';
import { useAnimationQuery } from './use-animation-query.ts';
import { useRef, useState } from 'react';
import type { AnimationSource, AnimationKey, AnimationTrack } from '../../contracts/animation-source.ts';
import type { AnimationKeyEdit } from '../../animation/animation-key-edit.ts';

const unwrap = <T,>(r: CommandResult<T>): T => {
  if (!r.ok) throw Error(r.error.message);
  return r.value;
};
export type AnimationKeySelection = { trackId: string; keyId: string };
export function AnimationKeyEditor({
  path,
  sourceText,
  sourceHash,
  clipId,
  tick,
  selection,
  disabled,
  onSelect,
  onChanged,
}: {
  path: string;
  sourceText: string;
  sourceHash: string;
  clipId: string;
  tick: number;
  selection: AnimationKeySelection | null;
  disabled: boolean;
  onSelect: (selection: AnimationKeySelection) => void;
  onChanged: () => Promise<void>;
}) {
  const [proposal, setProposal] = useState<StudioChangeSet | null>(null);
  const [error, setError] = useState('');
  const [trimReport, setTrimReport] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const background = useAnimationQuery();
  let source;
  try {
    source = JSON.parse(sourceText) as AnimationSource;
    if (
      !Array.isArray(source.clips) ||
      source.clips.some(
        (c) =>
          !Array.isArray(c.tracks) ||
          c.tracks.some(
            (t) =>
              !t.target ||
              !Array.isArray(t.keys) ||
              t.keys.some(
                (k) =>
                  !Array.isArray(k.value) ||
                  (k.inTangent !== undefined && !Array.isArray(k.inTangent)) ||
                  (k.outTangent !== undefined && !Array.isArray(k.outTangent)),
              ),
          ),
      )
    )
      throw Error('Invalid editor fields');
  } catch {
    return <p>请先修正动画源再编辑关键帧。</p>;
  }
  const clip = source.clips.find((c) => c.id === clipId);
  const track =
    clip?.tracks.find((t) => t.id === selection?.trackId) ?? clip?.tracks[0];
  const key =
    track?.keys.find((k) => k.id === selection?.keyId) ?? track?.keys[0];
  const api = window.aiGameStudio.workspace;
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
  const pending =
    proposal?.status === 'awaitingApproval' || proposal?.status === 'approved';
  const locked = disabled || busy || pending;
  const preview = (edit: AnimationKeyEdit) =>
    void run(async () => {
      if (!track) return;
      setTrimReport('');
      const result = unwrap(
        await background.execute('animation.keys.preview', {
          path,
          expectedSourceHash: sourceHash,
          clipId,
          trackId: track.id,
          edit,
        }),
      );
      const data = result.data as {
        operations: { command: string; input: Record<string, unknown> }[];
      };
      setProposal(
        unwrap(
          await background.propose({
            summary: '编辑动画关键帧',
            operations: data.operations,
          }),
        ),
      );
    });
  const previewTrim = (
    startTick: number,
    endTick: number,
    rotationToleranceRadians: number,
  ) =>
    void run(async () => {
      const result = unwrap(
        await background.execute('animation.clip.trim_preview', {
          path,
          expectedSourceHash: sourceHash,
          clipId,
          startTick,
          endTick,
          rotationToleranceRadians,
        }),
      );
      const data = result.data as {
        operations: { command: string; input: Record<string, unknown> }[];
        trim: {
          reports: { maxMeasuredAngularError: number; outputKeys: number }[];
        };
      };
      setTrimReport(
        `裁剪后 ${endTick - startTick} tick；${data.trim.reports.reduce((n, r) => n + r.outputKeys, 0)} 个关键帧；旋转最大测得误差 ${Math.max(0, ...data.trim.reports.map((r) => r.maxMeasuredAngularError)).toPrecision(3)} rad。`,
      );
      setProposal(
        unwrap(
          await background.propose({
            summary: '裁剪动画片段',
            operations: data.operations,
          }),
        ),
      );
    });
  return (
    <section
      className="directional-shadow-editor animation-key-editor"
      aria-label="关键帧编辑"
      aria-busy={busy}
    >
      <strong>关键帧编辑</strong>
      {disabled && <p>请先保存源文件，再编辑关键帧。</p>}
      <label className="component-field">
        <span>轨道</span>
        <select
          aria-label="编辑轨道"
          disabled={locked}
          value={track?.id ?? ''}
          onChange={(e) => onSelect({ trackId: e.target.value, keyId: '' })}
        >
          {clip?.tracks.map((t) => (
            <option key={t.id} value={t.id}>
              {t.target.id} · {t.path}
            </option>
          ))}
        </select>
      </label>
      <label className="component-field">
        <span>关键帧</span>
        <select
          aria-label="编辑关键帧"
          disabled={locked}
          value={key?.id ?? ''}
          onChange={(e) =>
            onSelect({ trackId: track!.id, keyId: e.target.value })
          }
        >
          {track?.keys.map((k) => (
            <option key={k.id} value={k.id}>
              {k.tick} · {k.id}
            </option>
          ))}
        </select>
      </label>
      {track && key && (
        <KeyFields
          key={JSON.stringify([sourceHash, track.id, key.id])}
          track={track}
          frame={key}
          tick={tick}
          duration={clip!.durationTicks}
          disabled={locked}
          onPreview={preview}
        />
      )}
      {clip && (
        <ClipTrimFields
          key={JSON.stringify([clipId, sourceHash])}
          duration={clip.durationTicks}
          disabled={locked}
          onPreview={previewTrim}
        />
      )}
      {background.phase && (
        <div className="model-part-actions">
          <output>{background.phase}</output>
          <button
            disabled={background.cancelling}
            onClick={() => void background.cancel()}
          >
            取消关键帧计算
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {pending && (
        <>
          <p>变更已预览，确认后保存。</p>
          {trimReport && <output data-trim-report>{trimReport}</output>}
          <details>
            <summary>查看源文件变更</summary>
            <pre>{proposal.files?.map((d) => d.afterText).join('\n')}</pre>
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
                  setProposal(unwrap(await api.changeSets.apply(proposal.id)));
                  await onChanged();
                })
              }
            >
              确认动画编辑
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
              取消动画编辑
            </button>
          </div>
        </>
      )}
      <AnimationHistory
        key={path}
        path={path}
        sourceHash={sourceHash}
        disabled={Boolean(locked)}
        onChanged={onChanged}
      />
    </section>
  );
}
function KeyFields({
  track,
  frame,
  tick,
  duration,
  disabled,
  onPreview,
}: {
  track: AnimationTrack;
  frame: AnimationKey;
  tick: number;
  duration: number;
  disabled: boolean;
  onPreview: (edit: AnimationKeyEdit) => void;
}) {
  // Seconds-to-ticks round trips may differ by a few ulps at an integer frame.
  const nearestTick = Math.round(tick);
  const insertionTick =
    Math.abs(tick - nearestTick) <=
    32 * Number.EPSILON * Math.max(1, Math.abs(tick))
      ? nearestTick
      : tick;
  const [time, setTime] = useState(String(frame.tick));
  const [value, setValue] = useState(frame.value.map(String));
  const [incoming, setIncoming] = useState(
    (frame.inTangent ?? frame.value.map(() => 0)).map(String),
  );
  const [outgoing, setOutgoing] = useState(
    (frame.outTangent ?? frame.value.map(() => 0)).map(String),
  );
  const [interpolation, setInterpolation] = useState(track.interpolation);
  const validNumbers = (v: string[]) =>
    v.every((s) => s.trim() !== '' && Number.isFinite(Number(s)));
  const valid =
    validNumbers([time, ...value, ...incoming, ...outgoing]) &&
    Number(time) >= 0 &&
    Number(time) <= duration;
  const updated = (id: string, t: number): AnimationKey => ({
    id,
    tick: t,
    value: value.map(Number) as AnimationKey['value'],
    ...(track.interpolation === 'CUBICSPLINE'
      ? {
          inTangent: incoming.map(Number) as AnimationKey['value'],
          outTangent: outgoing.map(Number) as AnimationKey['value'],
        }
      : {}),
  });
  const fields = (
    label: string,
    values: string[],
    set: (v: string[]) => void,
  ) =>
    values.map((v, i) => (
      <label className="component-field" key={label + i}>
        <span>
          {label} {'XYZW'[i]}
        </span>
        <input
          aria-label={`${label} ${'XYZW'[i]}`}
          type="number"
          step="any"
          value={v}
          disabled={disabled}
          onChange={(e) =>
            set(values.map((s, j) => (i === j ? e.target.value : s)))
          }
        />
      </label>
    ));
  return (
    <>
      <label className="component-field">
        <span>时间（tick）</span>
        <input
          aria-label="关键帧时间"
          type="number"
          min={0}
          max={duration}
          step="any"
          value={time}
          disabled={disabled}
          onChange={(e) => setTime(e.target.value)}
        />
      </label>
      {fields('数值', value, setValue)}
      {track.path === 'rotation' && <p>旋转使用单位四元数 XYZW。</p>}
      {track.interpolation === 'CUBICSPLINE' && (
        <>
          {fields('入切线', incoming, setIncoming)}
          {fields('出切线', outgoing, setOutgoing)}
        </>
      )}
      <div className="model-part-actions">
        <button
          disabled={disabled || !valid}
          onClick={() =>
            onPreview({
              kind: 'key.upsert',
              key: updated(frame.id, Number(time)),
            })
          }
        >
          预览修改关键帧
        </button>
        <button
          disabled={disabled || !valid || tick < 0 || tick > duration}
          onClick={() =>
            onPreview({
              kind: 'key.upsert',
              key: updated('key:' + crypto.randomUUID(), insertionTick),
            })
          }
        >
          在播放头添加
        </button>
        <button
          disabled={disabled || track.keys.length <= 1}
          onClick={() => onPreview({ kind: 'key.remove', keyId: frame.id })}
        >
          预览删除关键帧
        </button>
      </div>
      <label className="component-field">
        <span>插值</span>
        <select
          aria-label="轨道插值"
          disabled={disabled}
          value={interpolation}
          onChange={(e) =>
            setInterpolation(e.target.value as AnimationTrack['interpolation'])
          }
        >
          {['STEP', 'LINEAR', 'CUBICSPLINE'].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <div className="model-part-actions">
        <button
          disabled={disabled || interpolation === track.interpolation}
          onClick={() =>
            onPreview({ kind: 'track.interpolation', interpolation })
          }
        >
          预览插值变更
        </button>
      </div>
    </>
  );
}

function ClipTrimFields({
  duration,
  disabled,
  onPreview,
}: {
  duration: number;
  disabled: boolean;
  onPreview: (start: number, end: number, tolerance: number) => void;
}) {
  const [start, setStart] = useState('0'),
    [end, setEnd] = useState(String(duration)),
    [tolerance, setTolerance] = useState('0.0001');
  const a = Number(start),
    b = Number(end),
    t = Number(tolerance);
  const valid =
    [start, end, tolerance].every(
      (v) => v.trim() !== '' && Number.isFinite(Number(v)),
    ) &&
    a >= 0 &&
    b > a &&
    b <= duration &&
    t >= 1e-6 &&
    t <= 0.01;
  return (
    <details className="animation-clip-trim">
      <summary>裁剪片段</summary>
      <label className="component-field">
        <span>起点（tick）</span>
        <input
          aria-label="裁剪起点"
          type="number"
          min={0}
          max={duration}
          step="any"
          value={start}
          disabled={disabled}
          onChange={(e) => setStart(e.target.value)}
        />
      </label>
      <label className="component-field">
        <span>终点（tick）</span>
        <input
          aria-label="裁剪终点"
          type="number"
          min={0}
          max={duration}
          step="any"
          value={end}
          disabled={disabled}
          onChange={(e) => setEnd(e.target.value)}
        />
      </label>
      <label className="component-field">
        <span>旋转容差（rad）</span>
        <input
          aria-label="裁剪旋转容差"
          type="number"
          min={1e-6}
          max={0.01}
          step="any"
          value={tolerance}
          disabled={disabled}
          onChange={(e) => setTolerance(e.target.value)}
        />
      </label>
      <p>
        保留区间并从零开始。旋转轨道会重采样，报告为采样点测得误差；事件时间和状态机检查点需重新校验。
      </p>
      <div className="model-part-actions">
        <button
          disabled={disabled || !valid || (a === 0 && b === duration)}
          onClick={() => onPreview(a, b, t)}
        >
          预览片段裁剪
        </button>
      </div>
    </details>
  );
}
