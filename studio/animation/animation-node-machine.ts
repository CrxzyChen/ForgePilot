import type { AnimationSource } from '../contracts/animation-source.ts';
import { sampleAnimationMachine } from './animation-state-machine.ts';
import { type AnimationMachineState } from '../contracts/animation-bindings.ts';
import { sampleAnimationMachineMorphWeights, type AnimationMorphSet } from './animation-morph.ts';
import { animationNodeMeshPoseTransform } from './animation-node-mesh-sampling.ts';

/** Node geometry and expression channels share the machine checkpoint and fade clock. */
export function sampleAnimationNodeMachine(
  source: AnimationSource,
  bindingId: string,
  meshResourceId: string,
  meshPartId: string,
  state: AnimationMachineState,
  morph?: AnimationMorphSet,
) {
  if (
    morph &&
    (morph.animationId !== source.animationId ||
      morph.meshResourceId !== meshResourceId ||
      morph.meshPartId !== meshPartId)
  )
    throw Error('ANIMATION_NODE_MORPH_REFERENCE');
  return {
    matrix: animationNodeMeshPoseTransform(
      source,
      bindingId,
      meshResourceId,
      meshPartId,
      sampleAnimationMachine(source, state),
    ),
    weights: morph
      ? sampleAnimationMachineMorphWeights(morph, source, state)
      : {},
  };
}
