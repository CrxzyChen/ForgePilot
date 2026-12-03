import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';

const base = resolve(process.argv[2]);
const output = mkdtempSync(join(base, 'verification-'));
const read = p => JSON.parse(readFileSync(p, 'utf8'));
const sha = p => createHash('sha256').update(readFileSync(p)).digest('hex');
const method = read(join(base, 'method.json'));
const original = readFileSync(method.original, 'utf8');
const generated = readFileSync(method.collector, 'utf8');
assert.equal(sha(method.original), method.originalSha256);
assert.equal(sha(method.collector), method.collectorSha256);
let replay = original;
for (const patch of method.patches) {
  assert.equal(replay.split(patch.before).length - 1, patch.count);
  replay = replay.replaceAll(patch.before, patch.after);
}
assert.equal(replay, generated);
function bodies(text) {
  const start = text.indexOf("        id: 'ordinary-source-worker-sdk32voice-publication'");
  const end = text.lastIndexOf('    inputs,');
  assert(start > 0 && end > start);
  return text.slice(start, end);
}
assert.equal(bodies(generated), bodies(original));
// The method verifier must reject both removed and weakened original assertions.
for (const altered of [generated.replace("assert.equal(state().tick, 3);", "assert.equal(state().tick, 2);"), generated.replace("assert.equal(state().nativeAudioSnapshot, undefined);", "assert.notEqual(state().nativeAudioSnapshot, undefined);")]) {
  assert.notEqual(altered, generated);
  assert.throws(() => assert.equal(bodies(altered), bodies(original)));
}
assert.equal(generated.slice(generated.lastIndexOf('} finally {')), original.slice(original.lastIndexOf('} finally {')));
const roots = ['scripts/engine/prepare-r16-current-studio-audio.ts', method.collector];
const config = ts.readConfigFile('tsconfig.json', ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd());
const program = ts.createProgram(roots, { ...parsed.options, incremental: false, composite: false, noEmit: true });
const diagnostics = ts.getPreEmitDiagnostics(program);
const diagnosticPath = join(output, 'current-types.txt'), lintPath = join(output, 'current-lint.txt');
writeFileSync(diagnosticPath, ts.formatDiagnostics(diagnostics, { getCanonicalFileName: f => f, getCurrentDirectory: () => process.cwd(), getNewLine: () => '\n' }));
const configPath = join(base, 'tsconfig.json');
writeFileSync(configPath, JSON.stringify({ extends: resolve('tsconfig.json'), include: [], exclude: [], files: roots.map(p => resolve(p)) }));
const lint = spawnSync(process.execPath, [resolve('node_modules/oxlint/bin/oxlint'), '--no-ignore', '--tsconfig', configPath, ...roots], { windowsHide: true, encoding: 'utf8' });
writeFileSync(lintPath, `${lint.stdout ?? ''}${lint.stderr ?? ''}${lint.error ?? ''}`);
const sources = [...new Set([process.argv[1], ...roots, method.original, join(base, 'method.json'), 'tsconfig.json', 'package-lock.json', process.execPath, 'node_modules/typescript/lib/typescript.js', ...program.getSourceFiles().map(f => f.fileName)])];
const result = { identity: 'r16-current-studio-audio-method-verification/1', status: diagnostics.length === 0 && lint.status === 0 ? 'PASS' : 'FAIL', originalCaseBodiesByteIdentical: true, originalCleanupUnchanged: true, rejectedAssertionCorruptions: 2, diagnostics: diagnostics.length, lintExitCode: lint.status, hashes: Object.fromEntries(sources.map(p => [p, sha(p)])), artifactHashes: Object.fromEntries([diagnosticPath, lintPath, configPath].map(p => [p, sha(p)])), qualification: 'NOT_RUN', formalAdmission: false };
writeFileSync(join(output, 'method-verification.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ result: join(output, 'method-verification.json'), status: result.status, diagnostics: diagnostics.length, lintExitCode: lint.status, originalCasesUnchanged: true }));
if (result.status !== 'PASS') process.exitCode = 1;
