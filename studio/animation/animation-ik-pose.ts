import { animationWorldMatrices } from '../engine-math/animation-math.ts';
import { interpolateAnimationRotation } from './animation-sampler.ts';
import { solveTwoBonePositions } from './animation-two-bone-ik.ts';
import type { AnimationSkeleton, AnimationPose, AnimationQuaternion as Quat } from '../contracts/animation-source.ts';
import type { AnimationVector3 as Vec3 } from '../contracts/animation-bindings.ts';
export type TwoBoneIkConstraint = {
  rootBoneId: string;
  jointBoneId: string;
  tipBoneId: string;
  target: Vec3;
  pole: Vec3;
  minBend: number;
  maxBend: number;
  weight: number;
};
const sub = (a: Vec3, b: Vec3) => a.map((v, i) => v - b[i]) as Vec3;
const normalize = (q: Quat) => {
  const length = Math.hypot(...q);
  if (!Number.isFinite(length) || length < 1e-12)
    throw Error('ANIMATION_IK_POSE: invalid quaternion');
  return q.map((v) => v / length) as Quat;
};
const multiply = (a: Quat, b: Quat): Quat =>
  normalize([
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ]);
const inverse = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
function fromTo(a: Vec3, b: Vec3): Quat {
  const al = Math.hypot(...a),
    bl = Math.hypot(...b);
  const u = a.map((v) => v / al),
    v = b.map((v) => v / bl);
  const dot = u.reduce((s, n, i) => s + n * v[i], 0);
  if (dot < -1 + 1e-12) {
    const i = [0, 1, 2].sort(
      (i, j) => Math.abs(u[i]) - Math.abs(u[j]) || i - j,
    )[0];
    const axis = [i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0];
    return normalize([
      u[1] * axis[2] - u[2] * axis[1],
      u[2] * axis[0] - u[0] * axis[2],
      u[0] * axis[1] - u[1] * axis[0],
      0,
    ]);
  }
  return normalize([
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
    1 + Math.min(1, dot),
  ]);
}
/** Apply after sampled/blended local poses, before skin palettes. Source/bind translations never change. */
export function solveTwoBonePose(
  skeleton: AnimationSkeleton,
  sampled: ReadonlyMap<string, AnimationPose>,
  constraint: TwoBoneIkConstraint,
) {
  const byId = new Map(skeleton.bones.map((b) => [b.id, b]));
  const { rootBoneId, jointBoneId, tipBoneId, weight } = constraint;
  if (
    byId.size !== skeleton.bones.length ||
    new Set([rootBoneId, jointBoneId, tipBoneId]).size !== 3 ||
    !byId.has(rootBoneId) ||
    byId.get(jointBoneId)?.parentId !== rootBoneId ||
    byId.get(tipBoneId)?.parentId !== jointBoneId
  )
    throw Error(
      'ANIMATION_IK_CHAIN: expected three distinct consecutive bones',
    );
  if (!Number.isFinite(weight) || weight < 0 || weight > 1)
    throw Error('ANIMATION_IK_ARGUMENT: weight outside [0,1]');
  const poses = new Map(
    [...sampled].map(([id, p]) => [id, structuredClone(p)]),
  );
  for (const bone of skeleton.bones)
    if (!poses.has(bone.id)) poses.set(bone.id, structuredClone(bone.pose));
  const original = new Map(
    [...poses].map(([id, p]) => [id, structuredClone(p)]),
  );
  // Compose first to diagnose cycles/missing ancestors before walking the chain.
  let world = animationWorldMatrices(skeleton.bones, poses);
  const worldRotation = (id: string | null): Quat => {
    const chain: Quat[] = [];
    while (id !== null) {
      const bone = byId.get(id)!,
        pose = poses.get(id)!;
      const [x, y, z] = pose.scale;
      if (
        ![x, y, z].every(Number.isFinite) ||
        x <= 0 ||
        Math.max(Math.abs(x - y), Math.abs(x - z)) > x * 1e-8
      )
        throw Error(
          'ANIMATION_IK_SCALE: chain requires positive uniform local scale',
        );
      chain.push(normalize(pose.rotation));
      id = bone.parentId;
    }
    return chain.reverse().reduce(multiply, [0, 0, 0, 1] as Quat);
  };
  worldRotation(tipBoneId);
  const position = (id: string) => world.get(id)!.slice(12, 15) as Vec3;
  const root = position(rootBoneId),
    joint = position(jointBoneId),
    tip = position(tipBoneId);
  const solved = solveTwoBonePositions({ ...constraint, root, joint, tip });
  const turn = (id: string, from: Vec3, to: Vec3) => {
    const parent = worldRotation(byId.get(id)!.parentId);
    const localDelta = multiply(
      multiply(inverse(parent), fromTo(from, to)),
      parent,
    );
    poses.get(id)!.rotation = multiply(localDelta, poses.get(id)!.rotation);
    world = animationWorldMatrices(skeleton.bones, poses);
  };
  turn(rootBoneId, sub(joint, root), sub(solved.joint, root));
  turn(
    jointBoneId,
    sub(position(tipBoneId), position(jointBoneId)),
    sub(solved.tip, solved.joint),
  );
  for (const id of [rootBoneId, jointBoneId])
    poses.get(id)!.rotation = interpolateAnimationRotation(
      original.get(id)!.rotation,
      poses.get(id)!.rotation,
      weight,
    );
  world = animationWorldMatrices(skeleton.bones, poses);
  const actualTip = position(tipBoneId);
  return {
    poses,
    solved,
    actualTip,
    residual: Math.hypot(...sub(actualTip, constraint.target)),
  };
}
