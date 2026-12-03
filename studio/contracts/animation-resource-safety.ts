/** Parser/allocation safety, not a project quality tier. Projects cannot override these. */
export const ANIMATION_RESOURCE_SAFETY = Object.freeze({
  version: 'animation-resource-safety/2' as const,
  sourceBytes: 64 * 1024 * 1024,
  identityBytes: 64 * 1024 * 1024,
  metadataBytes: 4 * 1024 * 1024,
  snapshotBytes: 272 * 1024 * 1024,
});

export type AnimationSnapshotVersion = '1.0.0' | '1.1.0' | '2.0.0';

export function validAnimationSnapshotVersion<T extends {
  schemaVersion?: unknown;
  materialMode?: unknown;
}>(value: T): value is T & { schemaVersion: AnimationSnapshotVersion; materialMode?: 'standard-pbr' } {
  return (
    (value.schemaVersion === '1.0.0' && value.materialMode === undefined) ||
    (value.schemaVersion === '1.1.0' && value.materialMode === 'standard-pbr') ||
    (value.schemaVersion === '2.0.0' &&
      (value.materialMode === undefined || value.materialMode === 'standard-pbr'))
  );
}

export function animationSnapshotDataLimit(
  version: AnimationSnapshotVersion,
  kind: 'source' | 'identity',
) {
  return version === '2.0.0'
    ? kind === 'source'
      ? ANIMATION_RESOURCE_SAFETY.sourceBytes
      : ANIMATION_RESOURCE_SAFETY.identityBytes
    : ANIMATION_RESOURCE_SAFETY.metadataBytes;
}
