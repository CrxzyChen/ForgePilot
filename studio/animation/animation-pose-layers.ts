import { interpolateAnimationRotation, type AnimationSample } from './animation-sampler.ts';
import type { AnimationPose, AnimationQuaternion } from '../contracts/animation-source.ts';
import type { AnimationVector3 } from '../contracts/animation-bindings.ts';

type Poses = AnimationSample['poses'];
/** Explicit semantic targets. null affects every target; [] affects none.
 * Parent masks never implicitly propagate to children. Hierarchy is evaluated
 * after all layers have composed their local poses. */
export type AnimationPoseMask =
  { id: string; kind: 'bone' | 'node'; weight: number }[] | null;
export type AnimationPoseLayer = {
  id: string;
  weight: number;
  mask: AnimationPoseMask;
  poses: Poses;
} & ({ mode: 'override' } | { mode: 'additive'; reference: Poses });

const key = (p: { id: string; kind: string }) => p.kind + ':' + p.id;
const weightValid = (value: number) =>
  Number.isFinite(value) && value >= 0 && value <= 1;
const normalized = (q: AnimationQuaternion): AnimationQuaternion => {
  const length = Math.hypot(...q);
  if (!Number.isFinite(length) || length < 1e-12)
    throw new RangeError('Singular layer rotation.');
  return q.map((v) => v / length) as AnimationQuaternion;
};
function multiply(
  a: AnimationQuaternion,
  b: AnimationQuaternion,
): AnimationQuaternion {
  const [x, y, z, w] = a,
    [u, v, s, t] = b;
  return normalized([
    w * u + x * t + y * s - z * v,
    w * v - x * s + y * t + z * u,
    w * s + x * v - y * u + z * t,
    w * t - x * u - y * v - z * s,
  ]);
}
function index(poses: Poses) {
  if (poses.length > 16384) throw new RangeError('Layer pose budget exceeded.');
  const result = new Map<string, AnimationPose>();
  for (const p of poses) {
    if (!p.id || !['node', 'bone'].includes(p.kind) || result.has(key(p)))
      throw new RangeError('Duplicate or invalid layer target.');
    if (
      p.pose.translation.length !== 3 ||
      p.pose.scale.length !== 3 ||
      p.pose.rotation.length !== 4 ||
      [...p.pose.translation, ...p.pose.scale, ...p.pose.rotation].some(
        (v) => !Number.isFinite(v),
      )
    )
      throw new RangeError('Invalid layer pose.');
    normalized(p.pose.rotation);
    result.set(key(p), p.pose);
  }
  return result;
}
/** Ordered local-space composition. Additive rotation is base *
 * slerp(identity, inverse(reference) * sample, weight); scale uses a ratio.
 * Pure operation: no input mutation or hidden simulation clock. */
export function composeAnimationPoseLayers(
  base: Poses,
  layers: readonly AnimationPoseLayer[],
): Poses {
  if (
    layers.length > 32 ||
    new Set(layers.map((l) => l.id)).size !== layers.length
  )
    throw new RangeError('Duplicate layer identity or layer budget exceeded.');
  const targets = index(base);
  let result = structuredClone(base);
  for (const layer of layers) {
    if (
      !layer.id ||
      !weightValid(layer.weight) ||
      !['override', 'additive'].includes(layer.mode)
    )
      throw new RangeError('Invalid layer identity, mode or weight.');
    const samples = index(layer.poses),
      reference = layer.mode === 'additive' ? index(layer.reference) : null;
    for (const map of [samples, reference])
      if (
        map &&
        (map.size !== targets.size ||
          [...targets.keys()].some((k) => !map.has(k)))
      )
        throw new RangeError('Layer target set mismatch.');
    const mask = layer.mask === null ? null : new Map<string, number>();
    if (layer.mask !== null)
      for (const entry of layer.mask) {
        if (
          !targets.has(key(entry)) ||
          mask!.has(key(entry)) ||
          !weightValid(entry.weight)
        )
          throw new RangeError('Invalid mask target or weight.');
        mask!.set(key(entry), entry.weight);
      }
    // Validate references even for a disabled layer: validity cannot depend on
    // a transient weight, and later enabling must not reveal latent bad data.
    if (reference)
      for (const pose of reference.values())
        if (pose.scale.some((v) => Math.abs(v) < 1e-12))
          throw new RangeError('Additive reference scale is singular.');
    result = result.map((p) => {
      const weight =
        layer.weight * (mask === null ? 1 : (mask.get(key(p)) ?? 0));
      if (weight === 0) return p;
      const sample = samples.get(key(p))!,
        prior = p.pose;
      let pose: AnimationPose;
      if (layer.mode === 'override') {
        const vector = (a: AnimationVector3, b: AnimationVector3) =>
          a.map((v, i) => v + (b[i] - v) * weight) as AnimationVector3;
        pose = {
          translation: vector(prior.translation, sample.translation),
          scale: vector(prior.scale, sample.scale),
          rotation: interpolateAnimationRotation(
            prior.rotation,
            sample.rotation,
            weight,
          ),
        };
      } else {
        const ref = reference!.get(key(p))!,
          q = normalized(ref.rotation);
        const delta = multiply(
          [-q[0], -q[1], -q[2], q[3]],
          normalized(sample.rotation),
        );
        pose = {
          translation: prior.translation.map(
            (v, i) => v + (sample.translation[i] - ref.translation[i]) * weight,
          ) as AnimationVector3,
          scale: prior.scale.map(
            (v, i) => v * (1 + (sample.scale[i] / ref.scale[i] - 1) * weight),
          ) as AnimationVector3,
          rotation: multiply(
            normalized(prior.rotation),
            interpolateAnimationRotation([0, 0, 0, 1], delta, weight),
          ),
        };
      }
      if (
        [...pose.translation, ...pose.scale, ...pose.rotation].some(
          (v) => !Number.isFinite(v),
        )
      )
        throw new RangeError('Layer output overflow.');
      return { ...p, pose };
    });
  }
  return result;
}
