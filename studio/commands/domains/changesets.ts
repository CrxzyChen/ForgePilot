import type { ChangeFileReadInput, ChangeFilePage, ChangeCommand, ChangeSetProposalInput, ChangeSetRollbackProposalInput, StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { ProjectError } from '../../contracts/project.ts';
import { CommandRegistry } from '../registry.ts';

export type ChangeSetContext = {
  changes: {
    list(): StudioChangeSet[];
    read(id: string): StudioChangeSet;
    readFile(input: ChangeFileReadInput): ChangeFilePage;
    propose(
      input: ChangeSetProposalInput,
    ): StudioChangeSet | Promise<StudioChangeSet>;
    proposeRollback(
      input: ChangeSetRollbackProposalInput,
    ): StudioChangeSet | Promise<StudioChangeSet>;
  };
  /** Supplied only by an authorized tool host, never by command arguments. */
  applyAuthorizedTool?: (
    id: string,
    proposalHash: string,
  ) => StudioChangeSet | Promise<StudioChangeSet>;
};

function fields(
  input: unknown,
  allowed: readonly string[],
): Record<string, unknown> {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !allowed.includes(key))
  )
    throw new ProjectError(
      'CHANGESET_ARGUMENT_INVALID',
      'Invalid ChangeSet command arguments.',
    );
  return input as Record<string, unknown>;
}

function text(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim())
    throw new ProjectError(
      'CHANGESET_ARGUMENT_INVALID',
      `${name} must be a non-empty string.`,
    );
  return value;
}

export const changeCommands = new CommandRegistry<
  ChangeCommand,
  ChangeSetContext,
  'async'
>({
  'change.list': {
    parse(input) {
      fields(input, []);
      return {};
    },
    async execute(_input, context) {
      return { changes: context.changes.list() };
    },
  },
  'change.read': {
    parse(input) {
      const args = fields(input, ['id']);
      return { id: text(args.id, 'id') };
    },
    async execute(input, context) {
      return context.changes.read(input.id);
    },
  },
  'change.read_file': {
    parse(input) {
      const args = fields(input, [
        'id',
        'proposalHash',
        'path',
        'side',
        'offset',
        'limit',
      ]);
      if (args.side !== 'before' && args.side !== 'after')
        throw new ProjectError(
          'CHANGESET_ARGUMENT_INVALID',
          'side must be before or after.',
        );
      for (const key of ['offset', 'limit'] as const)
        if (
          args[key] !== undefined &&
          (!Number.isSafeInteger(args[key]) ||
            Number(args[key]) < (key === 'offset' ? 0 : 1) ||
            (key === 'limit' && Number(args[key]) > 32768))
        )
          throw new ProjectError(
            'CHANGESET_ARGUMENT_INVALID',
            'Invalid review pagination.',
          );
      return {
        id: text(args.id, 'id'),
        proposalHash: text(args.proposalHash, 'proposalHash'),
        path: text(args.path, 'path'),
        side: args.side,
        offset: args.offset as number | undefined,
        limit: args.limit as number | undefined,
      };
    },
    async execute(input, context) {
      return context.changes.readFile(input);
    },
  },
  'change.propose': {
    parse(input) {
      const args = fields(input, ['summary', 'operations']);
      const summary = text(args.summary, 'summary');
      if (!Array.isArray(args.operations) || !args.operations.length)
        throw new ProjectError(
          'CHANGESET_ARGUMENT_INVALID',
          'A proposal requires semantic operations.',
        );
      const operations = args.operations.map((value) => {
        const operation = fields(value, ['command', 'input', 'description']);
        const command = text(operation.command, 'command');
        const payload = operation.input;
        if (
          payload !== undefined &&
          (!payload || typeof payload !== 'object' || Array.isArray(payload))
        )
          throw new ProjectError(
            'CHANGESET_ARGUMENT_INVALID',
            'Operation input must be an object.',
          );
        if (
          operation.description !== undefined &&
          typeof operation.description !== 'string'
        )
          throw new ProjectError(
            'CHANGESET_ARGUMENT_INVALID',
            'Operation description must be a string.',
          );
        return {
          command,
          ...(payload === undefined
            ? {}
            : { input: payload as Record<string, unknown> }),
          ...(operation.description === undefined
            ? {}
            : { description: operation.description }),
        };
      });
      return { summary, operations };
    },
    async execute(input, context) {
      return context.changes.propose(input);
    },
  },
  'change.propose_rollback': {
    parse(input) {
      const args = fields(input, ['id', 'expectedProposalHash', 'summary']);
      return {
        id: text(args.id, 'id'),
        expectedProposalHash: text(
          args.expectedProposalHash,
          'expectedProposalHash',
        ),
        summary: text(args.summary, 'summary'),
      };
    },
    async execute(input, context) {
      return context.changes.proposeRollback(input);
    },
  },
  'change.apply': {
    parse(input) {
      const args = fields(input, ['id', 'proposalHash']);
      return {
        id: text(args.id, 'id'),
        proposalHash: text(args.proposalHash, 'proposalHash'),
      };
    },
    async execute(input, context) {
      if (!context.applyAuthorizedTool)
        throw new ProjectError(
          'CHANGESET_TOOL_AUTHORITY_REQUIRED',
          'Applying a proposal requires an authorized tool host.',
        );
      return context.applyAuthorizedTool(input.id, input.proposalHash);
    },
  },
});
