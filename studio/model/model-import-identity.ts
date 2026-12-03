import { createHash } from 'node:crypto';
import { ModelDocumentError } from '../contracts/model-error.ts';

export type ImportIdentityCandidate = {
  sourceKey: string;
  fingerprint: string;
  kind: 'part' | 'material';
  name: string;
};
export type ImportIdentityMapping = {
  schemaVersion: '1.0.0';
  importId: string;
  revisionHash: string;
  entries: (ImportIdentityCandidate & { id: string })[];
};
const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sha = /^[a-f0-9]{64}$/u;
const semantic = /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u;

/** Pure reconciliation; callers persist the mapping in the same transaction as source/overrides. */
export function reconcileImportIdentities(input: {
  importId: string;
  revisionHash: string;
  candidates: ImportIdentityCandidate[];
  previous?: ImportIdentityMapping;
  editedIds?: string[];
  resolutions?: { previousId: string; sourceKey: string }[];
}) {
  const fail = (message: string): never => {
    throw new ModelDocumentError(
      'MODEL_IMPORT_IDENTITY_INVALID',
      '/partMapping',
      message,
    );
  };
  const { importId, revisionHash, candidates, previous } = input;
  if (!semantic.test(importId) || !sha.test(revisionHash))
    fail('Invalid import identity or snapshot hash.');
  const validateCandidates = (items: ImportIdentityCandidate[]) => {
    if (!Array.isArray(items) || items.length > 266)
      fail('Identity table exceeds budget.');
    if (
      items.some(
        (item) =>
          !item ||
          !sha.test(item.sourceKey) ||
          !sha.test(item.fingerprint) ||
          !['part', 'material'].includes(item.kind) ||
          typeof item.name !== 'string' ||
          item.name.length > 4096,
      )
    )
      fail('Invalid candidate fingerprint, kind or name.');
    if (new Set(items.map((item) => item.sourceKey)).size !== items.length)
      fail('Duplicate source candidate.');
    if (
      items.filter((item) => item.kind === 'part').length > 250 ||
      items.filter((item) => item.kind === 'material').length > 16
    )
      fail('Part or material identity budget exceeded.');
  };
  validateCandidates(candidates);
  const old = previous?.entries ?? [];
  if (previous) {
    if (
      previous.schemaVersion !== '1.0.0' ||
      previous.importId !== importId ||
      !sha.test(previous.revisionHash)
    )
      fail('Mapping belongs to another import or version.');
    validateCandidates(old);
    if (
      old.some(
        (item) =>
          typeof item.id !== 'string' ||
          !semantic.test(item.id) ||
          !item.id.startsWith(`${item.kind}:`),
      ) ||
      new Set(old.map((item) => item.id)).size !== old.length
    )
      fail('Invalid or duplicate persisted semantic identities.');
  }
  const oldById = new Map(old.map((item) => [item.id, item]));
  const nextByKey = new Map(candidates.map((item) => [item.sourceKey, item]));
  const edited = new Set(input.editedIds ?? []);
  for (const id of edited)
    if (!oldById.has(id))
      fail('Edited identity is absent from previous mapping.');
  const assigned = new Map<string, string>();
  const consumed = new Set<string>();
  const bind = (
    candidate: ImportIdentityCandidate,
    prior: (typeof old)[number],
  ) => {
    if (
      candidate.kind !== prior.kind ||
      assigned.has(candidate.sourceKey) ||
      consumed.has(prior.id)
    )
      fail('Resolution is not a one-to-one, same-kind match.');
    assigned.set(candidate.sourceKey, prior.id);
    consumed.add(prior.id);
  };
  if ((input.resolutions?.length ?? 0) > 266)
    fail('Too many identity resolutions.');
  for (const resolution of input.resolutions ?? []) {
    const candidate = nextByKey.get(resolution.sourceKey),
      prior = oldById.get(resolution.previousId);
    if (!candidate || !prior)
      fail('Resolution references an unknown identity.');
    bind(candidate!, prior!);
  }
  if (previous?.revisionHash === revisionHash) {
    if (old.length !== candidates.length)
      fail('Unchanged snapshot produced different identities.');
    for (const candidate of candidates) {
      const prior = old.find((item) => item.sourceKey === candidate.sourceKey);
      if (
        !prior ||
        prior.fingerprint !== candidate.fingerprint ||
        prior.kind !== candidate.kind
      )
        fail('Unchanged snapshot produced different content fingerprints.');
      if (assigned.has(candidate.sourceKey)) {
        if (assigned.get(candidate.sourceKey) !== prior!.id)
          fail('Cannot retarget an unchanged snapshot.');
      } else bind(candidate, prior!);
    }
  }
  const conflicts: {
    code: 'AMBIGUOUS_IDENTITY' | 'EDITED_IDENTITY_REMOVED';
    previousIds: string[];
    candidateKeys: string[];
  }[] = [];
  const groups = new Set(
    candidates
      .filter((item) => !assigned.has(item.sourceKey))
      .map((item) => `${item.kind}:${item.fingerprint}`),
  );
  for (const group of groups) {
    const pending = candidates.filter(
      (item) =>
        !assigned.has(item.sourceKey) &&
        `${item.kind}:${item.fingerprint}` === group,
    );
    const prior = old.filter(
      (item) =>
        !consumed.has(item.id) && `${item.kind}:${item.fingerprint}` === group,
    );
    if (pending.length === 1 && prior.length === 1) bind(pending[0], prior[0]);
    else if (prior.length)
      conflicts.push({
        code: 'AMBIGUOUS_IDENTITY',
        previousIds: prior.map((item) => item.id),
        candidateKeys: pending.map((item) => item.sourceKey),
      });
  }
  for (const prior of old) {
    if (
      !consumed.has(prior.id) &&
      edited.has(prior.id) &&
      !conflicts.some((conflict) => conflict.previousIds.includes(prior.id))
    )
      conflicts.push({
        code: 'EDITED_IDENTITY_REMOVED',
        previousIds: [prior.id],
        candidateKeys: [],
      });
  }
  if (conflicts.length)
    return {
      status: 'conflict' as const,
      conflicts,
      mapping: null,
      added: [],
      removed: [],
    };
  const entries = candidates.map((candidate) => ({
    ...candidate,
    id:
      assigned.get(candidate.sourceKey) ??
      `${candidate.kind}:import-${digest([importId, revisionHash, candidate.sourceKey])}`,
  }));
  return {
    status: 'ready' as const,
    conflicts,
    mapping: {
      schemaVersion: '1.0.0' as const,
      importId,
      revisionHash,
      entries,
    },
    added: entries
      .filter((item) => !oldById.has(item.id))
      .map((item) => item.id),
    removed: old
      .filter((item) => !consumed.has(item.id))
      .map((item) => item.id),
  };
}

/** Source offsets are hashed private locators, not public array-index authoring handles. */
export function importIdentityCandidate(
  kind: 'part' | 'material',
  sourceLocator: unknown,
  content: unknown,
  name: string,
): ImportIdentityCandidate {
  return {
    kind,
    sourceKey: digest([kind, sourceLocator]),
    fingerprint: digest([kind, content]),
    name,
  };
}
