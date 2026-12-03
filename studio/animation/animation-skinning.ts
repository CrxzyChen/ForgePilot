import { animationIdentity, animationWorldMatrices, invertAnimationMatrix, multiplyAnimationMatrices, transformAnimationPoint } from '../engine-math/animation-math.ts';
import { AnimationSourceError, type AnimationPose, type AnimationSource, type AnimationPaletteSource } from '../contracts/animation-source.ts';
import { type AnimationMatrix, type AnimationVector3 } from '../contracts/animation-bindings.ts';

/** CPU reference palette; renderer slots are derived later and never public IDs. */
export function animationSkinPalette(
  source: AnimationPaletteSource,
  skinId: string,
  poses?: ReadonlyMap<string, AnimationPose>,
): Map<string, AnimationMatrix> {
  const skin = source.skins.find((s) => s.id === skinId);
  if (!skin)
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_REFERENCE',
        path: '/skinId',
        message: `Unknown skin ${skinId}.`,
      },
    ]);
  const skeleton = source.skeletons.find((s) => s.id === skin.skeletonId)!;
  const world = animationWorldMatrices(skeleton.bones, poses);
  const inverseMesh = invertAnimationMatrix(skin.bindMatrix);
  return new Map(
    skin.bindings.map((binding) => [
      binding.boneId,
      multiplyAnimationMatrices(
        multiplyAnimationMatrices(
          multiplyAnimationMatrices(inverseMesh, world.get(binding.boneId)!),
          binding.inverseBindMatrix,
        ),
        skin.bindingMode === 'mesh-to-joint'
          ? animationIdentity()
          : skin.bindMatrix,
      ),
    ]),
  );
}

/** Deform semantic authoring vertices; missing geometry fails before producing output. */
export function skinAnimationPositions(
  source: AnimationSource,
  skinId: string,
  vertices: ReadonlyMap<string, AnimationVector3>,
  poses?: ReadonlyMap<string, AnimationPose>,
): Map<string, AnimationVector3> {
  const palette = animationSkinPalette(source, skinId, poses);
  const skin = source.skins.find((s) => s.id === skinId)!;
  const result = new Map<string, AnimationVector3>();
  for (const vertex of skin.vertices) {
    const point = vertices.get(vertex.vertexId);
    if (!point)
      throw new AnimationSourceError([
        {
          code: 'ANIMATION_REFERENCE',
          path: `/vertices/${vertex.vertexId}`,
          message: 'Skin vertex is absent from the linked mesh.',
        },
      ]);
    const output: AnimationVector3 = [0, 0, 0];
    for (const influence of vertex.influences) {
      const transformed = transformAnimationPoint(
        palette.get(influence.boneId)!,
        point,
      );
      for (let i = 0; i < 3; i++)
        output[i] += transformed[i] * influence.weight;
    }
    if (output.some((v) => !Number.isFinite(v)))
      throw new AnimationSourceError([
        {
          code: 'ANIMATION_MATRIX',
          path: `/vertices/${vertex.vertexId}`,
          message: 'Weighted position overflowed.',
        },
      ]);
    result.set(vertex.vertexId, output);
  }
  return result;
}
