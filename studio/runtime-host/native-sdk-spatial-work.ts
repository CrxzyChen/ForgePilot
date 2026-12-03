import type { NativeSdkSpatialWork } from '../contracts/session-data.ts';

export type NativeSdkSpatialSample = {
  session: string;
  revision: string;
  sequence: number;
  sampledTick: number;
  failedTick: boolean;
  counters: NativeSdkSpatialWork;
};

export type NativeSdkSpatialDiagnostic = {
  version: 'native-sdk-spatial-diagnostics/1';
  qualification: 'NOT_EVALUATED';
} & (
  | { status: 'NO_SESSION' | 'NOT_SAMPLED' }
  | { status: 'OBSERVED'; sample: NativeSdkSpatialSample }
);

export function validNativeSdkSpatialDiagnostic(
  value: unknown,
): value is NativeSdkSpatialDiagnostic {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const diagnostic = value as Record<string, unknown>;
  if (
    diagnostic.version !== 'native-sdk-spatial-diagnostics/1' ||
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
    validNativeSdkSpatialWork(sample.counters, true)
  );
}

/** Exact optional diagnostic DTO; selected observers require a valid receipt. */
export function validNativeSdkSpatialWork(
  value: unknown,
  selected: boolean,
): boolean {
  if (!selected) return value === undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const work = value as Record<string, unknown>;
  return (
    Object.keys(work).sort().join(',') ===
      'overflowed,query_spatial_snapshot,version' &&
    work.version === 'native-sdk-spatial-counters/1' &&
    typeof work.query_spatial_snapshot === 'number' &&
    Number.isSafeInteger(work.query_spatial_snapshot) &&
    work.query_spatial_snapshot >= 0 &&
    typeof work.overflowed === 'boolean' &&
    (!work.overflowed ||
      work.query_spatial_snapshot === Number.MAX_SAFE_INTEGER)
  );
}
