import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

const sourcePath = process.argv[2]!;
const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(source.status, 'PASS');
assert.equal(source.cases.length, 1);
assert.deepEqual(source.changedInputs, []);
assert.deepEqual(source.skips, []);
for (const [path, digest] of Object.entries({ ...source.hashes, ...source.artifactHashes })) {
  assert.equal(hashFile(path), digest, path);
}
const receipt = source.cases[0].details.receipt as string;
const root = dirname(receipt);
const raw = JSON.parse(readFileSync(receipt, 'utf8'));
const rows = JSON.parse(readFileSync(join(root, 'cycles.json'), 'utf8')) as Array<{
  closeMs: number; afterCloseTree: { rssBytes: number };
}>;
// Separate receipt: the trace transport gate only verifies collection. This
// explicitly applies the unchanged budget to the diagnostic boundaries too.
await runEngineGate('R16', 'r16-passive-gc-budget-evidence/1', 'passive-gc-budget-evidence',
  'TRACED_DIAGNOSTIC_NOT_PRODUCT_QUALIFICATION', [
    { id: 'original-workload-and-retirement', run() {
      assert.equal(raw.status, 'PASS'); assert.equal(rows.length, 30);
      return { receipt, sourcePath, cycles: rows.length };
    } },
    { id: 'unchanged-first-warm32MiB-and-close2000ms-budgets', run() {
      const warm = rows[0]!.afterCloseTree.rssBytes;
      const growth = rows.map(row => (row.afterCloseTree.rssBytes - warm) / 1048576);
      const result = { peakMiB: Math.max(...growth), finalMiB: growth.at(-1),
        over32: growth.filter(value => value > 32).length,
        closeMaxMs: Math.max(...rows.map(row => row.closeMs)) };
      assert(growth.every(value => value <= 32), JSON.stringify(result));
      assert(rows.every(row => row.closeMs <= 2000), JSON.stringify(result));
      return result;
    } },
  ], [...new Set([process.argv[1]!, sourcePath, receipt,
    ...Object.keys(source.hashes), ...Object.keys(source.artifactHashes)])]);
