import type { NativeWorldWork } from '../contracts/session-data.ts';
export type NativeWorldWorkSample = {
  session: string;
  revision: string;
  sequence: number;
  sampledTick: number;
  failedTick: boolean;
  counters: NativeWorldWork;
};
export type NativeWorldWorkDiagnostic = {
  version: 'native-world-work-diagnostics/1';
  qualification: 'NOT_EVALUATED';
} & (
  | { status: 'NO_SESSION' | 'NOT_SAMPLED' }
  | { status: 'OBSERVED'; sample: NativeWorldWorkSample }
);
export function validNativeWorldWorkDiagnostic(
  value: unknown,
): value is NativeWorldWorkDiagnostic {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const diagnostic = value as Record<string, unknown>;
  if (
    diagnostic.version !== 'native-world-work-diagnostics/1' ||
    diagnostic.qualification !== 'NOT_EVALUATED'
  )
    return false;
  if (diagnostic.status === 'NO_SESSION' || diagnostic.status === 'NOT_SAMPLED')
    return (
      Object.keys(diagnostic).sort().join(',') ===
      'qualification,status,version'
    );
  if (
    diagnostic.status !== 'OBSERVED' ||
    Object.keys(diagnostic).sort().join(',') !==
      'qualification,sample,status,version'
  )
    return false;
  const sample = diagnostic.sample as Record<string, unknown> | undefined;
  return (
    !!sample &&
    typeof sample === 'object' &&
    !Array.isArray(sample) &&
    Object.keys(sample).sort().join(',') ===
      'counters,failedTick,revision,sampledTick,sequence,session' &&
    typeof sample.session === 'string' &&
    sample.session.startsWith('session:') &&
    sample.session.length <= 256 &&
    typeof sample.revision === 'string' &&
    sample.revision.length > 0 &&
    sample.revision.length <= 256 &&
    [sample.sequence, sample.sampledTick].every(
      (n) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0,
    ) &&
    typeof sample.failedTick === 'boolean' &&
    validNativeWorldWork(sample.counters, true)
  );
}
export const worldWorkCounters = [
  'converted_value_nodes',
  'converted_value_charge_bytes',
  'staged_component_clones',
  'staged_component_charge_bytes',
  'candidate_validations',
  'candidate_charge_bytes',
  'full_world_snapshots',
  'full_world_snapshot_charge_bytes',
  'projected_component_charge_bytes',
  'query_candidates_visited',
  'type_index_updates',
] as const;
const keys = [...worldWorkCounters, 'version', 'overflowed'].sort().join(',');
export function validNativeWorldWork(
  value: unknown,
  selected: boolean,
): value is NativeWorldWork | undefined {
  if (!selected) return value === undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const work = value as Record<string, unknown>;
  return (
    Object.keys(work).sort().join(',') === keys &&
    work.version === 'native-world-work/1' &&
    typeof work.overflowed === 'boolean' &&
    worldWorkCounters.every(
      (key) =>
        typeof work[key] === 'number' &&
        Number.isSafeInteger(work[key]) &&
        work[key] >= 0,
    ) &&
    (!work.overflowed ||
      worldWorkCounters.some((key) => work[key] === Number.MAX_SAFE_INTEGER))
  );
}
