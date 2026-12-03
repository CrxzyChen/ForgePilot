import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyModelQueryReceipt } from '../studio/model/model-query-receipt.ts';
const root = mkdtempSync(join(tmpdir(), 'forgepilot-query-receipt-'));
const content = Buffer.alloc(3 * 1024 * 1024, 37);
writeFileSync(join(root, 'source.bin'), content);
const guard = {
  path: 'source.bin',
  bytes: content.length,
  sha256: createHash('sha256').update(content).digest('hex'),
};
await verifyModelQueryReceipt(root, [
  guard,
  { path: 'absent.bin', bytes: null, sha256: null },
]);
content[content.length - 1] = 38;
writeFileSync(join(root, 'source.bin'), content);
await assert.rejects(verifyModelQueryReceipt(root, [guard]), /changed/i);
writeFileSync(join(root, 'absent.bin'), 'new');
await assert.rejects(
  verifyModelQueryReceipt(root, [
    { path: 'absent.bin', bytes: null, sha256: null },
  ]),
  /changed/i,
);
await assert.rejects(
  verifyModelQueryReceipt(root, [{ ...guard, path: '../outside.bin' }]),
);
await assert.rejects(
  verifyModelQueryReceipt(root, [guard], AbortSignal.abort()),
);
await assert.rejects(
  verifyModelQueryReceipt(
    root,
    Array.from({ length: 264 }, () => guard),
  ),
  /changed/i,
);
console.log(
  JSON.stringify({
    gate: 'model-query-receipt',
    chunkedRead: true,
    sameLengthMutationRejected: true,
    newlyCreatedFileRejected: true,
    escapedPathRejected: true,
    cancelled: true,
    countBound: true,
    result: 'passed',
  }),
);
