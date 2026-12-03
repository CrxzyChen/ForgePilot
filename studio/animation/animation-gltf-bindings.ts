import { ModelDocumentError } from '../contracts/model-error.ts';
import { readAnimationGltfAccessor } from './animation-gltf-accessor.ts';
import { animationIdentity, animationWorldMatrices, invertAnimationMatrix, multiplyAnimationMatrices } from '../engine-math/animation-math.ts';
import type { AnimationSkeleton, AnimationSkin } from '../contracts/animation-source.ts';
import type { AnimationMatrix } from '../contracts/animation-bindings.ts';

/** Preserve glTF matrices verbatim. Default node pose is not necessarily the bind pose. */
export function readAnimationGltfBindings(input: {
  document: Record<string, unknown>;
  buffers: readonly Uint8Array[];
  skinIndex: number;
  jointIds: readonly string[];
  skeleton: AnimationSkeleton;
}): {
  bindings: AnimationSkin['bindings'];
  defaultPoseMismatchBoneIds: string[];
  implicitIdentity: boolean;
} {
  const { document, buffers, skinIndex, jointIds, skeleton } = input;
  const path = `/skins/${skinIndex}`;
  const fail = (suffix: string, message: string): never => {
    throw new ModelDocumentError(
      'ANIMATION_GLTF_BINDINGS_INVALID',
      `${path}${suffix}`,
      message,
    );
  };
  if (
    !Array.isArray(document.skins) ||
    document.skins.length > 128 ||
    !Number.isSafeInteger(skinIndex) ||
    skinIndex < 0 ||
    skinIndex >= document.skins.length
  )
    fail('', 'Invalid skin reference.');
  const value: unknown = (document.skins as unknown[])[skinIndex];
  if (!value || typeof value !== 'object' || Array.isArray(value))
    fail('', 'Expected a skin object.');
  const skin = value as Record<string, unknown>;
  if (
    !Array.isArray(skin.joints) ||
    !skin.joints.length ||
    skin.joints.length > 1024 ||
    skin.joints.length !== jointIds.length ||
    new Set(jointIds).size !== jointIds.length
  )
    fail(
      '/joints',
      'Joint identity mapping must match the source joint table.',
    );
  const worlds = animationWorldMatrices(skeleton.bones);
  for (const id of jointIds)
    if (!worlds.has(id))
      fail('/joints', 'Mapped joint is absent from the skeleton.');
  const implicitIdentity = skin.inverseBindMatrices === undefined;
  const decoded = implicitIdentity
    ? null
    : readAnimationGltfAccessor(
        document,
        buffers,
        skin.inverseBindMatrices,
        'inverseBindMatrices',
      );
  if (decoded && decoded.count < jointIds.length)
    fail(
      '/inverseBindMatrices',
      'Inverse bind accessor has fewer matrices than joints.',
    );
  const defaultPoseMismatchBoneIds: string[] = [];
  const bindings = jointIds.map((boneId, index) => {
    const inverseBindMatrix = decoded
      ? (decoded.values.slice(index * 16, index * 16 + 16) as AnimationMatrix)
      : animationIdentity();
    // Affine and invertibility checks do not assume agreement with the default pose.
    invertAnimationMatrix(
      inverseBindMatrix,
      `${path}/inverseBindMatrices/${index}`,
    );
    const residual = multiplyAnimationMatrices(
      worlds.get(boneId)!,
      inverseBindMatrix,
    );
    if (
      residual.some(
        (value, at) => Math.abs(value - (at % 5 === 0 ? 1 : 0)) > 1e-5,
      )
    )
      defaultPoseMismatchBoneIds.push(boneId);
    return { boneId, inverseBindMatrix };
  });
  return { bindings, defaultPoseMismatchBoneIds, implicitIdentity };
}
