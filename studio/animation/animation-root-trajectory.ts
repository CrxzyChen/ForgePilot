import { sampleAnimationTrack } from './animation-sampler.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationVector3 } from '../contracts/animation-bindings.ts';

/** One source-clip cycle in root-local coordinates, not accumulated actor motion.
 * Only the selected translation track is sampled; unrelated skins are not evaluated. */
export function sampleAnimationRootTrajectory(
  source: AnimationSource,
  clipId: string,
  target: { kind: 'bone' | 'node'; id: string },
  segments = 64,
) {
  if (!Number.isSafeInteger(segments) || segments < 1 || segments > 256)
    throw new RangeError('Trajectory requires 1–256 segments.');
  const clip = source.clips.find((c) => c.id === clipId);
  const nodes =
    target.kind === 'node'
      ? source.nodes
      : source.skeletons.flatMap((s) => s.bones);
  const root = nodes.find((n) => n.id === target.id);
  if (!clip || !root || root.parentId !== null)
    throw new RangeError(
      'Trajectory requires an existing clip and hierarchy root.',
    );
  const track = clip.tracks.find(
    (t) =>
      t.target.kind === target.kind &&
      t.target.id === target.id &&
      t.path === 'translation',
  );
  const count = clip.durationTicks === 0 ? 0 : segments;
  return Array.from({ length: count + 1 }, (_, i) => {
    const tick = count ? (clip.durationTicks * i) / count : 0;
    return {
      tick,
      position: (track
        ? sampleAnimationTrack(track, tick)
        : [...root.pose.translation]) as AnimationVector3,
    };
  });
}
