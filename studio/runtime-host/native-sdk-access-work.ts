import type { NativeSdkAccessWork } from '../contracts/session-data.ts';

export type NativeSdkAccessSample = {
  session: string;
  revision: string;
  sequence: number;
  sampledTick: number;
  failedTick: boolean;
  counters: NativeSdkAccessWork;
};

export type NativeSdkAccessDiagnostic = {
  version: 'native-sdk-access-diagnostics/1';
  qualification: 'NOT_EVALUATED';
} & (
  | { status: 'NO_SESSION' | 'NOT_SAMPLED' }
  | { status: 'OBSERVED'; sample: NativeSdkAccessSample }
);

const counters = [
  'read_field',
  'write_field',
  'read_batch',
  'write_batch',
  'read_view',
  'view_read',
] as const;
const keys = [...counters, 'version', 'overflowed'].sort().join(',');

export function validNativeSdkAccessDiagnostic(
  value: unknown,
): value is NativeSdkAccessDiagnostic {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const diagnostic = value as Record<string, unknown>;
  if (
    diagnostic.version !== 'native-sdk-access-diagnostics/1' ||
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
    validNativeSdkAccessWork(sample.counters, true)
  );
}

/** Exact versioned DTO; absence is permitted only when observation is disabled. */
export function validNativeSdkAccessWork(
  value: unknown,
  selected: boolean,
): boolean {
  if (!selected) return value === undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const work = value as Record<string, unknown>;
  return (
    Object.keys(work).sort().join(',') === keys &&
    work.version === 'native-sdk-access-counters/1' &&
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
