import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import { assertWorkspaceFilePaths } from '../compiler/resource-path.ts';

export type TransactionIdentity = {
  id: string;
  ownerId: string;
  approvalHash: string;
  purpose: 'apply' | 'rollback' | 'compensate';
};

export type TransactionReceipt = {
  schemaVersion: '1.0.0';
  identity: TransactionIdentity;
  committedAt: string;
  files: Array<{
    path: string;
    beforeHash: string | null;
    afterHash: string | null;
  }>;
};

export function changeTransactionIdentity(
  ownerId: string,
  approvalHash: string,
  purpose: TransactionIdentity['purpose'],
): TransactionIdentity {
  const id = createHash('sha256')
    .update(JSON.stringify([ownerId, approvalHash, purpose]))
    .digest('hex');
  return { id, ownerId, approvalHash, purpose };
}

export function transactionReceiptPath(root: string, id: string): string {
  if (!/^[a-f0-9]{64}$/u.test(id))
    throw new ProjectError(
      'WORKSPACE_TRANSACTION_ID_INVALID',
      '事务身份无效。',
    );
  const relativePath = `.aigame/local/transaction-receipts/${id}.json`;
  assertWorkspaceFilePaths(root, [relativePath]);
  return join(root, relativePath);
}

/** Caller holds the workspace write lock and has recovered its pending journal. */
export function readTransactionReceipt(
  root: string,
  identity: TransactionIdentity,
): TransactionReceipt | null {
  const expected = changeTransactionIdentity(
    identity.ownerId,
    identity.approvalHash,
    identity.purpose,
  );
  if (expected.id !== identity.id)
    throw new ProjectError(
      'WORKSPACE_TRANSACTION_ID_INVALID',
      '事务身份与所属审批不一致。',
    );
  const path = transactionReceiptPath(root, identity.id);
  if (!existsSync(path)) return null;
  const receipt = JSON.parse(readFileSync(path, 'utf8')) as TransactionReceipt;
  if (
    receipt.schemaVersion !== '1.0.0' ||
    receipt.identity?.id !== identity.id ||
    receipt.identity?.ownerId !== identity.ownerId ||
    receipt.identity?.approvalHash !== identity.approvalHash ||
    receipt.identity?.purpose !== identity.purpose ||
    !Array.isArray(receipt.files)
  )
    throw new ProjectError(
      'WORKSPACE_TRANSACTION_RECEIPT_INVALID',
      '事务回执与所属审批不一致。',
    );
  return receipt;
}
