import type { AnimationConstraintBinding } from '../contracts/animation-bindings.ts';
import { parseAnimationConstraintBinding } from '../resource-validation/animation-constraint-binding.ts';
import { applyAnimationConstraints, type AnimationConstraintSet } from './animation-constraints.ts';
import type { AnimationPose, AnimationSource } from '../contracts/animation-source.ts';

/** Resolve per-instance targets without changing the shared authoring resource. */
export function resolveAnimationConstraintBinding(
  set: AnimationConstraintSet,
  binding: AnimationConstraintBinding,
) {
  const overrides = new Map(binding.overrides.map((o) => [o.id, o]));
  const known = new Set(set.constraints.map((c) => c.id));
  for (const id of overrides.keys())
    if (!known.has(id))
      throw Error('ANIMATION_CONSTRAINT_OVERRIDE: unknown constraint ' + id);
  return {
    ...set,
    constraints: set.constraints.map((c) => ({
      ...c,
      ...structuredClone(overrides.get(c.id) ?? {}),
    })),
  };
}
/** Shared final-pose application; callers supply admitted resource bytes and revisions. */
export function applyAnimationConstraintBinding(
  source: AnimationSource,
  sampled: ReadonlyMap<string, AnimationPose>,
  resource: {
    constraintPath: string;
    sourceHash: string;
    constraintHash: string;
    definition: AnimationConstraintSet;
  },
  value: unknown,
) {
  const binding = parseAnimationConstraintBinding(value);
  if (
    binding.constraintPath !== resource.constraintPath ||
    binding.sourceHash !== resource.sourceHash ||
    binding.constraintHash !== resource.constraintHash
  )
    throw Error('ANIMATION_CONSTRAINT_STALE: bound resource revision changed');
  return applyAnimationConstraints(
    source,
    sampled,
    resolveAnimationConstraintBinding(resource.definition, binding),
  );
}
