/** Pure parser shared by editor projection and resource admission. */
export function parseRootMotionBinding(value) {
  const record = (v, keys) =>
    v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).length === keys.length &&
    keys.every((k) => Object.hasOwn(v, k));
  if (
    !record(value, ['schemaVersion', 'sourceHash', 'target']) ||
    value.schemaVersion !== '1.0.0' ||
    typeof value.sourceHash !== 'string' ||
    !/^[a-f0-9]{64}$/.test(value.sourceHash) ||
    !record(value.target, ['kind', 'id']) ||
    !['bone', 'node'].includes(value.target.kind) ||
    typeof value.target.id !== 'string' ||
    value.target.id.length < 1 ||
    value.target.id.length > 160
  )
    throw new RangeError('ANIMATION_ROOT_MOTION_BINDING_INVALID');
  return {
    schemaVersion: '1.0.0',
    sourceHash: value.sourceHash,
    target: { kind: value.target.kind, id: value.target.id },
  };
}
