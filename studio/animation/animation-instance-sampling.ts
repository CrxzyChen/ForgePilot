import type { AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationInstance } from '../contracts/animation-bindings.ts';
import { sampleAnimationSourceTick } from './animation-sampler.ts';

/** Instances use absolute simulation time and carry their own playback anchors. */
export function animationInstancePosition(
  source: AnimationSource,
  state: AnimationInstance,
  tick: number,
): number {
  if (!Number.isSafeInteger(tick) || tick < state.anchorTick)
    throw new RangeError(
      'Tick precedes playback anchor or is not a safe integer.',
    );
  if (!state.playing || state.speed.numerator === 0) return state.positionTick;
  const delta = tick - state.anchorTick;
  const numerator = delta * source.ticksPerSecond * state.speed.numerator;
  if (!Number.isSafeInteger(numerator))
    throw new RangeError('Playback time exceeds safe precision.');
  const position =
    state.positionTick +
    (state.playing
      ? numerator / (state.simulationTicksPerSecond * state.speed.denominator)
      : 0);
  if (!Number.isFinite(position) || position > Number.MAX_SAFE_INTEGER)
    throw new RangeError('Playback position exceeds safe precision.');
  return position;
}
export function sampleAnimationInstance(
  source: AnimationSource,
  state: AnimationInstance,
  tick: number,
) {
  return sampleAnimationSourceTick(
    source,
    state.clipId,
    animationInstancePosition(source, state, tick),
    state.loop,
  );
}
