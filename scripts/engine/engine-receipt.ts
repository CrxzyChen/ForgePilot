import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { hashFile, readJson } from './evidence.ts';

export type EngineReceipt = {
  task: string;
  identity: string;
  status: string;
  scope: string;
  cases: Array<{ id: string; status: string; details: unknown }>;
  failures: unknown[];
  skips: unknown[];
  changedInputs: unknown[];
  hashes: Record<string, string>;
  sourceSnapshots: Record<string, string>;
  artifactHashes: Record<string, string>;
};
/** Verify exact case execution and revision-bound inputs, including frozen baselines. */
export function verifyEngineReceipt(path: string, identity: string) {
  const receipt = readJson<EngineReceipt>(path);
  assert.equal(receipt.identity, identity);
  assert.equal(receipt.status, 'PASS');
  assert.deepEqual(receipt.failures, []);
  assert.deepEqual(receipt.skips, []);
  assert.deepEqual(receipt.changedInputs, []);
  assert.deepEqual(
    receipt.cases.map((c) => c.id),
    [1, 2, 3, 4].map((n) => `${receipt.task}-C${n}`),
  );
  assert(receipt.cases.every((c) => c.status === 'PASS'));
  for (const [file, hash] of Object.entries(receipt.hashes))
    assert.equal(
      hashFile(
        receipt.scope === 'BASELINE'
          ? resolve(dirname(path), receipt.sourceSnapshots[file]!)
          : file,
      ),
      hash,
      `${receipt.task}: stale ${file}`,
    );
  for (const [file, hash] of Object.entries(receipt.artifactHashes))
    assert.equal(hashFile(file), hash, `Changed raw artifact ${file}`);
  return receipt;
}
