import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collectSourceFiles, digest, readJson, testIdentities, type InventoryPolicy } from './r10/architecture-inventory.ts';
import { validateBatchScope, validateMigrationResult, validateTestMapping } from './r10/architecture-test-map.ts';
import { runArchitectureGate } from './r10/evidence.ts';

const file = 'docs/design/R10-ARCHITECTURE-MIGRATION.json';
const manifest = readJson(file);
const policy = readJson(
  'docs/design/R10-ARCHITECTURE-OWNERSHIP.json',
) as InventoryPolicy;
const plan = readJson('docs/design/R10-ARCHITECTURE-PLAN.json');
const paths = [
  ...new Set([
    ...collectSourceFiles(policy),
    ...['tests', 'fixtures', 'scripts'].flatMap((root) =>
      collectSourceFiles({ ...policy, rootFiles: [], sourceRoots: [root] }),
    ),
  ]),
].filter(
  (path) =>
    !path.startsWith('third-party/') &&
    /\.(?:rs|ts|tsx|js|mjs|cjs)$/u.test(path),
);
const identities = testIdentities(paths);
const index = readJson(manifest.testMapping);
runArchitectureGate(
  'P64-03',
  [
    {
      id: 'P64-03-C1',
      run() {
        validateTestMapping(identities, index.mapping, index.additional);
        assert.throws(
          () => validateTestMapping(identities, index.mapping.slice(1), index.additional),
          /Missing test identity mapping/u,
        );
        for (const entry of index.mapping)
          assert(
            manifest.batches.some(
              (batch: { id: string }) => batch.id === entry.batch,
            ),
            entry.batch,
          );
        return {
          identities: identities.length,
          mapped: index.mapping.length,
          removedEntryRejected: true,
        };
      },
    },
    {
      id: 'P64-03-C2',
      run() {
        validateBatchScope(manifest.batches, plan.scopePolicy.allowedWorkKinds);
        const batches = structuredClone(manifest.batches);
        batches[0].workKind = 'implement-navigation';
        assert.throws(
          () => validateBatchScope(batches, plan.scopePolicy.allowedWorkKinds),
          /Non-framework workKind/u,
        );
        return {
          frameworkOnlyBatches: manifest.batches.length,
          featureConstructionRejected: true,
        };
      },
    },
    {
      id: 'P64-03-C3',
      run() {
        validateMigrationResult({ required: true, status: 'PASS' });
        assert.throws(
          () => validateMigrationResult({ required: true, status: 'SKIP' }),
          /Required migration regression not PASS/u,
        );
        assert.throws(
          () => validateMigrationResult({ required: true, status: 'FAIL' }),
          /Required migration regression not PASS/u,
        );
        assert(manifest.rollback.sourceSnapshot.sha256);
        assert.equal(
          digest(readFileSync(manifest.rollback.sourceSnapshot.path)),
          manifest.rollback.sourceSnapshot.sha256,
        );
        assert.equal(index.execution, 'NOT_RUN');
        return {
          requiredSkipRejected: true,
          requiredFailureRejected: true,
          sourceAssertionsNotExecuted: true,
        };
      },
    },
  ],
  [
    file,
    manifest.testMapping,
    'docs/design/R10-ARCHITECTURE-OWNERSHIP.json',
    'scripts/check-r10-architecture-test-map.ts',
    'scripts/r10/architecture-test-map.ts',
    'scripts/r10/evidence.ts',
    ...new Set(identities.map((identity) => identity.path)),
  ],
  {
    before: 'No stable test identity routes or executable batch-scope rules',
    after:
      'Full source-identity mapping, framework-only batches and mandatory regression result validation',
    rollback: manifest.rollback,
    snapshotReadable:
      readFileSync(manifest.rollback.sourceSnapshot.path).length > 0,
  },
);
