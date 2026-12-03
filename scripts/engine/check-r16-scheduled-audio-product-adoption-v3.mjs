// Source-bound adoption check; old candidate and capture receipts stay immutable.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const base = resolve(
  'artifacts/engine-functional/r16-scheduled-audio-cohort/product-adopted-1shhxl5r',
);
const out = mkdtempSync(join(base, 'source-validation-'));
const hashes = {};
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const bind = (p, expected) => {
  p = resolve(p);
  const actual = sha(p);
  assert(expected === undefined || expected === actual, p);
  hashes[p] = actual;
  return p;
};
const read = (p) => JSON.parse(readFileSync(bind(p), 'utf8'));
function syntax(text) {
  const file = ts.createSourceFile(
    'source.ts',
    text,
    ts.ScriptTarget.Latest,
    true,
  );
  assert.equal(file.parseDiagnostics.length, 0);
  function node(n) {
    const children = [];
    ts.forEachChild(n, (child) => {
      children.push(node(child));
    });
    return [
      n.kind,
      !ts.isSourceFile(n) && typeof n.text === 'string' ? n.text : null,
      children,
    ];
  }
  return JSON.stringify(node(file));
}
const cases = [];
async function test(id, fn) {
  try {
    cases.push({ id, status: 'PASS', details: await fn() });
  } catch (error) {
    cases.push({ id, status: 'FAIL', error: String(error.stack ?? error) });
  }
}
const implementation = read(join(base, 'implementation.json'));
const authority = read(implementation.authority);
assert.equal(authority.status, 'IMPLEMENTATION_AUTHORIZED_BY_EXISTING_GOAL');
assert.equal(authority.additionalOwnerApprovalRequiredForImplementation, false);
assert.equal(
  implementation.humanDecision,
  'No new human approval claimed; existing Goal functional implementation authority.',
);
const method = read(
  'artifacts/engine-functional/r16-scheduled-audio-cohort/candidate-qkczvdli/candidate-method.json',
);
await test('exact-candidate-reverse-patches-and-current-formatted-syntax', () => {
  const mappings = [];
  for (const [index, [product, data]] of Object.entries(
    implementation.sources,
  ).entries()) {
    const candidate = readFileSync(
      bind(data.candidate, data.after),
      'utf8',
    ).replaceAll('\r\n', '\n');
    const before = readFileSync(
      bind(data.snapshot, data.before),
      'utf8',
    ).replaceAll('\r\n', '\n');
    const applied = readFileSync(
      bind(join(base, `applied-before-format-${index}.ts`), data.after),
      'utf8',
    ).replaceAll('\r\n', '\n');
    const current = readFileSync(bind(product), 'utf8');
    const patches = index === 0 ? method.outputPatches : method.devicePatches;
    let reversed = candidate;
    for (const patch of [...patches].reverse()) {
      assert.equal(reversed.split(patch.replacement).length - 1, 1);
      reversed = reversed.replace(patch.replacement, patch.original);
    }
    assert.equal(reversed, before);
    assert.equal(applied, candidate);
    assert.equal(syntax(current), syntax(candidate));
    assert.notEqual(syntax(current), syntax(before));
    mappings.push({
      product,
      originalHash: data.before,
      currentHash: sha(product),
      candidate: data.candidate,
      candidateHash: data.after,
      originalSnapshot: data.snapshot,
      equivalence:
        'Complete TypeScript syntax tree, including literal values and operator children; formatting and comments excluded.',
    });
  }
  return mappings;
});
await test('changed-deadline-and-cohort-argument-cannot-be-admitted-as-formatting', () => {
  for (const [product, from, to] of [
    [
      'studio/electron/renderer/native-audio-web-device-v2.ts',
      'currentTime + 0.02',
      'currentTime + 0.03',
    ],
    [
      'studio/electron/renderer/native-audio-output-v2.ts',
      'startCohort,',
      'undefined,',
    ],
  ]) {
    const text = readFileSync(bind(product), 'utf8');
    assert(text.includes(from));
    assert.notEqual(syntax(text), syntax(text.replace(from, to)));
  }
  return {
    rejectedMutations: 2,
    scope: 'Source-equivalence controls, not playback measurements.',
  };
});
await test('full-current-project-typecheck-no-overlay-no-incremental-cache', () => {
  const prior = read(join(base, 'source-validation-u5qGiI/result.json'));
  const result = prior.cases.find(
    (c) =>
      c.id === 'full-current-project-typecheck-no-overlay-no-incremental-cache',
  );
  assert.equal(result.status, 'PASS');
  assert.equal(result.details.diagnostics, 0);
  assert.equal(result.details.candidateOverlay, false);
  assert.equal(result.details.incrementalCacheUsed, false);
  for (const [p, hash] of Object.entries(prior.hashes)) bind(p, hash);
  return {
    ...result.details,
    original: join(base, 'source-validation-u5qGiI/result.json'),
    reuseScope:
      'Exact current source/tool/config bindings. Only first adapter reverse-text case failed; full typecheck PASS is separately preserved.',
    completePriorReceiptStatus: prior.status,
  };
});

bind(process.argv[1]);
bind(
  'docs/testing/R16-P85-AUDIO-SCHEDULED-IMPLEMENTATION-ADMISSION.json',
  implementation.authoritySha256,
);
bind(
  'scripts/engine/studio_audio_control_clocks.py',
  implementation.originalClockGateSha256,
);
bind(authority.historicalProposal, authority.historicalProposalSha256);
const changedInputs = Object.entries(hashes)
  .filter(([p, h]) => sha(p) !== h)
  .map(([p]) => p);
const report = {
  identity: 'r16-scheduled-audio-product-source-validation/3',
  status:
    cases.every((c) => c.status === 'PASS') && !changedInputs.length
      ? 'PASS'
      : 'FAIL',
  cases,
  failures: cases.filter((c) => c.status === 'FAIL'),
  skips: [],
  changedInputs,
  hashes,
  currentProductChanged: true,
  historicalReceiptsRewritten: false,
  adapterRevision:
    'V1 counted LF patch text against raw CRLF candidate text and failed before comparison. V2 normalizes only CRLF to LF for reverse-text matching; every original raw byte hash and full syntax tree is still checked. V2 also included SourceFile.text, which is the entire raw file rather than an AST token. V3 excludes only that container field. V1 and V2 remain immutable.',
  wholeAudioAcceptance: 'NOT_RUN',
  qualification: 'NOT_RUN',
  scope:
    'Exact two-module candidate adoption and current full TS source. Historical recordings require separate complete capture-source applicability; syntax equivalence alone is not whole-bundle readmission.',
};
const path = join(out, 'result.json');
writeFileSync(path, JSON.stringify(report, null, 2) + '\n');
console.log(
  JSON.stringify({
    status: report.status,
    path,
    cases: cases.map((c) => [c.id, c.status]),
    bindings: Object.keys(hashes).length,
  }),
);
if (report.status !== 'PASS') process.exitCode = 1;
