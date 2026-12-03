// Source-bound adoption check; old candidate and capture receipts stay immutable.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const base = resolve('artifacts/engine-functional/r16-scheduled-audio-cohort/product-adopted-1shhxl5r');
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
  const file = ts.createSourceFile('source.ts', text, ts.ScriptTarget.Latest, true);
  assert.equal(file.parseDiagnostics.length, 0);
  function node(n) {
    const children = [];
    ts.forEachChild(n, (child) => { children.push(node(child)); });
    return [n.kind, typeof n.text === 'string' ? n.text : null, children];
  }
  return JSON.stringify(node(file));
}
const cases = [];
async function test(id, fn) {
  try { cases.push({ id, status: 'PASS', details: await fn() }); }
  catch (error) { cases.push({ id, status: 'FAIL', error: String(error.stack ?? error) }); }
}
const implementation = read(join(base, 'implementation.json'));
const authority = read(implementation.authority);
assert.equal(authority.status, 'IMPLEMENTATION_AUTHORIZED_BY_EXISTING_GOAL');
assert.equal(authority.additionalOwnerApprovalRequiredForImplementation, false);
assert.equal(implementation.humanDecision, 'No new human approval claimed; existing Goal functional implementation authority.');
const method = read('artifacts/engine-functional/r16-scheduled-audio-cohort/candidate-qkczvdli/candidate-method.json');
await test('exact-candidate-reverse-patches-and-current-formatted-syntax', () => {
  const mappings = [];
  for (const [index, [product, data]] of Object.entries(implementation.sources).entries()) {
    const candidate = readFileSync(bind(data.candidate, data.after), 'utf8');
    const before = readFileSync(bind(data.snapshot, data.before), 'utf8');
    const applied = readFileSync(bind(join(base, `applied-before-format-${index}.ts`), data.after), 'utf8');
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
    mappings.push({ product, originalHash: data.before, currentHash: sha(product),
      candidate: data.candidate, candidateHash: data.after, originalSnapshot: data.snapshot,
      equivalence: 'Complete TypeScript syntax tree, including literal values and operator children; formatting and comments excluded.' });
  }
  return mappings;
});
await test('changed-deadline-and-cohort-argument-cannot-be-admitted-as-formatting', () => {
  for (const [product, from, to] of [
    ['studio/electron/renderer/native-audio-web-device-v2.ts', 'currentTime + 0.02', 'currentTime + 0.03'],
    ['studio/electron/renderer/native-audio-output-v2.ts', 'startCohort,', 'undefined,'],
  ]) {
    const text = readFileSync(bind(product), 'utf8');
    assert(text.includes(from));
    assert.notEqual(syntax(text), syntax(text.replace(from, to)));
  }
  return { rejectedMutations: 2, scope: 'Source-equivalence controls, not playback measurements.' };
});
await test('full-current-project-typecheck-no-overlay-no-incremental-cache', () => {
  const configPath = ts.findConfigFile(root, (p) => ts.sys.fileExists(p), 'tsconfig.json');
  const config = ts.readConfigFile(bind(configPath), (p) => ts.sys.readFile(p));
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, dirname(configPath));
  assert.equal(config.error, undefined);
  assert.equal(parsed.errors.length, 0);
  const options = { ...parsed.options, noEmit: true, incremental: false };
  const program = ts.createProgram(parsed.fileNames, options);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  for (const source of program.getSourceFiles()) bind(source.fileName);
  for (const p of ['package.json', 'package-lock.json', 'node_modules/typescript/package.json']) bind(p);
  assert.equal(diagnostics.length, 0, JSON.stringify(diagnostics.map((d) => ({
    code: d.code, file: d.file?.fileName, message: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
  }))));
  return { files: parsed.fileNames.length, loadedSources: program.getSourceFiles().length,
    diagnostics: 0, compiler: ts.version, candidateOverlay: false, incrementalCacheUsed: false };
});
bind(process.argv[1]);
bind('docs/testing/R16-P85-AUDIO-SCHEDULED-IMPLEMENTATION-ADMISSION.json', implementation.authoritySha256);
bind('scripts/engine/studio_audio_control_clocks.py', implementation.originalClockGateSha256);
bind(authority.historicalProposal, authority.historicalProposalSha256);
const changedInputs = Object.entries(hashes).filter(([p, h]) => sha(p) !== h).map(([p]) => p);
const report = { identity: 'r16-scheduled-audio-product-source-validation/1',
  status: cases.every((c) => c.status === 'PASS') && !changedInputs.length ? 'PASS' : 'FAIL',
  cases, failures: cases.filter((c) => c.status === 'FAIL'), skips: [], changedInputs, hashes,
  currentProductChanged: true, historicalReceiptsRewritten: false,
  wholeAudioAcceptance: 'NOT_RUN', qualification: 'NOT_RUN',
  scope: 'Exact two-module candidate adoption and current full TS source. Historical recordings require separate complete capture-source applicability; syntax equivalence alone is not whole-bundle readmission.' };
const path = join(out, 'result.json');
writeFileSync(path, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ status: report.status, path, cases: cases.map((c) => [c.id, c.status]), bindings: Object.keys(hashes).length }));
if (report.status !== 'PASS') process.exitCode = 1;
