import { createHash } from 'node:crypto';
import { ModelDocumentError } from '../contracts/model-error.ts';

type Kind =
  | 'node'
  | 'skeleton'
  | 'clip'
  | 'skin'
  | 'mesh-binding'
  | 'vertex'
  | 'part'
  | 'material'
  | 'morph-target';
export type AnimationIdentityCandidate = {
  kind: Kind;
  sourceKey: string;
  fingerprint: string;
};
export type AnimationIdentityMapping = {
  schemaVersion: '1.0.0';
  importId: string;
  sourceHash: string;
  entries: (AnimationIdentityCandidate & { id: string })[];
};
const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Source locations/fingerprints are private provenance, never authoring handles. */
export function animationIdentityCandidate(
  kind: Kind,
  location: unknown,
  content: unknown,
): AnimationIdentityCandidate {
  return {
    kind,
    sourceKey: digest([kind, location]),
    fingerprint: digest([kind, content]),
  };
}

/** No IO. Persist mapping and retained source bytes in the same import transaction. */
export function reconcileAnimationIdentities(input: {
  importId: string;
  sourceHash: string;
  candidates: AnimationIdentityCandidate[];
  previous?: AnimationIdentityMapping;
  resolutions?: { previousId: string; sourceKey: string }[];
}) {
  const fail = (message: string): never => {
    throw new ModelDocumentError(
      'ANIMATION_IMPORT_IDENTITY_INVALID',
      '/identityMapping',
      message,
    );
  };
  const semantic = /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u;
  const sha = /^[a-f0-9]{64}$/u;
  if (
    !semantic.test(input.importId) ||
    input.importId.length > 160 ||
    !sha.test(input.sourceHash)
  )
    fail('Invalid import ID or source hash.');
  function validate(entries: AnimationIdentityCandidate[]) {
    if (!Array.isArray(entries) || entries.length > 1050000)
      fail('Identity mapping exceeds budget.');
    const keys = new Set<string>();
    for (const entry of entries) {
      if (
        !entry ||
        ![
          'node',
          'skeleton',
          'clip',
          'skin',
          'mesh-binding',
          'vertex',
          'part',
          'material',
          'morph-target',
        ].includes(entry.kind) ||
        !sha.test(entry.sourceKey) ||
        !sha.test(entry.fingerprint) ||
        keys.has(entry.sourceKey)
      )
        fail('Invalid or duplicate identity candidate.');
      keys.add(entry.sourceKey);
    }
  }
  validate(input.candidates);
  const old = input.previous?.entries ?? [];
  if (input.previous) {
    if (
      input.previous.schemaVersion !== '1.0.0' ||
      input.previous.importId !== input.importId ||
      !sha.test(input.previous.sourceHash)
    )
      fail('Invalid prior mapping version or owner.');
    validate(old);
    const ids = new Set<string>();
    for (const entry of old) {
      if (
        typeof entry.id !== 'string' ||
        entry.id.length > 160 ||
        !semantic.test(entry.id) ||
        !entry.id.startsWith(`${entry.kind}:`) ||
        ids.has(entry.id)
      )
        fail('Invalid or duplicate prior semantic ID.');
      ids.add(entry.id);
    }
  }
  const byId = new Map(old.map((entry) => [entry.id, entry]));
  const byKey = new Map(old.map((entry) => [entry.sourceKey, entry]));
  const next = new Map(
    input.candidates.map((entry) => [entry.sourceKey, entry]),
  );
  const assigned = new Map<string, string>(),
    used = new Set<string>();
  const assign = (
    candidate: AnimationIdentityCandidate,
    prior: (typeof old)[number],
  ) => {
    if (
      candidate.kind !== prior.kind ||
      assigned.has(candidate.sourceKey) ||
      used.has(prior.id)
    )
      fail('Resolution must be one-to-one and preserve kind.');
    assigned.set(candidate.sourceKey, prior.id);
    used.add(prior.id);
  };
  if ((input.resolutions?.length ?? 0) > input.candidates.length)
    fail('Too many resolutions.');
  for (const resolution of input.resolutions ?? []) {
    const candidate = next.get(resolution.sourceKey),
      prior = byId.get(resolution.previousId);
    if (!candidate || !prior)
      return fail('Resolution references an unknown identity.');
    assign(candidate, prior);
  }
  for (const candidate of input.candidates) {
    if (assigned.has(candidate.sourceKey)) continue;
    const prior = byKey.get(candidate.sourceKey);
    if (
      prior &&
      !used.has(prior.id) &&
      prior.kind === candidate.kind &&
      prior.fingerprint === candidate.fingerprint
    )
      assign(candidate, prior);
  }
  const oldGroups = new Map<string, typeof old>();
  const newGroups = new Map<string, AnimationIdentityCandidate[]>();
  for (const entry of old)
    if (!used.has(entry.id)) {
      const key = `${entry.kind}/${entry.fingerprint}`;
      const group = oldGroups.get(key) ?? [];
      group.push(entry);
      oldGroups.set(key, group);
    }
  for (const entry of input.candidates)
    if (!assigned.has(entry.sourceKey)) {
      const key = `${entry.kind}/${entry.fingerprint}`;
      const group = newGroups.get(key) ?? [];
      group.push(entry);
      newGroups.set(key, group);
    }
  for (const [key, candidates] of newGroups) {
    const prior = oldGroups.get(key) ?? [];
    if (prior.length === 1 && candidates.length === 1)
      assign(candidates[0], prior[0]);
  }
  const conflicts: {
    sourceKey: string;
    reason: string;
    previousIds: string[];
  }[] = [];
  for (const candidate of input.candidates) {
    if (assigned.has(candidate.sourceKey)) continue;
    const sameContent = (
      oldGroups.get(`${candidate.kind}/${candidate.fingerprint}`) ?? []
    ).filter((entry) => !used.has(entry.id));
    const sameLocation = byKey.get(candidate.sourceKey);
    const possible = new Set(sameContent.map((entry) => entry.id));
    if (sameLocation && !used.has(sameLocation.id))
      possible.add(sameLocation.id);
    if (possible.size) {
      conflicts.push({
        sourceKey: candidate.sourceKey,
        reason:
          'Changed or ambiguous source identity requires explicit resolution.',
        previousIds: [...possible],
      });
    } else {
      assigned.set(
        candidate.sourceKey,
        `${candidate.kind}:${digest([input.importId, input.sourceHash, candidate.sourceKey])}`,
      );
    }
  }
  const removedIds = old
    .filter((entry) => !used.has(entry.id))
    .map((entry) => entry.id);
  const mapping: AnimationIdentityMapping | null = conflicts.length
    ? null
    : {
        schemaVersion: '1.0.0',
        importId: input.importId,
        sourceHash: input.sourceHash,
        entries: input.candidates.map((candidate) => ({
          ...candidate,
          id: assigned.get(candidate.sourceKey)!,
        })),
      };
  return { mapping, conflicts, removedIds };
}
