import type { AnimationCrossfade } from '../contracts/animation-bindings.ts';

import { sampleAnimationInstance } from './animation-instance-sampling.ts';
import { interpolateAnimationRotation } from './animation-sampler.ts';
import type { AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationVector3 } from '../contracts/animation-bindings.ts';

/** Pure sampling of a validated source and instances; never advances hidden state. */
export function sampleAnimationCrossfade(
  source: AnimationSource,
  transition: AnimationCrossfade,
  tick: number,
) {
  const { startTick, durationTicks, from, to } = transition;
  if (
    transition.schemaVersion !== '1.0.0' ||
    !Number.isSafeInteger(startTick) ||
    startTick < 0 ||
    !Number.isSafeInteger(durationTicks) ||
    durationTicks < 0 ||
    !Number.isSafeInteger(startTick + durationTicks) ||
    !Number.isSafeInteger(tick) ||
    tick < startTick
  )
    throw new RangeError('Invalid crossfade time or version.');
  if (
    from.animationId !== source.animationId ||
    to.animationId !== source.animationId ||
    from.simulationTicksPerSecond !== to.simulationTicksPerSecond
  )
    throw new RangeError(
      'Crossfade instances must share source and simulation clock.',
    );
  const weight =
    durationTicks === 0 ? 1 : Math.min(1, (tick - startTick) / durationTicks);
  const a = sampleAnimationInstance(source, from, tick),
    b = sampleAnimationInstance(source, to, tick);
  const targets = new Map(b.poses.map((p) => [p.id, p]));
  const poses = a.poses.map((p) => {
    const q = targets.get(p.id);
    if (!q || q.kind !== p.kind)
      throw new RangeError('Crossfade target mismatch.');
    const vector = (x: AnimationVector3, y: AnimationVector3) =>
      x.map((v, i) => v + (y[i] - v) * weight) as AnimationVector3;
    return {
      id: p.id,
      kind: p.kind,
      pose: {
        translation: vector(p.pose.translation, q.pose.translation),
        rotation: interpolateAnimationRotation(
          p.pose.rotation,
          q.pose.rotation,
          weight,
        ),
        scale: vector(p.pose.scale, q.pose.scale),
      },
    };
  });
  return {
    weight,
    complete: weight === 1,
    fromSourceTick: a.sourceTick,
    toSourceTick: b.sourceTick,
    poses,
  };
}
