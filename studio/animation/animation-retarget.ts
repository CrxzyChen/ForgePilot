import { animationWorldMatrices } from '../engine-math/animation-math.ts';
import type { AnimationPose, AnimationQuaternion, AnimationSkeleton } from '../contracts/animation-source.ts';
import type { AnimationVector3 } from '../contracts/animation-bindings.ts';
export type AnimationRetargetMapping = {
  sourceBoneId: string;
  targetBoneId: string;
  /** Zero preserves the target rest offset. Root locomotion commonly uses a height ratio. */ translationScale: number;
};
const identity: AnimationQuaternion = [0, 0, 0, 1];
function unit(q: AnimationQuaternion): AnimationQuaternion {
  const size = Math.hypot(...q);
  if (!Number.isFinite(size) || size < 1e-12)
    throw Error('ANIMATION_RETARGET_ROTATION');
  return q.map((v) => v / size) as AnimationQuaternion;
}
const inverse = (q: AnimationQuaternion): AnimationQuaternion => [
  -q[0],
  -q[1],
  -q[2],
  q[3],
];
function multiply(
  a: AnimationQuaternion,
  b: AnimationQuaternion,
): AnimationQuaternion {
  const [x, y, z, w] = a,
    [u, v, t, s] = b;
  return unit([
    w * u + x * s + y * t - z * v,
    w * v - x * t + y * s + z * u,
    w * t + x * v - y * u + z * s,
    w * s - x * u - y * v - z * t,
  ]);
}
function rotate(q: AnimationQuaternion, p: AnimationVector3): AnimationVector3 {
  const [x, y, z, w] = q,
    [a, b, c] = p,
    tx = 2 * (y * c - z * b),
    ty = 2 * (z * a - x * c),
    tz = 2 * (x * b - y * a);
  return [
    a + w * tx + y * tz - z * ty,
    b + w * ty + z * tx - x * tz,
    c + w * tz + x * ty - y * tx,
  ];
}
/** Pose-space core. Source and target skeletons share coordinates/units. World-rest
 * rotational deltas preserve target bone axes, target rest translations preserve
 * proportions. Displacement vectors are converted between rest-parent frames.
 * Unmapped target bones retain local rest poses and inherit their evaluated parents.
 * No mesh, clip, resource or input mutation; protocol/baking are separate layers. */
