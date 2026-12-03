import type { FileState } from '../../contracts/project-transaction.ts';
import type { TransactionIdentity } from '../workspace-transaction-receipts.ts';

export type HistoryEntry = {
  id: string;
  identity?: TransactionIdentity;
  label: string;
  createdAt: string;
  before: FileState[];
  after: FileState[];
};
export type PendingTransaction = {
  schemaVersion: '1.0.0';
  phase: 'prepared' | 'applied';
  entry: HistoryEntry;
  operation?: 'commit' | 'undo' | 'redo';
  cursorBefore?: number;
  cursorAfter?: number;
};
