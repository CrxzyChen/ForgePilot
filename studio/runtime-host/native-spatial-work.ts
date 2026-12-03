import type { NativeSpatialWork } from '../contracts/session-data.ts';
export type NativeSpatialWorkSample = {
  session: string;
  revision: string;
  sequence: number;
  sampledTick: number;
  failedTick: boolean;
  counters: NativeSpatialWork;
};
export type NativeSpatialWorkDiagnostic = {
  version: 'native-spatial-work-diagnostics/1';
  qualification: 'NOT_EVALUATED';
} & (
  | { status: 'NO_SESSION' | 'NOT_SAMPLED' }
  | { status: 'OBSERVED'; sample: NativeSpatialWorkSample }
);
export function validNativeSpatialWorkDiagnostic(
  value: unknown,
): value is NativeSpatialWorkDiagnostic {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const diagnostic = value as Record<string, unknown>;
  if (
    diagnostic.version !== 'native-spatial-work-diagnostics/1' ||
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
    validNativeSpatialWork(sample.counters, true)
  );
}
const counters = [
  'query_calls',
  'query_visited_nodes',
  'query_tested_leaves',
  'max_query_visited_nodes',
  'max_query_tested_leaves',
  'index2d_updates',
  'index3d_updates',
  'index2d_refits',
  'index3d_refits',
  'index2d_rotations',
  'index3d_rotations',
] as const;
const keys = [...counters, 'version', 'overflowed'].sort().join(',');
export function validNativeSpatialWork(
  value: unknown,
  selected: boolean,
): value is NativeSpatialWork | undefined {
  if (!selected) return value === undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const work = value as Record<string, unknown>;
  return (
    Object.keys(work).sort().join(',') === keys &&
    work.version === 'native-spatial-work/1' &&
    typeof work.overflowed === 'boolean' &&
    counters.every(
      (key) =>
        typeof work[key] === 'number' &&
        Number.isSafeInteger(work[key]) &&
        work[key] >= 0,
    ) &&
    (!work.overflowed ||
      counters.some((key) => work[key] === Number.MAX_SAFE_INTEGER))
  );
}
