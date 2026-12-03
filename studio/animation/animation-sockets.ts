import type { AnimationSource } from '../contracts/animation-source.ts';
import type { AnimationMatrix } from '../contracts/animation-bindings.ts';
import type { AnimationSample } from './animation-sampler.ts';
import { animationWorldMatrices, multiplyAnimationMatrices, invertAnimationMatrix } from '../engine-math/animation-math.ts';

export type AnimationSocket = {
  id: string;
  skeletonId: string;
  boneId: string;
  /** Bone-local affine transform, retaining nonuniform scale and shear. */
  offset: AnimationMatrix;
};

/** Internal evaluated-pose attachment primitive. Source and poses must already
 * be admitted by the animation sampler. Matrices stay in skeleton coordinates;
 * scene projection supplies the owning object's world transform separately. */
export function sampleAnimationSockets(
  source: AnimationSource,
  poses: AnimationSample['poses'],
  sockets: readonly AnimationSocket[],
): { id: string; matrix: AnimationMatrix }[] {
  if (sockets.length > 256)
    throw new RangeError('Animation socket budget exceeded.');
  const ids = new Set<string>();
  const worlds = new Map<string, Map<string, AnimationMatrix>>();
  const local = new Map(
    poses.filter((p) => p.kind === 'bone').map((p) => [p.id, p.pose]),
  );
  if (local.size !== poses.filter((p) => p.kind === 'bone').length)
    throw new RangeError('Duplicate sampled bone.');
  return sockets.map((socket) => {
    if (
      !/^socket:[a-z0-9][a-z0-9_./-]*$/.test(socket.id) ||
      socket.id.length > 160 ||
      ids.has(socket.id)
    )
      throw new RangeError('Invalid or duplicate animation socket identity.');
    ids.add(socket.id);
    const skeleton = source.skeletons.find((s) => s.id === socket.skeletonId);
    if (!skeleton || !skeleton.bones.some((b) => b.id === socket.boneId))
      throw new RangeError('Unresolved animation socket bone.');
    if (!Array.isArray(socket.offset) || socket.offset.length !== 16)
      throw new RangeError('Invalid animation socket offset.');
    invertAnimationMatrix(socket.offset, '/sockets/' + socket.id + '/offset');
    if (!worlds.has(skeleton.id)) {
      const nodes = skeleton.bones.map((b) => {
        const pose = local.get(b.id);
        if (!pose)
          throw new RangeError('Incomplete sampled skeleton for socket.');
        return { ...b, pose };
      });
      worlds.set(skeleton.id, animationWorldMatrices(nodes));
    }
    return {
      id: socket.id,
      matrix: multiplyAnimationMatrices(
        worlds.get(skeleton.id)!.get(socket.boneId)!,
        socket.offset,
      ),
    };
  });
}
