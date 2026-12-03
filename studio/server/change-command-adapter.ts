import type { ChangeCommand, StudioChangeSet } from '../contracts/commands/changesets.ts';
import { changeCommands, type ChangeSetContext } from '../commands/domains/changesets.ts';
import { summarizeChange } from './mcp-result-projections.ts';

/** MCP projection and Goal linking; validation/execution belongs to the domain. */
export async function executeChangeTool(
  command: ChangeCommand,
  input: unknown,
  context: ChangeSetContext,
  onCreated: (change: StudioChangeSet) => void,
) {
  switch (command) {
    case 'change.propose':
    case 'change.propose_rollback': {
      const change = await changeCommands.execute(command, input, context);
      onCreated(change);
      return summarizeChange(change);
    }
    case 'change.list':
      return {
        changes: (
          await changeCommands.execute(command, input, context)
        ).changes.map(summarizeChange),
      };
    case 'change.read':
    case 'change.read_file':
      return changeCommands.execute(command, input, context);
    case 'change.apply':
      // Applying existing work must never relink its captured Goal ownership.
      return summarizeChange(
        await changeCommands.execute(command, input, context),
      );
  }
}
