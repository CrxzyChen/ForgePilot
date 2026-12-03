import type { AnimationMorphBinding } from '../contracts/animation-bindings.ts';

const hash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
export const ANIMATION_MORPH_BINDING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'schemaVersion',
    'morphPath',
    'morphHash',
    'sourceHash',
    'modelHash',
    'weights',
  ],
  properties: {
    schemaVersion: { const: '1.0.0' },
    morphPath: {
      type: 'string',
      pattern: '^animations/morphs/[a-z0-9][a-z0-9_-]*\\.morph\\.json$',
      maxLength: 240,
    },
    morphHash: hash,
    sourceHash: hash,
    modelHash: hash,
    weights: {
      type: 'object',
      maxProperties: 64,
      propertyNames: {
        pattern: '^morph-target:[A-Za-z0-9_.:/-]+$',
        maxLength: 160,
      },
      additionalProperties: { type: 'number', minimum: -1e6, maximum: 1e6 },
    },
  },
};
/** Browser-safe validation; overrides use semantic target IDs. */
export function parseAnimationMorphBinding(
  value: unknown,
): AnimationMorphBinding {
  const fail = (): never => {
    throw Error('ANIMATION_MORPH_BINDING: invalid morph binding');
  };
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return fail();
  const v = value as AnimationMorphBinding,
    keys = Object.keys(ANIMATION_MORPH_BINDING_SCHEMA.properties);
  if (
    Object.keys(v).length !== keys.length ||
    Object.keys(v).some((k) => !keys.includes(k)) ||
    v.schemaVersion !== '1.0.0' ||
    typeof v.morphPath !== 'string' ||
    v.morphPath.length > 240 ||
    !/^animations\/morphs\/[a-z0-9][a-z0-9_-]*\.morph\.json$/u.test(
      v.morphPath,
    ) ||
    [v.morphHash, v.sourceHash, v.modelHash].some(
      (h) => typeof h !== 'string' || !/^[a-f0-9]{64}$/u.test(h),
    ) ||
    !v.weights ||
    typeof v.weights !== 'object' ||
    Array.isArray(v.weights) ||
    Object.keys(v.weights).length > 64
  )
    return fail();
  for (const [id, weight] of Object.entries(v.weights))
    if (
      id.length > 160 ||
      !/^morph-target:[A-Za-z0-9_.:/-]+$/u.test(id) ||
      typeof weight !== 'number' ||
      !Number.isFinite(weight) ||
      Math.abs(weight) > 1e6
    )
      return fail();
  return v;
}
