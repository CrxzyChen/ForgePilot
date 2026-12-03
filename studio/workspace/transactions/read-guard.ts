import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { ProjectError } from '../../contracts/project.ts';

export function workspaceTransactionJournalPath(root: string): string {
  return join(root, '.aigame', 'local', 'pending-workspace-transaction.json');
}

export function hasPendingWorkspaceTransaction(root: string): boolean {
  return lstatSync(workspaceTransactionJournalPath(root), { throwIfNoEntry: false }) !== undefined;
}

/** Source consumers outside the workspace owner can retry after Studio recovers. */
export function assertWorkspaceSourcesReadable(root: string): void {
  if (hasPendingWorkspaceTransaction(root))
    throw new ProjectError('WORKSPACE_RECOVERY_REQUIRED', '项目事务尚未完成，请在 Studio 恢复后重试。');
}
