/** Validate derived presentation metadata against immutable capture.
 * @param {any} animation @param {unknown} mesh @param {any} value
 * @param {any} captured
 */
export function validateCapturedLod(animation, mesh, value, captured) {
  const fail = () => {
    throw Error('ANIMATION_LOD_STALE: captured resource mismatch');
  };
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== 4 ||
    Object.keys(value).some(
      (k) => !['schemaVersion', 'lodPath', 'lodHash', 'sourceHash'].includes(k),
    ) ||
    value.schemaVersion !== '1.0.0' ||
    typeof value.lodPath !== 'string' ||
    value.lodPath.length > 240 ||
    !/^animations\/lod\/[a-z0-9][a-z0-9_-]*\.lod\.json$/.test(value.lodPath) ||
    [value.sourceHash, value.lodHash].some(
      (h) => typeof h !== 'string' || !/^[a-f0-9]{64}$/.test(h),
    ) ||
    !animation ||
    typeof animation.sourcePath !== 'string' ||
    typeof mesh !== 'string'
  )
    return fail();
  const key = JSON.stringify([
    animation.sourcePath,
    animation.meshBindingId ?? animation.skinId,
    mesh,
    value.lodPath,
  ]);
  if (
    captured?.hosts?.[key] !== true ||
    captured.revisions?.[animation.sourcePath] !== value.sourceHash ||
    captured.revisions?.[value.lodPath] !== value.lodHash ||
    captured.policies?.[value.lodPath]?.hash !== value.lodHash
  )
    return fail();
  return { ...value };
}
