import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { assignOwnership, collectSourceFiles, digest, readJson, testIdentities, validateOwnership, type InventoryPolicy } from './r10/architecture-inventory.ts';

const policyPath = 'docs/design/R10-ARCHITECTURE-OWNERSHIP.json';
const policy = readJson(policyPath) as InventoryPolicy;
assert.equal(policy.identity, 'r10-architecture/1');
const sourceFiles = collectSourceFiles(policy);
const ownership = assignOwnership(sourceFiles, policy);
const cases: Array<{ id: string; status: 'PASS'; details: unknown }> = [];
validateOwnership(sourceFiles, ownership);
cases.push({
  id: 'P64-01-C1',
  status: 'PASS',
  details: { files: sourceFiles.length, unknown: 0, duplicate: 0 },
});
assert.throws(
  () => validateOwnership(sourceFiles, ownership.slice(1)),
  /Ownership file count mismatch/u,
);
cases.push({
  id: 'P64-01-C2',
  status: 'PASS',
  details: { deliberatelyRemoved: ownership[0]!.path, rejected: true },
});
const duplicate = structuredClone(ownership);
duplicate[1] = structuredClone(duplicate[0]!);
assert.throws(
  () => validateOwnership(sourceFiles, duplicate),
  /Missing\/duplicate ownership/u,
);
cases.push({
  id: 'P64-01-C3',
  status: 'PASS',
  details: { deliberatelyDuplicated: duplicate[0]!.path, rejected: true },
});
const testFiles = [
  ...new Set([
    ...sourceFiles,
    ...['tests', 'fixtures', 'scripts'].flatMap((root) =>
      collectSourceFiles({ ...policy, sourceRoots: [root], rootFiles: [] }),
    ),
  ]),
].filter(
  (path) =>
    !path.startsWith('third-party/') &&
    /\.(?:rs|ts|tsx|js|mjs|cjs)$/u.test(path),
);
const tests = testIdentities(testFiles);
const packageMetadata = readJson('package.json');
const versions: Record<string, string> = { node: process.version };
for (const tool of ['cargo', 'rustc']) {
  const result = spawnSync(tool, ['--version'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(result.status, 0, result.stderr);
  versions[tool] = result.stdout.trim();
}
const base = resolve('artifacts/r10-architecture/inventory');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const save = (name: string, value: unknown) => {
  const path = join(output, name);
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  return {
    path: path.replaceAll('\\', '/'),
    sha256: digest(readFileSync(path)),
  };
};
const inventory = save('ownership.json', {
  version: 'r10-source-inventory/1',
  identity: policy.identity,
  ownership,
});
const testIndex = save('test-identities.json', {
  version: 'r10-test-source-identities/1',
  identities: tests,
  warning:
    'Rust entries are source declarations; TS entries are assertion anchors, not executed case counts. All execution remains NOT_RUN.',
});
const baseline = save('baseline.json', {
  version: 'r10-structure-baseline/1',
  versions,
  commands: packageMetadata.scripts,
  buildInputs: [
    'Cargo.toml',
    'Cargo.lock',
    'package.json',
    'package-lock.json',
    'tsconfig.json',
    'rust-toolchain.toml',
  ].map((path) => ({ path, sha256: digest(readFileSync(path)) })),
  tests: {
    declared: tests.length,
    declaredIgnored: tests.filter((test) => test.declaredIgnored).length,
    execution: 'NOT_RUN',
    index: testIndex,
  },
  capabilityAuthority: {
    declaration: 'sdk/game-sdk/game-sdk.d.ts',
    discovery: 'studio/capabilities/game-sdk-description.ts',
    implementation: 'partial',
    sdk: 'game-sdk/2',
    qualification: 'NOT_EVALUATED',
    evidence: 'NOT_BOUND',
  },
  gaps: readJson('docs/testing/R10-ARCHITECTURE-DEFERRED.json'),
  historicalObservations: [
    {
      path: 'docs/testing/PROJECT-CLEANUP-ACCEPTANCE.json',
      status: 'HISTORICAL_NOT_REVALIDATED',
    },
    {
      path: 'docs/testing/SINGLE-GAME-SDK-ACCEPTANCE.json',
      status: 'HISTORICAL_NOT_REVALIDATED',
    },
  ],
  functionalTestsExecutedByThisGate: 0,
});
const hashes = Object.fromEntries(
  [
    ...sourceFiles,
    policyPath,
    'docs/testing/R10-ARCHITECTURE-DEFERRED.json',
    'scripts/check-r10-architecture-inventory.ts',
    'scripts/r10/architecture-inventory.ts',
  ].map((path) => [path, digest(readFileSync(path))]),
);
for (const [path, hash] of Object.entries(hashes))
  assert.equal(
    digest(readFileSync(path)),
    hash,
    `Changed during inventory: ${path}`,
  );
save('result.json', {
  version: 'r10-architecture-inventory-result/1',
  identity: policy.identity,
  item: 'P64-01',
  status: 'PASS',
  scope: 'STRUCTURE_BASELINE_ONLY',
  cases,
  failures: [],
  skips: [],
  inventory,
  testIndex,
  baseline,
  hashes,
  command: 'node scripts/check-r10-architecture-inventory.ts',
  observations: {
    before: 'Unenumerated production ownership and source assertion identities',
    after: `${ownership.length} uniquely owned files; ${tests.length} source identities; no functional acceptance claimed`,
  },
});
console.log(
  `PASS P64-01: ${ownership.length} uniquely owned source files; 3/3 actual cases; ${tests.length} source identities (NOT_RUN). ${output}`,
);
