import type { AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationMatrix } from '../contracts/animation-bindings.ts';
import type { AnimationInstance } from '../contracts/animation-bindings.ts';
import { parseAnimationInstance } from './animation-instance.ts';
import { sampleAnimationNodeMeshTransform as sampleValidatedNodeMesh } from './animation-node-mesh-sampling.ts';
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
  parseAnimationInstance(JSON.stringify(state), source);
  return sampleValidatedNodeMesh(
    source,
    bindingId,
    meshResourceId,
    meshPartId,
    state,
    tick,
  );
}
