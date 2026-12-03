import type { CommandResult } from '../../contracts/commands/result.ts';
import { useRef, useState } from 'react';
import type { AnimationSource } from '../../contracts/animation-source.ts';
import type { AnimationSample } from '../../animation/animation-sampler.ts';

function unwrap<T>(result: CommandResult<T>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}
/** Saved-source inspection through the same commands used by Engine MCP. */
export function AnimationSourceInspector({
  path,
  sourceHash,
  dirty,
}: {
  path: string;
  sourceHash: string;
  dirty: boolean;
}) {
  const [source, setSource] = useState<AnimationSource | null>(null);
  const [clip, setClip] = useState('');
  const [tick, setTick] = useState('0');
  const [sample, setSample] = useState<AnimationSample | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const execute = async (
    command: string,
    extra: Record<string, unknown> = {},
  ) =>
    unwrap(
      await window.aiGameStudio.workspace.execute(command, {
        path,
        expectedSourceHash: sourceHash,
        ...extra,
      }),
    ).data;
  const run = async (action: () => Promise<void>) => {
    if (running.current || dirty) return;
    running.current = true;
    setBusy(true);
    setError('');
    setStatus('');
    setSample(null);
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const validTick =
    Number.isSafeInteger(Number(tick)) &&
    Number(tick) >= 0 &&
    tick.trim() !== '';
  return (
    <section
      className="animation-source-inspector directional-shadow-editor"
      aria-label="动画源检查"
      aria-busy={busy}
    >
      <strong>动画源检查</strong>
      <p>读取已保存的动画与固定 tick 姿态。当前输出为 CPU 数据。</p>
      {dirty && <output>请先保存修改再检查。</output>}
      <div className="file-inspector-actions">
        <button
          disabled={busy || dirty}
          onClick={() =>
            void run(async () => {
              const value = (await execute('animation.query')) as {
                source: AnimationSource;
              };
              setSource(value.source);
              setClip(value.source.clips[0]?.id ?? '');
              setStatus(`已读取 ${value.source.clips.length} 个片段`);
            })
          }
        >
          {busy ? '处理中…' : '读取动画'}
        </button>
        <button
          disabled={busy || dirty}
          onClick={() =>
            void run(async () => {
              const value = (await execute('animation.dependencies')) as {
                meshes: unknown[];
              };
              setStatus(`依赖通过 · ${value.meshes.length} 个蒙皮`);
            })
          }
        >
          校验依赖
        </button>
      </div>
      {source && (
        <>
          <label className="component-field">
            <span>片段</span>
            <select
              aria-label="动画片段"
              value={clip}
              disabled={busy || dirty || source.clips.length === 0}
              onChange={(e) => {
                setClip(e.target.value);
                setSample(null);
              }}
            >
              {source.clips.length === 0 && <option value="">没有片段</option>}
              {source.clips.map((value) => (
                <option key={value.id} value={value.id}>
                  {value.id}
                </option>
              ))}
            </select>
          </label>
          <label className="component-field">
            <span>Tick（60 Hz）</span>
            <input
              aria-label="动画采样 tick"
              inputMode="numeric"
              value={tick}
              disabled={busy || dirty}
              onChange={(e) => {
                setTick(e.target.value);
                setSample(null);
              }}
            />
          </label>
          <div className="file-inspector-actions">
            <button
              disabled={busy || dirty || !clip || !validTick}
              onClick={() =>
                void run(async () => {
                  const value = (await execute('animation.sample', {
                    clipId: clip,
                    simulationTick: Number(tick),
                    simulationTicksPerSecond: 60,
                  })) as { sample: AnimationSample };
                  setSample(value.sample);
                  setStatus(`姿态已读取 · 源 tick ${value.sample.sourceTick}`);
                })
              }
            >
              读取姿态
            </button>
          </div>
        </>
      )}
      {status && <output>{status}</output>}
      {error && <p role="alert">{error}</p>}
      {sample && (
        <div className="animation-pose-list" aria-label="动画姿态结果">
          {sample.poses.slice(0, 100).map((entry) => (
            <div key={entry.id}>
              <code>{entry.id}</code>
              <span>
                位置{' '}
                {entry.pose.translation
                  .map((v) => Number(v.toFixed(4)))
                  .join(', ')}
              </span>
              <span>
                旋转{' '}
                {entry.pose.rotation
                  .map((v) => Number(v.toFixed(4)))
                  .join(', ')}
              </span>
            </div>
          ))}
          {sample.poses.length > 100 && (
            <p>显示前 100 项，共 {sample.poses.length} 项。</p>
          )}
        </div>
      )}
    </section>
  );
}
