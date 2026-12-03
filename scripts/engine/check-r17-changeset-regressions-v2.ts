import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { runEngineGate, readJson, hashFile } from './evidence.ts';

const base = resolve('artifacts/engine-functional/r17-changeset-regressions'); mkdirSync(base, { recursive: true }); const out = mkdtempSync(join(base, 'run-'));
const scripts = ['scripts/check-p32-changeset-isolation.ts', 'scripts/check-r9-changeset-recovery.mjs'];
const dependencies = await build({ entryPoints: scripts, bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const artifacts: string[] = [];
const domainPath = process.argv[2];
assert(domainPath, 'Provide the actual current original domain result');
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'P88-01-changeset-regressions', 'ORIGINAL_UNMODIFIED_TRANSACTION_AUTHORITY_ISOLATION_AND_CRASH_RECOVERY', [
  { id: 'original-five-command-authority-and-reviewed-inverse', run() {
    const result = readJson<Record<string, unknown>>(domainPath);
    assert.equal(result.passed, true); assert.equal(result.commands, 5);
    for (const [path, hash] of Object.entries(result.sources as Record<string, string>)) assert.equal(hashFile(path), hash, path);
    for (const key of ['invalidInputRejected', 'nativeAuthorityRequired', 'nativeApplyRejectsBeforeReview', 'productionBrokerApplyVerified', 'revisionGuardPreserved', 'previewBeforeWrites', 'fullAndSummarySeparated', 'duplicateApplyRejectedWithoutNewTransaction', 'inverseApplied', 'asyncPublicProposals', 'abortedInverseDoesNotPersist', 'staleInverseDoesNotPersist', 'linksOnlyOnCreation']) assert.equal(result[key], true, key);
    return { originalCommands: 5, originalAssertionsUnmodified: true, receipt: domainPath };
  } },
  ...scripts.map((script, index) => ({ id: index === 0 ? 'original-isolation-conflict-and-restart-rollback' : 'original-eight-crash-recovery-boundaries', run() {
    const child = spawnSync(process.execPath, [resolve(script)], { cwd: process.cwd(), env: { ...process.env, AIGAME_COMPUTE_SERVICE_DIRECTORY: join(out, `owned-service-${index}`) }, encoding: 'utf8', windowsHide: true, timeout: 180000, maxBuffer: 2 * 1024 * 1024 });
    const stdout = join(out, `${index}-stdout.txt`), stderr = join(out, `${index}-stderr.txt`);
    writeFileSync(stdout, child.stdout ?? ''); writeFileSync(stderr, `${child.stderr ?? ''}${child.error ?? ''}`); artifacts.push(stdout, stderr);
    assert.equal(child.status, 0, `${child.stderr}\n${child.stdout}`);
    const result = JSON.parse(child.stdout!);
    if (index === 0) {
      assert.equal(result.result, 'passed');
      for (const key of ['duplicateApplyRejected', 'unrelatedHumanEditPreserved', 'sameFileHumanEditProtectedBeforeMutation', 'restartRollbackUsesStoredBytes', 'atomicVersionBoundRejection']) assert.equal(result[key], true, key);
      return { originalAssertionsUnmodified: true, ...result };
    }
    const receipt = join(result.output, 'result.json'); artifacts.push(receipt);
    assert.equal(result.passed, true); assert.equal(result.checks.length, 8);
    for (const action of ['apply', 'rollback']) for (const boundary of ['first-file', 'applied-journal', 'receipt', 'after-commit']) assert.equal(result.checks.filter((c: { action: string; boundary: string; passed: boolean }) => c.action === action && c.boundary === boundary && c.passed).length, 1);
    return { originalAssertionsUnmodified: true, recoveryCases: 8, checks: result.checks, receipt };
  } })),
], [process.argv[1]!, domainPath, 'docs/design/R17-CHANGESET-ADMISSION-CONTRACT-v1.json', ...Object.keys(dependencies.metafile!.inputs), ...['kernelctl.exe', 'game-runtime.exe', 'ai-game-player.exe', 'studio-compute-guard.exe'].map(name => resolve('target/debug', name))], () => artifacts);
