import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';

const base = resolve(process.argv[2]);
const output = mkdtempSync(join(base, 'verification-'));
const sha = p => createHash('sha256').update(readFileSync(p)).digest('hex');
const methodPath = join(base, 'method.json');
const method = JSON.parse(readFileSync(methodPath, 'utf8'));
const original = readFileSync(method.original, 'utf8').replaceAll('\r\n', '\n');
const generated = readFileSync(method.collector, 'utf8').replaceAll('\r\n', '\n');
assert.equal(sha(method.original), method.originalSha256);
assert.equal(sha(method.collector), method.collectorSha256);
for (const [p, h] of Object.entries(method.helpers)) assert.equal(sha(p), h);
let replay = original;
for (const patch of method.patches) {
  assert.equal(replay.split(patch.before).length - 1, patch.count);
  replay = replay.replaceAll(patch.before, patch.after);
}
assert.equal(replay, generated);
function bodies(text) {
  const start = text.indexOf('  runs.map(({ id, path, mode }) => ({');
  const end = text.indexOf('  [\n    process.argv[1]!,', start);
  assert(start > 0 && end > start);
  return text.slice(start, end).replace('binding.executable', 'resolve("target/debug/ai-game-player.exe")');
}
assert.equal(bodies(generated), bodies(original));
for (const [before, after] of [['assert.equal(report.cases.length, loopback ? 6 : 5)', 'assert.equal(report.cases.length, 0)'], ['assert.deepEqual(report.failures, [])', 'assert(Array.isArray(report.failures))']]) {
  assert(generated.includes(before));
  assert.throws(() => assert.equal(bodies(generated.replace(before, after)), bodies(original)));
}
const config = ts.readConfigFile('tsconfig.json', p => ts.sys.readFile(p));
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd());
const roots = [method.collector];
const program = ts.createProgram(roots, { ...parsed.options, incremental: false, composite: false, noEmit: true });
const diagnostics = ts.getPreEmitDiagnostics(program);
const typePath = join(output, 'types.txt');
writeFileSync(typePath, ts.formatDiagnostics(diagnostics, { getCanonicalFileName: f => f, getCurrentDirectory: () => process.cwd(), getNewLine: () => '\n' }));
const configPath = join(base, 'tsconfig.json');
writeFileSync(configPath, JSON.stringify({ extends: resolve('tsconfig.json'), include: [], exclude: [], files: roots }));
const lint = spawnSync(process.execPath, [resolve('node_modules/oxlint/bin/oxlint'), '--no-ignore', '--tsconfig', configPath, ...roots, process.argv[1]], { windowsHide: true, encoding: 'utf8' });
const lintPath = join(output, 'lint.txt');
writeFileSync(lintPath, `${lint.stdout ?? ''}${lint.stderr ?? ''}${lint.error ?? ''}`);
const inputs = [methodPath, method.original, method.collector, 'scripts/engine/prepare-r16-current-player-loopback.py', ...Object.keys(method.helpers), process.argv[1], 'package-lock.json', 'tsconfig.json', ...program.getSourceFiles().map(f => f.fileName)];
const result = { status: diagnostics.length === 0 && lint.status === 0 ? 'PASS' : 'FAIL', originalCaseAssertionsUnchanged: true, originalHelpersUnchanged: true, rejectedAssertionCorruptions: 2, diagnostics: diagnostics.length, lintExitCode: lint.status, hashes: Object.fromEntries(inputs.map(p => [p, sha(p)])), artifactHashes: Object.fromEntries([typePath, lintPath, configPath].map(p => [p, sha(p)])), qualification: 'NOT_RUN', formalAdmission: false };
writeFileSync(join(output, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ output, status: result.status, diagnostics: diagnostics.length, lintExitCode: lint.status }));
if (result.status !== 'PASS') process.exitCode = 1;
