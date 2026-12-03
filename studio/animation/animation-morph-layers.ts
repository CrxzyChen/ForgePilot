import type { AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationLayerStack } from './animation-layer-stack.ts';
import type { AnimationLayerInstance } from '../contracts/animation-bindings.ts';
import { sampleAnimationLayerInstance } from './animation-layer-instance-sampling.ts';
import { sampleAnimationMorphWeights, type AnimationMorphSet } from './animation-morph.ts';
/** Internal scalar channels use the existing ordered blend/layer algebra.
 * Explicit skeletal masks exclude these channels; null includes all channels. */
export function sampleAnimationLayerMorphWeights(
  set: AnimationMorphSet,
  source: AnimationSource,
  stack: AnimationLayerStack,
  state: AnimationLayerInstance,
) {
  const used = new Set([
    ...source.nodes.map((n) => n.id),
    ...source.skeletons.flatMap((s) => s.bones.map((b) => b.id)),
  ]);
  const ids = new Map<string, string>();
  for (const target of [...set.targets].sort((a, b) =>
    a.id < b.id ? -1 : 1,
  )) {
    let id = 'morph-channel:' + target.id;
    while (used.has(id)) id += '-derived';
    used.add(id);
    ids.set(target.id, id);
  }
  const channels = (weights: Record<string, number>) =>
    [...ids].map(([target, id]) => ({
      id,
      kind: 'node' as const,
      pose: {
        translation: [weights[target], 0, 0] as [number, number, number],
        rotation: [0, 0, 0, 1] as [number, number, number, number],
        scale: [1, 1, 1] as [number, number, number],
      },
    }));
  const sample = sampleAnimationLayerInstance(source, stack, state, {
    rest: channels(
      Object.fromEntries(set.targets.map((t) => [t.id, t.defaultWeight])),
    ),
    sample: (p) =>
      channels(sampleAnimationMorphWeights(set, source, p, state.tick).weights),
  });
  const poses = new Map(sample.poses.map((p) => [p.id, p.pose]));
  return Object.fromEntries(
    [...ids].map(([target, id]) => {
      const weight = poses.get(id)!.translation[0];
      if (!Number.isFinite(weight) || Math.abs(weight) > 1e6)
        throw Error('ANIMATION_MORPH_WEIGHT_BUDGET');
      return [target, weight];
    }),
  );
}
