// Check emitted runtime code and semantic flags; printer layout is source-position dependent.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { transform } from 'esbuild';
import ts from 'typescript';

const base = resolve(
  'artifacts/engine-functional/r16-scheduled-audio-cohort/product-adopted-1shhxl5r',
);
const hashes = {};
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
function text(p, expected) {
  p = resolve(p);
  const actual = sha(p);
  assert(expected === undefined || actual === expected, p);
  hashes[p] = actual;
  return readFileSync(p, 'utf8');
}
function syntax(source) {
  const file = ts.createSourceFile(
    'source.ts',
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  assert.equal(file.parseDiagnostics.length, 0);
  const mask =
    ts.NodeFlags.Let |
    ts.NodeFlags.Const |
    ts.NodeFlags.Using |
    ts.NodeFlags.AwaitUsing |
    ts.NodeFlags.Namespace |
    ts.NodeFlags.GlobalAugmentation |
    ts.NodeFlags.OptionalChain;
  function node(n) {
    const children = [];
    ts.forEachChild(n, (child) => {
      children.push(node(child));
    });
    return [
      n.kind,
      !ts.isSourceFile(n) && typeof n.text === 'string' ? n.text : null,
      n.flags & mask,
      n.operator ?? null,
      n.token ?? null,
      n.isTypeOnly ?? null,
      n.isExportEquals ?? null,
      n.rawText ?? null,
      children,
    ];
  }
  return JSON.stringify(node(file));
}
const options = {
  loader: 'ts',
  target: 'esnext',
  format: 'esm',
  minifyWhitespace: true,
  minifyIdentifiers: false,
  minifySyntax: false,
  legalComments: 'none',
  sourcemap: false,
};
const mappings = JSON.parse(
  text(join(base, 'source-validation-CuB0Ba/result.json')),
).cases[0].details;
const details = [];
for (const mapping of mappings) {
  const current = text(mapping.product, mapping.currentHash);
  const candidate = text(mapping.candidate, mapping.candidateHash);
  assert.equal(syntax(current), syntax(candidate));
  const [a, b] = await Promise.all([
    transform(current, options),
    transform(candidate, options),
  ]);
  assert.equal(a.warnings.length + b.warnings.length, 0);
  assert.equal(a.code, b.code);
  details.push({
    product: mapping.product,
    currentHash: mapping.currentHash,
    candidateHash: mapping.candidateHash,
    semanticFlagsEqual: true,
    emittedCodeSha256: createHash('sha256').update(a.code).digest('hex'),
  });
}
const output = text('studio/electron/renderer/native-audio-output-v2.ts');
const controls = [];
for (const [id, from, to] of [
  [
    'variable-declaration-kind',
    'const startCohort = {};',
    'let startCohort = {};',
  ],
  ['type-only-import-flag', 'import type {', 'import {'],
  ['private-cohort-argument', 'startCohort,', 'undefined,'],
]) {
  assert(output.includes(from));
  assert.notEqual(syntax(output), syntax(output.replace(from, to)));
  controls.push({ id, status: 'PASS' });
}
const device = text('studio/electron/renderer/native-audio-web-device-v2.ts');
assert.notEqual(
  syntax(device),
  syntax(device.replace('currentTime + 0.02', 'currentTime + 0.03')),
);
controls.push({ id: 'actual-deadline-literal', status: 'PASS' });
text(process.argv[1]);
text('node_modules/typescript/package.json');
text('node_modules/esbuild/package.json');
text('scripts/engine/check-r16-scheduled-audio-printed-equivalence.mjs');
assert(Object.entries(hashes).every(([p, h]) => sha(p) === h));
const out = mkdtempSync(join(base, 'emitted-equivalence-'));
const report = {
  identity: 'r16-scheduled-audio-emitted-equivalence/1',
  status: 'PASS',
  cases: [
    {
      id: 'current-and-measured-candidate-semantic-flags-and-emission-equal',
      status: 'PASS',
      details,
    },
    {
      id: 'declaration-type-import-argument-and-deadline-mutations-rejected',
      status: 'PASS',
      details: controls,
    },
  ],
  failures: [],
  skips: [],
  changedInputs: [],
  hashes,
  compiler: ts.version,
  emissionOptions: options,
  correction:
    'Earlier child-node comparison omitted scalar semantic flags; supplement now includes them and independently requires identical emitted runtime code. The printed-equivalence driver exited1 because the TS printer preserves some source-position line breaks, not because product syntax differs. It remains unchanged and is retained as a failed adapter. No product or recording changed; no typecheck repeated.',
  retainedPrinterAdapterFailure: {
    status: 'FAIL',
    exitCode: 1,
    source: 'scripts/engine/check-r16-scheduled-audio-printed-equivalence.mjs',
    scope:
      'TS printFile layout comparison is unsuitable for formatting equivalence.',
  },
  qualification: 'NOT_RUN',
  wholeAudioAcceptance: 'NOT_RUN',
};
const path = join(out, 'result.json');
writeFileSync(path, JSON.stringify(report, null, 2) + '\n');
console.log(
  JSON.stringify({ status: report.status, path, cases: 2, controls: 4 }),
);
