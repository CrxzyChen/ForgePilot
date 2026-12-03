import type { AnimationMorphSet } from './animation-morph.ts';

export type AnimationMorphRetargetProfile = {
  schemaVersion: '1.0.0';
  id: string;
  sourceMorphId: string;
  targetMorphId: string;
  mapping: {
    sourceTargetId: string;
    targetTargetId: string;
    scale: number;
    bias: number;
  }[];
};
type Resource = Pick<AnimationMorphSet, 'id' | 'targets'>;
/** Map sampled donor expression weights onto the target's own deformation.
 * One donor may drive several targets; each target has exactly one driver.
 * Unmapped target expressions retain their defaults. Instance overrides belong
 * after this stage. No clip-ID guessing, geometry transfer, clamping or mutation. */
export function retargetAnimationMorphWeights(
  source: Resource,
  target: Resource,
  sampled: Readonly<Record<string, number>>,
  profile: AnimationMorphRetargetProfile,
): Record<string, number> {
  const valid = (v: number) => Number.isFinite(v) && Math.abs(v) <= 1e6;
  if (
    profile.schemaVersion !== '1.0.0' ||
    profile.sourceMorphId !== source.id ||
    profile.targetMorphId !== target.id ||
    !profile.mapping.length ||
    profile.mapping.length > 64
  )
    throw Error('ANIMATION_MORPH_RETARGET_PROFILE');
  for (const resource of [source, target])
    if (
      !resource.targets.length ||
      resource.targets.length > 64 ||
      new Set(resource.targets.map((t) => t.id)).size !==
        resource.targets.length ||
      resource.targets.some((t) => !valid(t.defaultWeight))
    )
      throw Error('ANIMATION_MORPH_RETARGET_RESOURCE');
  const inputs = new Map(source.targets.map((t) => [t.id, t.defaultWeight]));
  const outputs = new Map(target.targets.map((t) => [t.id, t.defaultWeight]));
  for (const [id, weight] of Object.entries(sampled)) {
    if (!inputs.has(id) || !valid(weight))
      throw Error('ANIMATION_MORPH_RETARGET_WEIGHT');
    inputs.set(id, weight);
  }
  const assigned = new Set<string>();
  for (const entry of profile.mapping) {
    if (
      !inputs.has(entry.sourceTargetId) ||
      !outputs.has(entry.targetTargetId) ||
      assigned.has(entry.targetTargetId) ||
      !valid(entry.scale) ||
      !valid(entry.bias)
    )
      throw Error('ANIMATION_MORPH_RETARGET_MAPPING');
    const weight = inputs.get(entry.sourceTargetId)! * entry.scale + entry.bias;
    if (!valid(weight)) throw Error('ANIMATION_MORPH_RETARGET_WEIGHT');
    outputs.set(entry.targetTargetId, weight);
    assigned.add(entry.targetTargetId);
  }
  return Object.fromEntries(
    [...outputs].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}
