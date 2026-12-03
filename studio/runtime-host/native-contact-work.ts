import type { NativeContactWork } from '../contracts/session-data.ts';

export const contactWorkKeys = [
  'active_contact_scans',
  'contact_pair_candidates',
  'intersection_pair_candidates',
  'active_contacts_returned',
  'changed_events_returned',
  'changed_events_emitted',
  'continued_events_emitted',
] as const;

/** Exact source-selected, opt-in process-local work; never authoritative state. */
export function validNativeContactWork(
  value: unknown,
  observed: boolean,
  selected: boolean,
): value is NativeContactWork | undefined {
  if (!observed || !selected) return value === undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    row.version === 'native-contact-work/1' &&
    Object.keys(row).sort().join(',') ===
      ['version', ...contactWorkKeys].sort().join(',') &&
    contactWorkKeys.every(
      (key) =>
        typeof row[key] === 'number' &&
        Number.isSafeInteger(row[key]) &&
        (row[key] as number) >= 0,
    )
  );
}
