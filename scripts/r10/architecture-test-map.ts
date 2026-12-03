import assert from 'node:assert/strict';

export type CaseMapping = {
  originId: string;
  currentId?: string;
  currentPath: string;
  targetPath: string;
  batch: string;
  sourceKind: string;
  baselineExecution: 'NOT_RUN';
  declaredIgnored: boolean;
};
export function validateTestMapping(
  identities: Array<{ id: string; path: string; declaredIgnored: boolean }>,
  mapping: CaseMapping[],
  additional: Array<{ id: string; path: string; declaredIgnored: boolean }> = [],
) {
  assert.equal(
    mapping.length + additional.length,
    identities.length,
    'Missing test identity mapping',
  );
  assert.equal(new Set(mapping.map(entry => entry.originId)).size, mapping.length, 'Duplicate original test identity');
  const byId = new Map(mapping.map((entry) => [entry.currentId ?? entry.originId, entry]));
  assert.equal(byId.size, mapping.length, 'Duplicate test identity mapping');
  const newById = new Map(additional.map(entry => [entry.id, entry]));
  assert.equal(newById.size, additional.length, 'Duplicate added test identity');
  for (const identity of identities) {
    const entry = byId.get(identity.id);
    if (!entry) {
      const added = newById.get(identity.id);
      assert(added, `Missing test identity: ${identity.id}`);
      assert.equal(added.path, identity.path);
      assert.equal(added.declaredIgnored, identity.declaredIgnored);
      continue;
    }
    assert.equal(entry.currentPath, identity.path);
    assert.equal(entry.declaredIgnored, identity.declaredIgnored);
    assert.equal(
      entry.baselineExecution,
      'NOT_RUN',
      'Source anchor cannot inherit PASS',
    );
    assert(
      entry.targetPath && entry.batch,
      `Incomplete migration route: ${identity.id}`,
    );
  }
}
export function validateBatchScope(
  batches: Array<{
    id: string;
    workKind: string;
    sourceScope: string[];
    checks: string[];
    rollback: string;
  }>,
  allowed: string[],
) {
  assert.equal(new Set(batches.map((batch) => batch.id)).size, batches.length);
  for (const batch of batches) {
    assert(
      allowed.includes(batch.workKind),
      `Non-framework workKind: ${batch.workKind}`,
    );
    assert(
      batch.sourceScope.length > 0 &&
        batch.checks.length > 0 &&
        batch.rollback.length > 0,
      `Incomplete batch: ${batch.id}`,
    );
  }
}
export function validateMigrationResult(result: {
  required: boolean;
  status: string;
}) {
  assert(
    !result.required || result.status === 'PASS',
    `Required migration regression not PASS: ${result.status}`,
  );
}