export function retargetAnimationPose(
  source: AnimationSkeleton,
  target: AnimationSkeleton,
  sampled: ReadonlyMap<string, AnimationPose>,
  mapping: readonly AnimationRetargetMapping[],
) {
  if (
    source.bones.length > 512 ||
    target.bones.length > 512 ||
    mapping.length > 512
  )
    throw Error('ANIMATION_RETARGET_BUDGET');
  const src = new Map(source.bones.map((b) => [b.id, b])),
    dst = new Map(target.bones.map((b) => [b.id, b]));
  if (src.size !== source.bones.length || dst.size !== target.bones.length)
    throw Error('ANIMATION_RETARGET_DUPLICATE_BONE');
  // Validate parents/cycles independently of serialization order.
  animationWorldMatrices(source.bones);
  animationWorldMatrices(target.bones);
  animationWorldMatrices(source.bones, sampled);
  for (const bone of [...source.bones, ...target.bones]) {
    if (bone.pose.translation.some((v) => !Number.isFinite(v)))
      throw Error('ANIMATION_RETARGET_TRANSLATION');
    const s = bone.pose.scale;
    if (
      s.some((v) => !Number.isFinite(v) || v <= 0) ||
      Math.max(...s) - Math.min(...s) > s[0] * 1e-8
    )
      throw Error('ANIMATION_RETARGET_SCALE');
  }
  for (const bone of source.bones) {
    const p = sampled.get(bone.id) ?? bone.pose;
    if (p.translation.some((v) => !Number.isFinite(v)))
      throw Error('ANIMATION_RETARGET_TRANSLATION');
    if (
      p.scale.some(
        (v, i) =>
          !Number.isFinite(v) || Math.abs(v - bone.pose.scale[i]) > 1e-8,
      )
    )
      throw Error('ANIMATION_RETARGET_ANIMATED_SCALE');
  }
  const byTarget = new Map<string, AnimationRetargetMapping>(),
    sources = new Set<string>();
  for (const m of mapping) {
    if (
      !src.has(m.sourceBoneId) ||
      !dst.has(m.targetBoneId) ||
      sources.has(m.sourceBoneId) ||
      byTarget.has(m.targetBoneId) ||
      !Number.isFinite(m.translationScale) ||
      m.translationScale < 0 ||
      m.translationScale > 1e6
    )
      throw Error('ANIMATION_RETARGET_MAPPING');
    sources.add(m.sourceBoneId);
    byTarget.set(m.targetBoneId, m);
  }
  const rotations = (
    bones: typeof src,
    poses?: ReadonlyMap<string, AnimationPose>,
  ) => {
    const result = new Map<string, AnimationQuaternion>();
    const get = (id: string | null): AnimationQuaternion => {
      if (id === null) return identity;
      const cached = result.get(id);
      if (cached) return cached;
      const b = bones.get(id)!;
      const q = multiply(
        get(b.parentId),
        unit((poses?.get(id) ?? b.pose).rotation),
      );
      result.set(id, q);
      return q;
    };
    for (const id of bones.keys()) get(id);
    return get;
  };
  const sourceRest = rotations(src),
    sourcePose = rotations(src, sampled),
    targetRest = rotations(dst);
  const restScales = (bones: typeof src) => {
    const cache = new Map<string, number>();
    const get = (id: string | null): number => {
      if (id === null) return 1;
      const prior = cache.get(id);
      if (prior !== undefined) return prior;
      const b = bones.get(id)!;
      const scale = get(b.parentId) * b.pose.scale[0];
      if (!Number.isFinite(scale) || scale <= 0)
        throw Error('ANIMATION_RETARGET_SCALE');
      cache.set(id, scale);
      return scale;
    };
    return get;
  };
  const sourceScale = restScales(src),
    targetScale = restScales(dst);
  const output = new Map<string, AnimationPose>(),
    world = new Map<string, AnimationQuaternion>();
  const evaluate = (id: string | null): AnimationQuaternion => {
    if (id === null) return identity;
    const cached = world.get(id);
    if (cached) return cached;
    const bone = dst.get(id)!,
      parent = evaluate(bone.parentId),
      pose = structuredClone(bone.pose),
      m = byTarget.get(id);
    if (m) {
      const original = src.get(m.sourceBoneId)!,
        animated = sampled.get(original.id) ?? original.pose;
      const desired = multiply(
        multiply(sourcePose(original.id), inverse(sourceRest(original.id))),
        targetRest(id),
      );
      pose.rotation = multiply(inverse(parent), desired);
      const displacement = animated.translation.map(
        (v, i) => v - original.pose.translation[i],
      ) as AnimationVector3;
      const aligned = rotate(
        multiply(
          inverse(targetRest(bone.parentId)),
          sourceRest(original.parentId),
        ),
        displacement,
      );
      const scaleRatio =
        sourceScale(original.parentId) / targetScale(bone.parentId);
      pose.translation = pose.translation.map(
        (v, i) => v + aligned[i] * m.translationScale * scaleRatio,
      ) as AnimationVector3;
      if (pose.translation.some((v) => !Number.isFinite(v)))
        throw Error('ANIMATION_RETARGET_TRANSLATION');
    }
    output.set(id, pose);
    const q = multiply(parent, unit(pose.rotation));
    world.set(id, q);
    return q;
  };
  for (const id of [...dst.keys()].sort()) evaluate(id);
  return {
    poses: new Map(
      [...output].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    ),
    mapped: mapping.length,
    unmappedTargetBones: [...dst.keys()]
      .filter((id) => !byTarget.has(id))
      .sort(),
  };
}
