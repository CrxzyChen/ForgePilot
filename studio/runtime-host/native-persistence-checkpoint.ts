import { ProjectError } from '../contracts/project.ts';
import type { NativePersistenceDelivery, NativePersistenceOutcome } from '../contracts/session-data.ts';

/** Cold, owned checkpoint paths only. Full schema validation remains in Rust restore. */
function mailbox(checkpoint: unknown) {
  const value = checkpoint as {
    state?: {
      persistence?: {
        version?: string;
        requests?: Array<{
          id: string;
          outcome: NativePersistenceOutcome | null;
        }>;
      };
    };
  } | null;
  const p = value?.state?.persistence;
  if (
    !p ||
    !['native-persistence-mailbox/1', 'native-persistence-mailbox/2'].includes(
      p.version ?? '',
    ) ||
    !Array.isArray(p.requests) ||
    p.requests.length > 16 ||
    p.requests.some(
      (r) =>
        !r ||
        typeof r !== 'object' ||
        typeof r.id !== 'string' ||
        r.outcome === undefined,
    )
  )
    throw new ProjectError(
      'NATIVE_SAVE_DATA_INVALID',
      'Expected a bounded persistence checkpoint.',
    );
  return p.requests;
}
export function projectPersistenceOutcomes(
  checkpoint: unknown,
  inputs: NativePersistenceDelivery['inputs'],
) {
  const records = mailbox(checkpoint);
  for (const input of inputs) {
    const record = records.find((r) => r.id === input.id);
    if (!record || record.outcome !== null)
      throw new ProjectError(
        'NATIVE_SAVE_DATA_INVALID',
        'Outcome does not match a pending checkpoint request.',
      );
    record.outcome = structuredClone(input.outcome);
  }
}
export function cancelRestoredPersistence(checkpoint: unknown) {
  for (const record of mailbox(checkpoint))
    if (record.outcome === null)
      record.outcome = {
        status: 'failed',
        code: 'NATIVE_SAVE_RESTORE_CANCELLED',
      };
}
