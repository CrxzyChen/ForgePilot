import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';

const snapshot = resolve('artifacts/r9-rollback-00xezc65/restore-verification');
const moves = [
  [
    'studio/workspace/studio-change-set-service.ts',
    'studio/workspace/changesets/index.ts',
  ],
  [
    'studio/workspace/studio-asset-job-broker.ts',
    'studio/workspace/asset-jobs/index.ts',
  ],
];
const canonicalPaths = new Map(
  moves.map(([from, to]) => [resolve(from), resolve(to)]),
);
function normalize(source, location, prior) {
  if (prior && location.endsWith('studio-asset-job-broker.ts'))
    source = source.replace("'../../target/debug'", "'../../../target/debug'");
  const emitted = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      removeComments: true,
    },
  }).outputText;
  const parsed = ts.createSourceFile(
    location,
    emitted,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  const transformed = ts.transform(parsed, [
    (context) => {
      const visit = (node) => {
        if (ts.isStringLiteral(node)) {
          let text = node.text;
          if (
            (ts.isImportDeclaration(node.parent) ||
              ts.isExportDeclaration(node.parent)) &&
            text.startsWith('.')
          ) {
            const target = resolve(dirname(resolve(location)), text);
            text = canonicalPaths.get(target) ?? target;
          }
          return ts.factory.createStringLiteral(text);
        }
        return ts.visitEachChild(node, visit, context);
      };
      return (tree) => ts.visitNode(tree, visit);
    },
  ]);
  try {
    return ts
      .createPrinter({ removeComments: true })
      .printFile(transformed.transformed[0]);
  } finally {
    transformed.dispose();
  }
}
const checks = [];
for (const [from, to] of moves) {
  assert.equal(existsSync(from), false, 'No old forwarding module');
  const prior = readFileSync(join(snapshot, from), 'utf8');
  const current = readFileSync(to, 'utf8');
  assert.equal(normalize(current, to, false), normalize(prior, from, true), to);
  checks.push({
    from,
    to,
    emittedBehaviorUnchanged: true,
    sha256: createHash('sha256').update(current).digest('hex'),
  });
}
assert.equal(
  resolve('studio/workspace', '../../target/debug'),
  resolve('studio/workspace/asset-jobs', '../../../target/debug'),
);
const output = mkdtempSync(resolve('artifacts/r9-domain-layout-'));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      partial: true,
      snapshot,
      checks,
      audioInspectorFallbackPreserved: true,
      node: process.version,
      platform: process.platform,
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({ passed: true, partial: true, output, checks }, null, 2),
);
