import type { SharedAssetPreview } from '../../../../contracts/library-preview.ts';
import type { SharedAssetRelease } from '../../../../contracts/shared-assets.ts';

export function matchesSharedAnimationPreview(
  value: SharedAssetPreview,
  release: SharedAssetRelease,
  releaseHash: string,
  clipId = release.content.animation?.previewClipId,
) {
  if (release.content.kind !== 'animation') return value.kind !== 'animation';
  if (value.kind !== 'animation' || !release.content.animation) return false;
  const id = value.identity,
    pkg = release.content.animation,
    clip = value.clips.find((c) => c.id === clipId);
  return (
    id.libraryId === release.libraryId &&
    id.assetId === release.assetId &&
    id.revision === release.revision &&
    id.releaseHash === releaseHash &&
    id.resourceId === release.content.resourceId &&
    id.sourceHash === pkg.sourceHash &&
    id.skinId === pkg.skinId &&
    id.meshResourceId === pkg.meshResourceId &&
    id.clipId === clipId &&
    !!clip &&
    Number.isFinite(clip.durationTicks) &&
    clip.durationTicks > 0 &&
    Number.isFinite(value.ticksPerSecond) &&
    value.ticksPerSecond > 0 &&
    value.samples.length === 4 &&
    value.samples.every(
      (sample, i) =>
        sample.index === i &&
        Number.isFinite(sample.positionTick) &&
        sample.positionTick === (clip.durationTicks * i) / 4 &&
        sample.width === 960 &&
        sample.height === 540 &&
        /^[a-f0-9]{64}$/u.test(sample.sourceHash) &&
        sample.sourceHash === sample.stateHash &&
        sample.dataUrl.startsWith('data:image/png;base64,'),
    )
  );
}
