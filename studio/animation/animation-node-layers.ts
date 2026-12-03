import type { AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationLayerStack } from './animation-layer-stack.ts';
import type { AnimationLayerInstance } from '../contracts/animation-bindings.ts';
import type { AnimationMorphSet } from './animation-morph.ts';
import { sampleAnimationLayerInstance } from './animation-layer-instance-sampling.ts';
import { sampleAnimationLayerMorphWeights } from './animation-morph-layers.ts';
import { animationNodeMeshPoseTransform } from './animation-node-mesh-sampling.ts';

/** Shared fixed-tick node geometry and morph sampling from one layer checkpoint. */
export function sampleAnimationNodeLayers(
  source: AnimationSource,
  bindingId: string,
  meshResourceId: string,
  meshPartId: string,
  stack: AnimationLayerStack,
  state: AnimationLayerInstance,
  morph?: AnimationMorphSet,
) {
  if (
    morph &&
    (morph.animationId !== source.animationId ||
      morph.meshResourceId !== meshResourceId ||
      morph.meshPartId !== meshPartId)
  )
    throw Error('ANIMATION_NODE_MORPH_REFERENCE');
  const sampled = sampleAnimationLayerInstance(source, stack, state);
  return {
    matrix: animationNodeMeshPoseTransform(
      source,
      bindingId,
      meshResourceId,
      meshPartId,
      sampled.poses,
    ),
    weights: morph
      ? sampleAnimationLayerMorphWeights(morph, source, stack, state)
      : {},
  };
}
