import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { WorkspaceTransactions } from '../studio/workspace/transactions/index.ts';
import { changeTransactionIdentity } from '../studio/workspace/workspace-transaction-receipts.ts';

const output = mkdtempSync(resolve('artifacts/r9-transaction-domain-'));
const validate = () =>
  assert.fail('Text transactions must not invoke model validation');
const first = new WorkspaceTransactions(output, validate);
const second = new WorkspaceTransactions(output, validate);
const identity = changeTransactionIdentity(
  'change:domain',
  'a'.repeat(64),
  'apply',
);
const files = [{ path: 'a.txt', content: Buffer.from('A') }];
const a = first.applyApprovedFiles(
  'A',
  files,
  { 'a.txt': null },
  undefined,
  identity,
);
second.applyApprovedFiles('B', [{ path: 'b.txt', content: Buffer.from('B') }], {
  'b.txt': null,
});
first.undo();
assert.equal(existsSync(join(output, 'b.txt')), false);
assert.equal(readFileSync(join(output, 'a.txt'), 'utf8'), 'A');
assert.equal(first.audit().cursor, 1);
second.redo();
assert.equal(readFileSync(join(output, 'b.txt'), 'utf8'), 'B');
assert.equal(second.audit().cursor, 2);
assert.equal(
  first.applyApprovedFiles('Replay A', files, undefined, undefined, identity),
  a,
);
assert.equal(first.audit().events.length, 2);
assert.throws(
  () =>
    first.applyApprovedFiles(
      'Changed replay',
      [{ path: 'a.txt', content: Buffer.from('different') }],
      undefined,
      undefined,
      identity,
    ),
  (error) => error.code === 'WORKSPACE_TRANSACTION_REPLAY_MISMATCH',
);
const compensation = changeTransactionIdentity(
  'change:domain',
  'a'.repeat(64),
  'compensate',
);
first.compensateTransaction(a, compensation);
assert.equal(existsSync(join(output, 'a.txt')), false);
assert.equal(readFileSync(join(output, 'b.txt'), 'utf8'), 'B');
assert.equal(first.audit().events.length, 3);
second.compensateTransaction(a, compensation);
assert.equal(second.audit().events.length, 3);
first.undo();
writeFileSync(join(output, 'a.txt'), 'external');
assert.throws(
  () => second.redo(),
  (error) => error.code === 'WORKSPACE_HISTORY_CONFLICT',
);
assert.equal(readFileSync(join(output, 'a.txt'), 'utf8'), 'external');
assert.equal(second.audit().cursor, 2);
const reopened = new WorkspaceTransactions(output, validate);
assert.deepEqual(reopened.audit(), second.audit());
const sources = [
  'studio/workspace/transactions/index.ts',
  'studio/workspace/transactions/types.ts',
  'studio/workspace/transactions/persistence.ts',
  'studio/workspace/history/index.ts',
  'studio/compiler/project-path.ts',
  'studio/workspace/studio-command-registry.ts',
];
const registry = readFileSync(sources.at(-1), 'utf8');
for (const obsolete of [
  '#historyPath',
  '#pendingPath',
  '#recoverPending',
  '#saveTransactionReceipt',
  '#travelHistory',
])
  assert.equal(registry.includes(obsolete), false, obsolete);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      node: process.version,
      platform: process.platform,
      checks: [
        'module used without Studio runtime',
        'two owners refresh history under lock',
        'undo/redo current cursor',
        'exact approved receipt replay',
        'mismatched replay rejected',
        'targeted compensation preserves unrelated B',
        'compensation idempotence',
        'external edit preserved',
        'reopen audit consistency',
        'registry has no duplicate transaction state',
      ],
      sources: Object.fromEntries(
        sources.map((p) => [
          p,
          createHash('sha256').update(readFileSync(p)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, output }, null, 2));
