import type { NativeBackendWork } from '../contracts/session-data.ts';

export const physicsWorkKeys = [
  'steps',
  'insertions',
  'configured_insertions',
  'removals',
  'pose_reads',
  'transform_writes',
  'cold_checkpoint_captures',
  'dynamics_updates',
  'collider_updates',
  'mass_recomputations',
  'query_requests',
  'query_returned_hits',
  'query_insertion_leaf_updates',
  'query_pose_leaf_updates',
  'commands_queued',
  'commands_applied',
  'commands_discarded',
] as const;
export const navigationWorkKeys = [
  'cooks',
  'source_rasterizations',
  'obstacle_updates',
  'query_starts',
  'iterations',
  'scheduling_units',
  'completed',
] as const;
function counters(value: unknown, keys: readonly string[], selected: boolean) {
  if (!selected) return value === null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    Object.keys(row).sort().join(',') === [...keys].sort().join(',') &&
    keys.every(
      (k) =>
        typeof row[k] === 'number' &&
        Number.isSafeInteger(row[k]) &&
        (row[k] as number) >= 0,
    )
  );
}
/** Reject malformed, unsupported and unexpectedly active backend counters. */
export function validNativeBackendWork(
  value: unknown,
  observed: boolean,
  physics: boolean,
  navigation: boolean,
): value is NativeBackendWork | undefined {
  if (!observed) return value === undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    Object.keys(row).sort().join(',') === 'navigation,physics,version' &&
    row.version === 'native-backend-work/1' &&
    counters(row.physics, physicsWorkKeys, physics) &&
    counters(row.navigation, navigationWorkKeys, navigation)
  );
}
