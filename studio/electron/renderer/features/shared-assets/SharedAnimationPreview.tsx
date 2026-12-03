import type { SharedAssetPreview } from '../../../../contracts/library-preview.ts';

/* oxlint-disable next/no-img-element -- Verified local native GPU preview output. */


export function SharedAnimationPreview({
  value,
  onClip,
  pendingClip,
  busy = false,
}: {
  value: Extract<SharedAssetPreview, { kind: 'animation' }>;
  onClip?: (clipId: string) => void;
  pendingClip?: string;
  busy?: boolean;
}) {
  return (
    <section className="shared-animation-preview" aria-busy={!!pendingClip}>
      <label>
        动作采样
        <select
          aria-label="动画预览动作"
          value={pendingClip ?? value.identity.clipId}
          disabled={!onClip || busy}
          onChange={(e) => onClip?.(e.target.value)}
        >
          {value.clips.map((clip) => (
            <option key={clip.id} value={clip.id}>
              {clip.id} ·{' '}
              {(clip.durationTicks / value.ticksPerSecond).toFixed(2)} 秒
            </option>
          ))}
        </select>
      </label>
      {pendingClip && (
        <output>正在准备所选动作；以下仍为上次完成的样本。</output>
      )}
      <div className="shared-animation-samples">
        {value.samples.map((sample) => (
          <figure key={sample.index}>
            <img
              src={sample.dataUrl}
              alt={`${value.identity.clipId} · ${sample.index * 25}% 姿态`}
            />
            <figcaption>
              {sample.index * 25}% ·{' '}
              {(sample.positionTick / value.ticksPerSecond).toFixed(2)} 秒
            </figcaption>
          </figure>
        ))}
      </div>
      <small>
        所选动作的四个姿态 ·
        原生蒙皮与模型材质。采样预览不包含游戏控制脚本或连续播放。
      </small>
    </section>
  );
}
