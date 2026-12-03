import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';

const parent = resolve(
  'artifacts/engine-functional/r17-bundled-review-methods',
);
mkdirSync(parent, { recursive: true });
const out = mkdtempSync(join(parent, 'run-'));
const sha = (path) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const roots = [
  'scripts/engine/prepare-r17-bundled-review-control-v2.mjs',
  'scripts/engine/r17-bundled-review-launch.mjs',
  'scripts/engine/check-r17-paged-proposal-admission-v2.mjs',
  'scripts/engine/check-r17-binary-review-v2.mjs',
  'scripts/engine/r17-envelope-mcp-client.mjs',
  process.argv[1],
];
const lint = spawnSync(
  process.execPath,
  [resolve('node_modules/oxlint/bin/oxlint'), ...roots],
  { windowsHide: true, encoding: 'utf8' },
);
const lintPath = join(out, 'lint.txt');
writeFileSync(
  lintPath,
  `${lint.stdout ?? ''}${lint.stderr ?? ''}${lint.error ?? ''}`,
);
assert.equal(lint.status, 0);
const hashInputs = [
  ...roots,
  'scripts/engine/observe-r17-bundled-review.ps1',
  'docs/design/R17-BUNDLED-COMPLETE-REVIEW-CONTRACT-v2.json',
  process.execPath,
  'node_modules/typescript/package.json',
  'node_modules/oxlint/package.json',
];
const comparisons = [];
// Compare ASTs, not formatting/arrow-parameter parenthesis choices.
function structural(node) {
  const children = [];
  ts.forEachChild(node, (n) => {
    children.push(structural(n));
  });
  return {
    kind: node.kind,
    ...('text' in node ? { text: node.text } : {}),
    children,
  };
}
function assertions(file) {
  const src = ts.createSourceFile(
      file,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.JS,
    ),
    values = [];
  const visit = (n) => {
    if (
      ts.isCallExpression(n) &&
      (n.expression.getText(src) === 'assert' ||
        n.expression.getText(src).startsWith('assert.'))
    )
      values.push(JSON.stringify(structural(n)));
    ts.forEachChild(n, visit);
  };
  visit(src);
  return values;
}
for (const [kind, receipt, current, count] of [
  [
    'binary',
    'artifacts/engine-functional/R17/P88-01-binary-review-v2/run-xyg92M/result.json',
    'scripts/engine/check-r17-binary-review-v2.mjs',
    32,
  ],
  [
    'aggregate',
    'artifacts/engine-functional/R17/P88-01-paged-proposal-admission-v2/run-2Y7T63/result.json',
    'scripts/engine/check-r17-paged-proposal-admission-v2.mjs',
    20,
  ],
]) {
  const baseline = JSON.parse(readFileSync(receipt, 'utf8'));
  const key = Object.keys(baseline.sourceSnapshots).find(
    (p) => resolve(p) === resolve(current),
  );
  assert(key);
  const original = join(dirname(receipt), baseline.sourceSnapshots[key]);
  assert.equal(sha(original), baseline.hashes[key]);
  const before = assertions(original).sort((a, b) => a.localeCompare(b)),
    after = assertions(current).sort((a, b) => a.localeCompare(b));
  assert.equal(before.length, count);
  assert.deepEqual(after, before);
  hashInputs.push(receipt, original);
  comparisons.push({
    kind,
    original,
    current,
    originalAssertions: count,
    currentAssertions: after.length,
    structurallyIdentical: true,
  });
}
const result = {
  identity: 'r17-bundled-review-methods/2',
  status: 'PASS',
  lintExitCode: lint.status,
  assertions: comparisons,
  sources: Object.fromEntries(hashInputs.map((p) => [p, sha(p)])),
  artifactHashes: { [lintPath]: sha(lintPath) },
  qualification: 'NOT_RUN',
  formalAdmission: false,
};
const path = join(out, 'result.json');
writeFileSync(path, JSON.stringify(result, null, 2) + '\n');
console.log(
  JSON.stringify({ result: path, lint: lint.status, retainedAssertions: 52 }),
);
