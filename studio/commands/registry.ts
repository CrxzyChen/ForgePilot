import type { StudioCommand, StudioCommandInputs, StudioCommandResults } from '../contracts/commands/studio-commands.ts';

type ExecutionMode = 'sync' | 'async';
type CommandReturn<
  C extends StudioCommand,
  M extends ExecutionMode,
> = M extends 'async'
  ? Promise<StudioCommandResults[C]>
  : StudioCommandResults[C];

export type CommandHandlers<
  C extends StudioCommand,
  Context,
  M extends ExecutionMode = 'sync',
> = {
  [K in C]: {
    parse(input: unknown): StudioCommandInputs[K];
    execute(
      input: StudioCommandInputs[K],
      context: Context,
    ): CommandReturn<K, M>;
  };
};

/** Domain dispatch only. Authorization, transaction ownership and task state live in ports. */
export class CommandRegistry<
  C extends StudioCommand,
  Context,
  M extends ExecutionMode = 'sync',
> {
  readonly commands: readonly C[];
  readonly #handlers: CommandHandlers<C, Context, M>;

  constructor(handlers: CommandHandlers<C, Context, M>) {
    this.#handlers = handlers;
    this.commands = Object.freeze(Object.keys(handlers) as C[]);
  }

  has(command: string): command is C {
    return Object.hasOwn(this.#handlers, command);
  }

  validateInput<K extends C>(command: K, input: unknown): void {
    if (!this.has(command)) throw Error('STUDIO_COMMAND_UNKNOWN: ' + command);
    this.#handlers[command].parse(input);
  }

  execute<K extends C>(
    command: K,
    input: unknown,
    context: Context,
  ): CommandReturn<K, M> {
    if (!this.has(command)) throw Error('STUDIO_COMMAND_UNKNOWN: ' + command);
    const handler = this.#handlers[command];
    return handler.execute(handler.parse(input), context);
  }
}
