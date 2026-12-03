// Strengthen the earlier child-node comparison with all printer-visible flags.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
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
function printed(source) {
  const file = ts.createSourceFile(
    'source.ts',
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  assert.equal(file.parseDiagnostics.length, 0);
  return ts
    .createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed })
    .printFile(file);
}
const previous = join(base, 'source-validation-CuB0Ba/result.json');
const mappings = JSON.parse(text(previous)).cases[0].details;
const details = [];
for (const mapping of mappings) {
  const current = text(mapping.product, mapping.currentHash);
  const candidate = text(mapping.candidate, mapping.candidateHash);
  assert.equal(printed(current), printed(candidate));
  details.push({
    product: mapping.product,
    currentHash: mapping.currentHash,
    candidateHash: mapping.candidateHash,
    printerEquality: true,
  });
}
const output = text('studio/electron/renderer/native-audio-output-v2.ts');
const mutations = [
  [
    'variable-declaration-kind',
    'const startCohort = {};',
    'let startCohort = {};',
  ],
  ['type-only-import-flag', 'import type {', 'import {'],
  ['private-cohort-argument', 'startCohort,', 'undefined,'],
];
const controls = [];
for (const [id, from, to] of mutations) {
  assert(output.includes(from));
  assert.notEqual(printed(output), printed(output.replace(from, to)));
  controls.push({ id, status: 'PASS' });
}
const device = text('studio/electron/renderer/native-audio-web-device-v2.ts');
assert(device.includes('currentTime + 0.02'));
assert.notEqual(
  printed(device),
  printed(device.replace('currentTime + 0.02', 'currentTime + 0.03')),
);
controls.push({ id: 'actual-deadline-literal', status: 'PASS' });
text(process.argv[1]);
text('node_modules/typescript/package.json');
assert(Object.entries(hashes).every(([p, h]) => sha(p) === h));
const out = mkdtempSync(join(base, 'printer-equivalence-'));
const report = {
  identity: 'r16-scheduled-audio-printer-equivalence/1',
  status: 'PASS',
  cases: [
    {
      id: 'full-printer-visible-current-and-measured-candidate-equality',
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
  correction:
    'V3 child-node comparison checked kinds, literal values and operators but did not encode scalar semantic flags such as declaration const/let and isTypeOnly. This supplement checks complete printer output with comments removed, including those flags. Original V3 report is immutable; both adopted modules match the same measured candidate. No product, capture or typecheck change.',
  qualification: 'NOT_RUN',
  wholeAudioAcceptance: 'NOT_RUN',
};
const path = join(out, 'result.json');
writeFileSync(path, JSON.stringify(report, null, 2) + '\n');
console.log(
  JSON.stringify({ status: report.status, path, cases: 2, controls: 4 }),
);
