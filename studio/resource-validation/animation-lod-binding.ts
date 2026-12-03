import type { AnimationLodBinding } from '../contracts/animation-bindings.ts';

const hash = { type: 'string', pattern: '^[a-f0-9]{64}$' };
export const ANIMATION_LOD_BINDING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['schemaVersion', 'lodPath', 'lodHash', 'sourceHash'],
  properties: {
    schemaVersion: { const: '1.0.0' },
    lodPath: {
      type: 'string',
      pattern: '^animations/lod/[a-z0-9][a-z0-9_-]*\\.lod\\.json$',
      maxLength: 240,
    },
    lodHash: hash,
    sourceHash: hash,
  },
};
/** Browser-safe parser. Binding is presentation metadata, never a playback clock. */
export function parseAnimationLodBinding(value: unknown): AnimationLodBinding {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('ANIMATION_LOD_BINDING: invalid binding');
  const v = value as AnimationLodBinding;
  if (
    Object.keys(v).length !== 4 ||
    Object.keys(v).some(
      (k) => !Object.hasOwn(ANIMATION_LOD_BINDING_SCHEMA.properties, k),
    ) ||
    v.schemaVersion !== '1.0.0' ||
    typeof v.lodPath !== 'string' ||
    v.lodPath.length > 240 ||
    !/^animations\/lod\/[a-z0-9][a-z0-9_-]*\.lod\.json$/.test(v.lodPath) ||
    [v.lodHash, v.sourceHash].some(
      (h) => typeof h !== 'string' || !/^[a-f0-9]{64}$/.test(h),
    )
  )
    throw new Error('ANIMATION_LOD_BINDING: invalid binding');
  return { ...v };
}
