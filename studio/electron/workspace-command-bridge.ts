import type { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';

/** The command owner delivers exactly its declared update. This transport only
 * rejects a response whose project lifetime has ended. */
export async function executeWorkspaceCommand(
  owner: Pick<StudioCommandRegistry, 'executeAsync'>,
  command: string,
  input: Record<string, unknown>,
  isCurrent: () => boolean,
) {
  const result = await owner.executeAsync(command, input);
  if (!isCurrent()) throw new Error('项目已切换，已丢弃旧项目命令结果。');
  return result;
}
