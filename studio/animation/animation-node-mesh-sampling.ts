import type { AnimationSource, AnimationNodeTransformSource } from '../contracts/animation-source.ts';
import type { AnimationMatrix } from '../contracts/animation-bindings.ts';
import type { AnimationInstance } from '../contracts/animation-bindings.ts';
import { sampleAnimationInstance } from './animation-instance-sampling.ts';
import type { AnimationSample } from './animation-sampler.ts';
import { animationWorldMatrices, multiplyAnimationMatrices } from '../engine-math/animation-math.ts';
/** Unskinned model-space geometry is first morphed, then transformed by the
 * sampled node world matrix times its explicit model-to-node bind matrix. */
export function sampleAnimationNodeMeshTransform(
  source: AnimationSource,
  bindingId: string,
  meshResourceId: string,
  meshPartId: string,
  state: AnimationInstance,
  tick: number,
): AnimationMatrix {
  if (
    state.animationId !== source.animationId ||
    !source.clips.some((c) => c.id === state.clipId)
  )
    throw Error('ANIMATION_REFERENCE');
  return animationNodeMeshPoseTransform(
    source,
    bindingId,
    meshResourceId,
    meshPartId,
    sampleAnimationInstance(source, state, tick).poses,
  );
}

/** Consume final composed poses, preserving node hierarchy and the authored bind matrix. */
export function animationNodeMeshPoseTransform(
  source: AnimationNodeTransformSource,
  bindingId: string,
  meshResourceId: string,
  meshPartId: string,
  sampledPoses: AnimationSample['poses'],
): AnimationMatrix {
  const binding = source.meshes?.find((m) => m.id === bindingId);
  if (
    !binding ||
    binding.meshResourceId !== meshResourceId ||
    binding.meshPartId !== meshPartId
  )
    throw Error('ANIMATION_NODE_MESH_REFERENCE');
  const poses = new Map(
    sampledPoses.filter((p) => p.kind === 'node').map((p) => [p.id, p.pose]),
  );
  const world = animationWorldMatrices(source.nodes, poses);
  return multiplyAnimationMatrices(
    world.get(binding.nodeId)!,
    binding.bindMatrix,
  );
}
