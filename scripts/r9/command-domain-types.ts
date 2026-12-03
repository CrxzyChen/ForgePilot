import type { CommandHandlers } from '../../studio/commands/registry.ts';
import type { AnimationCommandInputs } from '../../studio/contracts/commands/animation-inputs.generated.ts';

export const emptyDescribe: AnimationCommandInputs['animation.describe'] = {};
// @ts-expect-error Closed empty JSON schemas must reject scalar input.
export const scalarDescribe: AnimationCommandInputs['animation.describe'] =
  'invalid';
export const extraDescribe: AnimationCommandInputs['animation.describe'] = {
  // @ts-expect-error Closed empty JSON schemas must reject extra fields.
  path: 'injected',
};

export const validHistory: CommandHandlers<'history.undo', { undo(): void }> = {
  'history.undo': {
    parse: () => ({}),
    execute: (_input, context) => context.undo(),
  },
};

export const wrongResult: CommandHandlers<
  'model.build.result',
  Record<string, never>
> = {
  'model.build.result': {
    parse: () => ({ id: 'model-job:test' }),
    // @ts-expect-error A handler cannot return a result belonging to another command.
    execute: () => ({ jobs: [] }),
  },
};

export const wrongInput: CommandHandlers<
  'history.undo',
  Record<string, never>
> = {
  'history.undo': {
    // @ts-expect-error Parsed input must satisfy this command's contract.
    parse: () => ({ id: 'other' }),
    execute: () => undefined,
  },
};
