/** Shared verbatim with QuickJS. @param {any} animation @param {unknown} mesh @param {any} value @param {any} captured */
export function validateCapturedBoneLod(animation, mesh, value, captured) {
  const fail = () => {
    throw Error('ANIMATION_BONE_LOD_STALE: captured resource mismatch');
  };
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== 4 ||
    !['schemaVersion', 'resourcePath', 'resourceHash', 'minimumDistance'].every(
      (k) => Object.hasOwn(value, k),
    ) ||
    value.schemaVersion !== '1.0.0' ||
    typeof value.resourcePath !== 'string' ||
    value.resourcePath.length > 240 ||
    !/^animations\/lod\/[a-z0-9][a-z0-9_-]*\.bone-lod\.json$/.test(
      value.resourcePath,
    ) ||
    typeof value.resourceHash !== 'string' ||
    !/^[a-f0-9]{64}$/.test(value.resourceHash) ||
    !Number.isFinite(value.minimumDistance) ||
    value.minimumDistance <= 0 ||
    value.minimumDistance > 1e9 ||
    !animation ||
    !['1.0.0', '1.3.0'].includes(animation.schemaVersion) ||
    typeof animation.sourcePath !== 'string' ||
    typeof mesh !== 'string'
  )
    return fail();
  const key = JSON.stringify([
    animation.sourcePath,
    animation.skinId,
    mesh,
    value.resourcePath,
  ]);
  if (
    captured?.hosts?.[key] !== true ||
    captured.revisions?.[value.resourcePath] !== value.resourceHash ||
    typeof captured.revisions?.[animation.sourcePath] !== 'string'
  )
    return fail();
  return { ...value };
}
