import type { AnimationSource } from '../contracts/animation-source.ts';
import { copyAnimationSample } from './animation-pose-copy.ts';
import type { AnimationInstance } from '../contracts/animation-bindings.ts';
import { animationInstancePosition } from './animation-instance-sampling.ts';
import { sampleAnimationSourceTick } from './animation-sampler.ts';

/** One draw call only. Sources and instances have already passed resource/binding admission. */
export class AnimationFrameCache {
  #values = new Map<string, ReturnType<typeof sampleAnimationSourceTick>>();
  #entries = 0;
  sampled = 0;
  reused = 0;
  readonly enabled: boolean;
  constructor(enabled = true) {
    this.enabled = enabled;
  }
  sample(
    source: AnimationSource,
    sourceHash: string,
    state: AnimationInstance,
    tick: number,
  ) {
    const clip = source.clips.find((c) => c.id === state.clipId);
    if (!clip || state.animationId !== source.animationId)
      throw new Error('ANIMATION_FRAME_SOURCE: invalid source/clip');
    const position = animationInstancePosition(source, state, tick);
    const time = state.loop
      ? position % clip.durationTicks
      : Math.min(position, clip.durationTicks);
    const key = JSON.stringify([sourceHash, clip.id, time]);
    const cached = this.enabled ? this.#values.get(key) : undefined;
    if (cached) {
      this.reused++;
      return copyAnimationSample(cached);
    }
    const result = sampleAnimationSourceTick(source, clip.id, time);
    this.sampled++;
    if (
      this.enabled &&
      this.#values.size < 4096 &&
      this.#entries + result.poses.length <= 1_000_000
    ) {
      this.#values.set(key, copyAnimationSample(result));
      this.#entries += result.poses.length;
    }
    return result;
  }
}
