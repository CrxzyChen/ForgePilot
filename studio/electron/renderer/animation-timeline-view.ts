import type { AnimationClip } from '../../contracts/animation-source.ts';
/** Read-only display projection. Source validation remains the shared animation command. */
export function animationTimelineView(
  value: Record<string, unknown> | null,
  selectedId: string,
) {
  if (!value || !Object.hasOwn(value, 'animationId')) return null;
  if (
    !['1.0.0', '1.1.0', '1.2.0', '1.3.0'].includes(String(value.schemaVersion)) ||
    !Number.isSafeInteger(value.ticksPerSecond) ||
    Number(value.ticksPerSecond) < 1 ||
    !Array.isArray(value.clips) ||
    value.clips.length > 1024
  )
    throw new Error('动画源的版本、时间精度或片段列表无效。');
  const clips = value.clips as AnimationClip[];
  if (
    clips.some(
      (clip) =>
        !clip ||
        typeof clip.id !== 'string' ||
        !Number.isFinite(clip.durationTicks) ||
        clip.durationTicks < 0 ||
        !Array.isArray(clip.tracks),
    )
  )
    throw new Error('动画片段缺少有效的身份、时长或轨道。');
  const clip = clips.find((item) => item.id === selectedId) ?? clips[0];
  const frequency = Number(value.ticksPerSecond);
  const sourceTracks = clip?.tracks ?? [];
  let truncated = sourceTracks.length > 256;
  const tracks = sourceTracks.slice(0, 256).map((track) => {
    if (
      !track ||
      typeof track.id !== 'string' ||
      !track.target ||
      typeof track.target.id !== 'string' ||
      !Array.isArray(track.keys)
    )
      throw new Error('动画轨道缺少有效的目标或关键帧。');
    truncated ||= track.keys.length > 1000;
    return {
      id: track.id,
      target: track.target.id,
      property: `${track.path} · ${track.interpolation}`,
      keyframes: track.keys.slice(0, 1000).map((key) => {
        if (
          !key ||
          typeof key.id !== 'string' ||
          !Number.isFinite(key.tick) ||
          key.tick < 0
        )
          throw new Error('动画关键帧时间无效。');
        return { id: key.id, time: key.tick / frequency, value: key.value };
      }),
    };
  });
  return {
    clips: clips.map((item) => item.id),
    clipId: clip?.id ?? '',
    duration: (clip?.durationTicks ?? 0) / frequency,
    tracks,
    totalTracks: sourceTracks.length,
    truncated,
  };
}
