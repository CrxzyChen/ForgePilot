import type { AnimationSource } from '../contracts/animation-source.ts';
import { copyAnimationSample } from './animation-pose-copy.ts';
import type { AnimationInstance } from '../contracts/animation-bindings.ts';
import { animationInstancePosition } from './animation-instance-sampling.ts';
import { sampleAnimationSourceTick } from './animation-sampler.ts';

/** Validated source/instances, one explicit simulation tick. No persistent cache or clock. */
export function sampleAnimationInstanceBatch(
  source: AnimationSource,
  instances: readonly AnimationInstance[],
  tick: number,
) {
  const poseCount =
    source.nodes.length +
    source.skeletons.reduce((sum, s) => sum + s.bones.length, 0);
  if (instances.length > 4096 || poseCount * instances.length > 1_000_000)
    throw new Error('ANIMATION_BATCH_BUDGET: instance/pose budget exceeded');
  if (!Number.isSafeInteger(tick) || tick < 0)
    throw new Error('ANIMATION_BATCH_TICK: expected nonnegative safe tick');
  const clips = new Map(source.clips.map((c) => [c.id, c]));
  const ids = new Set<string>();
  // Resolve every request first: malformed late entries cannot produce a partial result.
  const requests = instances.map((state) => {
    if (ids.has(state.instanceId))
      throw new Error('ANIMATION_BATCH_ID: duplicate instance');
    ids.add(state.instanceId);
    const clip = clips.get(state.clipId);
    if (!clip || state.animationId !== source.animationId)
      throw new Error('ANIMATION_BATCH_SOURCE: instance source/clip mismatch');
    const position = animationInstancePosition(source, state, tick);
    const sourceTick = state.loop
      ? position % clip.durationTicks
      : Math.min(position, clip.durationTicks);
    return { state, sourceTick, key: JSON.stringify([clip.id, sourceTick]) };
  });
  const cache = new Map<string, ReturnType<typeof sampleAnimationSourceTick>>();
  const samples = requests.map(({ state, sourceTick, key }) => {
    let sample = cache.get(key);
    if (!sample) {
      sample = sampleAnimationSourceTick(source, state.clipId, sourceTick);
      cache.set(key, sample);
    }
    return { instanceId: state.instanceId, ...copyAnimationSample(sample) };
  });
  return {
    samples,
    stats: {
      instances: instances.length,
      uniqueSamples: cache.size,
      reusedSamples: instances.length - cache.size,
      poseEntries: poseCount * instances.length,
    },
    scope:
      'Pure clip pose sampling; does not dispatch events, root motion or advance machine/layer state.',
  };
}
