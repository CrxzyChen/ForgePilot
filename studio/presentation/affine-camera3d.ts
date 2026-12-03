import { animationPoseMatrix, invertAnimationMatrix, multiplyAnimationMatrices } from '../engine-math/animation-math.ts';
import type { AnimationMatrix } from '../contracts/animation-bindings.ts';
import type { Quaternion, Vector3 } from '../contracts/runtime-session-protocol.ts';

/** Preserve the camera's complete affine basis; never decompose world TRS. */
export function affineCamera3d(
  value: unknown,
  navigation?: { rotation: Quaternion; position: Vector3 },
) {
  if (
    !Array.isArray(value) ||
    value.length !== 16 ||
    [...value].some((v) => typeof v !== 'number' || !Number.isFinite(v))
  )
    throw new RangeError('Invalid 3D camera world matrix.');
  let world = [...value] as AnimationMatrix;
  // Validate the original too: navigation must not mask invalid source matrices.
  let inverse = invertAnimationMatrix(world);
  if (navigation) {
    world = multiplyAnimationMatrices(
      world,
      animationPoseMatrix({
        translation: [0, 0, 0],
        rotation: [...navigation.rotation],
        scale: [1, 1, 1],
      }),
    );
    world[12] = navigation.position[0];
    world[13] = navigation.position[1];
    world[14] = navigation.position[2];
    inverse = invertAnimationMatrix(world);
  }
  const view = new Float32Array(inverse);
  const gpuWorld = new Float32Array(world);
  if (
    view.some((v) => !Number.isFinite(v)) ||
    gpuWorld.some((v) => !Number.isFinite(v))
  )
    throw new RangeError('3D camera world/view matrix exceeds GPU range.');
  return {
    view,
    inverse,
    mirrored:
      world[0] * (world[5] * world[10] - world[9] * world[6]) -
        world[4] * (world[1] * world[10] - world[9] * world[2]) +
        world[8] * (world[1] * world[6] - world[5] * world[2]) <
      0,
    position: [world[12], world[13], world[14]] as Vector3,
  };
}
