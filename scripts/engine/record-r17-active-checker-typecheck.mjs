import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

const directory = process.argv[2];
assert(directory);
const read = p => JSON.parse(readFileSync(p, 'utf8'));
const hash = p => createHash('sha256').update(readFileSync(p)).digest('hex');
const before = read(path.join(directory, 'before.json'));
const prior = new Map(before.inputs.map(row => {
  assert.equal(hash(row.snapshot), row.sha256);
  return [row.path, row];
}));
const config = read('tsconfig.json');
const oldConfig = read(prior.get('tsconfig.json').snapshot);
const historical = ['scripts/engine/check-r17-changeset-metadata.ts', 'scripts/engine/check-r17-native-input-log.ts'];
assert.deepEqual(config, { ...oldConfig, exclude: [...historical, ...oldConfig.exclude] });
const parsed = value => ts.parseJsonConfigFileContent(value, ts.sys, process.cwd());
const previousFiles = parsed(oldConfig), currentFiles = parsed(config);
assert.deepEqual(currentFiles.errors, []);
const normalize = p => path.resolve(p).replaceAll('\\', '/');
assert.deepEqual(previousFiles.fileNames.filter(p => !currentFiles.fileNames.includes(p)).map(normalize).sort((a, b) => a.localeCompare(b)), historical.map(normalize).sort((a, b) => a.localeCompare(b)));
for (const file of historical) {
  assert.equal(hash(file), prior.get(file).sha256);
  const replacement = file.replace('.ts', '-v2.ts');
  assert(currentFiles.fileNames.map(normalize).includes(normalize(replacement)));
  assert.equal(hash(replacement), prior.get(replacement).sha256);
}
const buildFile = 'scripts/engine/check-r17-independent-build.ts';
function invokeSource(text) {
  const file = ts.createSourceFile(buildFile, text, ts.ScriptTarget.Latest, true);
  const node = file.statements.find(s => ts.isVariableStatement(s) && s.declarationList.declarations.some(d => d.name.getText(file) === 'invoke'));
  assert(node);
  return ts.transpileModule(node.getText(file), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
}
function capture(source, extraEnvironment) {
  let captured;
  const context = { process: { env: { SystemRoot: 'C:\\Windows', WINDIR: 'C:\\Windows', ...extraEnvironment } },
    join: path.join, out: 'owned-output', files: [], assert, hashFile: () => 'owned-hash', writeFileSync() {},
    spawnSync(...args) { captured = args; return { status: 0, stdout: 'ok', stderr: '' }; },
    actor: { executable: 'owned-player.exe', cwd: 'owned-empty', preset: '2d' } };
  vm.runInNewContext(source + '\ninvoke(actor, "verify", ["--verify"]);', context);
  return JSON.parse(JSON.stringify(captured));
}
const oldInvoke = invokeSource(readFileSync(prior.get(buildFile).snapshot, 'utf8'));
const newInvoke = invokeSource(readFileSync(buildFile, 'utf8'));
for (const environment of [{}, { NODE_ENV: 'production', AIGAME_COMPUTE_SERVICE_DIRECTORY: 'unrelated', PATH: 'untrusted-parent-path' }]) {
  const actual = capture(newInvoke, environment);
  assert.deepEqual(actual, capture(oldInvoke, environment));
  assert.deepEqual(Object.keys(actual[2].env).sort(), ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'WINDIR'].sort());
}
const cpuFile = 'scripts/engine/diagnose-r17-proposal-worker-cpu.ts';
const pipeAssertion = "assert(child.stderr, 'CPU diagnostic requires the requested stderr pipe');\n";
assert.equal(readFileSync(cpuFile, 'utf8').replaceAll('\r\n', '\n').replace(pipeAssertion, ''), readFileSync(prior.get(cpuFile).snapshot, 'utf8').replaceAll('\r\n', '\n'));
assert.throws(() => vm.runInNewContext(pipeAssertion, { assert, child: { stderr: null } }), { code: 'ERR_ASSERTION' });
vm.runInNewContext(pipeAssertion, { assert, child: { stderr: {} } });
const testPath = 'artifacts/engine-functional/R17/P88-01-changeset-metadata/run-HoPDBE/result.json';
const test = read(testPath);
assert.equal(test.status, 'PASS'); assert.equal(test.cases.length, 9);
assert(test.cases.every(c => c.status === 'PASS'));
assert.deepEqual(test.failures, []); assert.deepEqual(test.skips, []); assert.deepEqual(test.changedInputs, []);
for (const [file, digest] of Object.entries({ ...test.hashes, ...test.artifactHashes })) assert.equal(hash(file), digest, file);
assert.equal(read(path.join(directory, 'typecheck-final.json')).exitCode, 0);
assert.notEqual(read(path.join(directory, 'typecheck.json')).exitCode, 0);
const lintBefore = read(path.join(directory, 'lint-before.json'));
const lintAfter = read(path.join(directory, 'lint-after.json'));
const lintRecorder = read(path.join(directory, 'lint-recorder.json'));
// Snapshot files are outside the TS project and their relative imports no longer
// resolve. Compare lint rules only; full tsc above checks the actual source graph.
const lintIdentities = lint => lint.diagnostics.filter(d => !/^typescript\(TS\d+\)$/.test(d.code)).map(d => {
  const file = normalize(prior.get(buildFile).snapshot) === normalize(d.filename) ? buildFile : normalize(prior.get(cpuFile).snapshot) === normalize(d.filename) ? cpuFile : d.filename;
  const bytes = readFileSync(d.filename);
  return JSON.stringify({ file, code: d.code, severity: d.severity, message: d.message, labels: d.labels.map(label => ({ label: label.label, text: bytes.subarray(label.span.offset, label.span.offset + label.span.length).toString('utf8') })) });
}).sort((a, b) => a.localeCompare(b));
assert.deepEqual(lintIdentities(lintAfter), lintIdentities(lintBefore));
assert.deepEqual(lintRecorder.diagnostics, []);
for (const file of ['lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json']) assert.equal(hash(file), prior.get(file).sha256);
const files = [process.argv[1], 'tsconfig.json', ...prior.keys(), testPath, ...['before.json', 'typecheck.json', 'typecheck.log', 'typecheck-final.json', 'typecheck-final.log', 'lint-before.json', 'lint-after.json', 'lint-recorder.json', 'lint-comparison-executions.json', 'lint.json', 'lint.log'].map(p => path.join(directory, p))];
const result = { identity: 'r17-active-checker-typecheck/1', status: 'PASS', removedHistoricalCheckers: historical, currentReplacementsChecked: true,
  sourceFilesChecked: currentFiles.fileNames.length, metadataCases: 9, skips: 0, nativeEnvironmentParityControls: 2, stderrPipeControls: 2,
  lint: { status: 'EXISTING_LINT_RULE_ERRORS_UNCHANGED', originalErrorCount: lintIdentities(lintBefore).length, newRecorder: 'PASS', introducedDiagnostics: 0, snapshotCompilerDiagnostics: 'Excluded only from relocated snapshot rule comparison; actual full-source tsc separately passed' },
  historicalEvidence: 'Original scripts, original seven-error receipt and first repair TS2352 failure preserved. No old PASS promoted to current acceptance.',
  typecheck: 'Whole current repository configuration; exactly two preserved superseded scripts excluded, both corrected v2 replacements included',
  hashes: Object.fromEntries([...new Set(files)].map(file => [file, hash(file)])), test: testPath, qualification: 'NOT_RUN', formalAdmission: false };
const destination = path.join(directory, 'record.json'); writeFileSync(destination, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ record: destination, ...result, hashes: Object.keys(result.hashes).length }));
