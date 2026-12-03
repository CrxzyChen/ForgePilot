import type { ChangeSetFileReviewInput } from '../../contracts/commands/changesets.ts';
import { ProjectError } from '../../contracts/project.ts';

export function parseChangeSetFileReviewInput(
  value: unknown,
): ChangeSetFileReviewInput {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new ProjectError(
      'CHANGESET_ARGUMENT_INVALID',
      'Invalid file review identity.',
    );
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).some(
      (key) => !['id', 'proposalHash', 'path'].includes(key),
    ) ||
    typeof input.id !== 'string' ||
    !input.id.length ||
    input.id.length > 256 ||
    typeof input.proposalHash !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(input.proposalHash) ||
    typeof input.path !== 'string' ||
    !input.path.length ||
    input.path.length > 4096
  )
    throw new ProjectError(
      'CHANGESET_ARGUMENT_INVALID',
      'Invalid file review identity.',
    );
  return { id: input.id, proposalHash: input.proposalHash, path: input.path };
}
