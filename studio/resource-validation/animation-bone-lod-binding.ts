import type { AnimationBoneLodBinding } from '../contracts/animation-bindings.ts';

export const ANIMATION_BONE_LOD_BINDING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'schemaVersion',
    'resourcePath',
    'resourceHash',
    'minimumDistance',
  ],
  properties: {
    schemaVersion: { const: '1.0.0' },
    resourcePath: {
      type: 'string',
      pattern: '^animations/lod/[a-z0-9][a-z0-9_-]*\\.bone-lod\\.json$',
      maxLength: 240,
    },
    resourceHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    minimumDistance: { type: 'number', exclusiveMinimum: 0, maximum: 1e9 },
  },
};
/** Serializable presentation selection; never contains playback state or renderer slots. */
export function parseAnimationBoneLodBinding(
  value: unknown,
): AnimationBoneLodBinding {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('ANIMATION_BONE_LOD_BINDING: invalid object');
  const v = value as AnimationBoneLodBinding;
  if (
    Object.keys(v).length !== 4 ||
    !['schemaVersion', 'resourcePath', 'resourceHash', 'minimumDistance'].every(
      (k) => Object.hasOwn(v, k),
    ) ||
    v.schemaVersion !== '1.0.0' ||
    typeof v.resourcePath !== 'string' ||
    v.resourcePath.length > 240 ||
    !/^animations\/lod\/[a-z0-9][a-z0-9_-]*\.bone-lod\.json$/.test(
      v.resourcePath,
    ) ||
    typeof v.resourceHash !== 'string' ||
    !/^[a-f0-9]{64}$/.test(v.resourceHash) ||
    !Number.isFinite(v.minimumDistance) ||
    v.minimumDistance <= 0 ||
    v.minimumDistance > 1e9
  )
    throw Error('ANIMATION_BONE_LOD_BINDING: invalid fields');
  return { ...v };
}
export function selectAnimationBoneLod(
  binding: AnimationBoneLodBinding,
  distance: number,
) {
  const valid = parseAnimationBoneLodBinding(binding);
  if (!Number.isFinite(distance) || distance < 0 || distance > 1e9)
    throw Error('ANIMATION_BONE_LOD_DISTANCE: out of range');
  return distance >= valid.minimumDistance
    ? ('reduced' as const)
    : ('full' as const);
}
