import type { HistoryCommand } from '../../contracts/commands/history.ts';
import { CommandRegistry } from '../registry.ts';
import { ProjectError } from '../../contracts/project.ts';

export type HistoryContext = {
  undo(): void;
  redo(): void;
};

function parseHistoryInput(input: unknown): Record<string, never> {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).length
  )
    throw new ProjectError(
      'WORKSPACE_HISTORY_ARGUMENT',
      'History commands accept an empty object.',
    );
  return {};
}

export const historyCommands = new CommandRegistry<
  HistoryCommand,
  HistoryContext
>({
  'history.undo': {
    parse: parseHistoryInput,
    execute: (_input, history) => history.undo(),
  },
  'history.redo': {
    parse: parseHistoryInput,
    execute: (_input, history) => history.redo(),
  },
});
