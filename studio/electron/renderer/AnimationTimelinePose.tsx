import { AnimationTimelineMesh } from './AnimationTimelineMesh.tsx';
import { AnimationSkeletonPreview } from './AnimationSkeletonPreview.tsx';
import { useEffect, useRef, useState } from 'react';
import { sampleAnimationSourceTick, type AnimationSample } from '../../animation/animation-sampler.ts';
import type { AnimationSource } from '../../contracts/animation-source.ts';

/** Saved-source frame inspection through the shared, hash-guarded sampler. */
export function AnimationTimelinePose({
  path,
  sourceHash,
  clipId,
  time,
  frequency,
  duration,
  dirty,
  onSeek,
}: {
  path: string;
  sourceHash: string;
  clipId: string;
  time: number;
  frequency: number;
  duration: number;
  dirty: boolean;
  onSeek: (time: number) => void;
}) {
  const tick = time * frequency;
  const last = duration * frequency;
  const identity = JSON.stringify([
    path,
    sourceHash,
    clipId,
    tick,
    frequency,
    dirty,
  ]);
  const [result, setResult] = useState<{
    identity: string;
    resourceKey?: string;
    sample?: AnimationSample;
    source?: AnimationSource;
    error?: string;
  } | null>(null);
  const [retry, setRetry] = useState(0);
  const resourceKey = JSON.stringify([
    path,
    sourceHash,
    clipId,
    frequency,
    dirty,
  ]);
  const [playback, setPlayback] = useState<{
    key: string;
    source: AnimationSource;
    tick: number;
    start: number;
  } | null>(null);
  const [starting, setStarting] = useState(false);
  const generation = useRef(0);
  const expectedTick = useRef(tick);
  useEffect(
    () => () => {
      generation.current++;
      setPlayback(null);
    },
    [resourceKey],
  );
  const playing = playback?.key === resourceKey && !dirty;
  useEffect(() => {
    const roundtripError =
      Number.EPSILON *
      Math.max(1, Math.abs(tick), Math.abs(expectedTick.current)) *
      8;
    if (playing && Math.abs(tick - expectedTick.current) > roundtripError)
      setPlayback(null);
  }, [tick, playing]);
  useEffect(() => {
    if (!playing || !playback) return;
    let frame = 0;
    const advance = (now: number) => {
      const next = Math.min(
        last,
        playback.tick + Math.floor(((now - playback.start) * frequency) / 1000),
      );
      expectedTick.current = next;
      onSeek(next / frequency);
      if (next >= last) setPlayback(null);
      else frame = requestAnimationFrame(advance);
    };
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [playing, playback, last, frequency, onSeek]);
  useEffect(() => {
    let current = true;
    if (dirty || !clipId || playing) return;
    const timer = setTimeout(() => {
      void Promise.all([
        window.aiGameStudio.workspace.execute('animation.query', {
          path,
          expectedSourceHash: sourceHash,
        }),
        window.aiGameStudio.workspace.execute('animation.sample', {
          path,
          expectedSourceHash: sourceHash,
          clipId,
          sourceTick: tick,
        }),
      ])
        .then(([query, response]) => {
          if (!current) return;
          if (!query.ok) {
            setResult({ identity, error: query.error.message });
            return;
          }
          if (!response.ok)
            setResult({ identity, error: response.error.message });
          else
            setResult({
              identity,
              resourceKey,
              source: (query.value.data as { source: AnimationSource }).source,
              sample: (response.value.data as { sample: AnimationSample })
                .sample,
            });
        })
        .catch((error) => {
          if (current) setResult({ identity, error: String(error) });
        });
    }, 40);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [
    path,
    sourceHash,
    clipId,
    tick,
    frequency,
    dirty,
    identity,
    retry,
    playing,
    resourceKey,
  ]);
  const visible =
    playing && playback
      ? {
          identity,
          sample: sampleAnimationSourceTick(playback.source, clipId, tick),
          source: playback.source,
          error: undefined,
        }
      : result?.identity === identity
        ? result
        : null;
  const preview = visible?.source
    ? visible
    : result?.resourceKey === resourceKey
      ? result
      : null;
  const seek = (value: number) => {
    setPlayback(null);
    onSeek(value);
  };
  return (
    <section
      className="animation-timeline-pose"
      aria-label="时间轴逐帧观察"
      aria-busy={!dirty && !!clipId && !visible}
    >
      <div className="file-inspector-actions">
        <button
          disabled={dirty || !clipId || last <= 0 || starting}
          onClick={() => {
            if (playing) {
              setPlayback(null);
              return;
            }
            setStarting(true);
            const requestGeneration = generation.current;
            void window.aiGameStudio.workspace
              .execute('animation.query', {
                path,
                expectedSourceHash: sourceHash,
              })
              .then((response) => {
                if (requestGeneration !== generation.current) return;
                if (!response.ok) throw Error(response.error.message);
                const source = (
                  response.value.data as { source: AnimationSource }
                ).source;
                const startTick = tick >= last ? 0 : tick;
                // Only validated saved data enters the pure sampler; wall time selects
                // an absolute frame and never mutates the authoritative simulation.
                sampleAnimationSourceTick(source, clipId, startTick);
                expectedTick.current = startTick;
                onSeek(startTick / frequency);
                setPlayback({
                  key: resourceKey,
                  source,
                  tick: startTick,
                  start: performance.now(),
                });
              })
              .catch((error) => {
                if (requestGeneration === generation.current)
                  setResult({ identity, error: String(error) });
              })
              .finally(() => setStarting(false));
          }}
        >
          {starting ? '读取片段…' : playing ? '暂停预览' : '播放预览'}
        </button>
        <button
          disabled={dirty || !clipId || tick <= 0}
          onClick={() => seek(Math.max(0, Math.ceil(tick) - 1) / frequency)}
        >
          上一帧
        </button>
        <output>
          帧 {Number(tick.toFixed(6))} / {Number(last.toFixed(6))} · {frequency}{' '}
          Hz
        </output>
        <button
          disabled={dirty || !clipId || tick >= last}
          onClick={() => seek(Math.min(last, Math.floor(tick) + 1) / frequency)}
        >
          下一帧
        </button>
      </div>
      {!dirty && preview && (
        <>
          {' '}
          {preview.source && preview.sample && (
            <>
              <AnimationTimelineMesh
                path={path}
                sourceHash={sourceHash}
                source={preview.source}
                clipId={clipId}
                sourceTick={preview.sample.sourceTick}
              />
              <AnimationSkeletonPreview
                key={resourceKey}
                source={preview.source}
                sample={preview.sample}
              />
            </>
          )}{' '}
        </>
      )}
      {dirty ? (
        <p>请先保存动画源，再观察姿态。</p>
      ) : !clipId ? (
        <p>没有可观察的片段。</p>
      ) : !visible ? (
        <output>正在采样当前帧…</output>
      ) : visible.error ? (
        <p role="alert">
          {visible.error}
          <button
            onClick={() => {
              setResult(null);
              setRetry((v) => v + 1);
            }}
          >
            重试采样
          </button>
        </p>
      ) : (
        <>
          <output>已采样源 tick {visible.sample?.sourceTick} · 局部姿态</output>

          <div className="animation-pose-list" aria-label="时间轴姿态结果">
            {visible.sample?.poses.slice(0, 100).map((entry) => (
              <div key={entry.id} data-pose-id={entry.id}>
                <code title={entry.id}>{entry.id}</code>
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
                <span>
                  缩放{' '}
                  {entry.pose.scale.map((v) => Number(v.toFixed(4))).join(', ')}
                </span>
              </div>
            ))}
            {(visible.sample?.poses.length ?? 0) > 100 && (
              <p>显示前 100 项，共 {visible.sample?.poses.length} 项。</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
