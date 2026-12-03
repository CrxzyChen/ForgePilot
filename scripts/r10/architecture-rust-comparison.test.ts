import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compareRustReports } from './architecture-rust-comparison.ts';

function run(pkg: string, rows: [string, string][]) {
  const cases = rows.map(([name, status]) => ({ target: 'engine', name, status }));
  return {
    command: ['cargo', 'test', '-p', pkg],
    exit: cases.some(item => item.status === 'FAILED') ? 101 : 0,
    cases,
    summaries: [{
      passed: cases.filter(item => item.status === 'ok').length,
      failed: cases.filter(item => item.status === 'FAILED').length,
      ignored: cases.filter(item => item.status.startsWith('ignored')).length,
      filtered: 0,
    }],
  };
}

function report(...runs: ReturnType<typeof run>[]) {
  const failed = runs.some(item => item.summaries.some(summary => summary.failed));
  return { identity: 'r10-architecture/1', status: failed ? 'FAIL' : 'PASS',
    changedInputs: [], baselineCoverage: [{ status: 'PASS' }], runs };
}

void test('aligns Cargo commands across reordering and counts repeated observations', () => {
  const first = run('one', [['same', 'ok'], ['same', 'ok']]);
  const second = run('two', [['same', 'ignored, GPU']]);
  const extra = run('one', [['new', 'ok'], ['same', 'ok'], ['same', 'ok']]);
  const emptyBuild = { command: ['cargo', 'build'], exit: 0, cases: [], summaries: [] };
  const result = compareRustReports(report(first, second, emptyBuild), report(emptyBuild, second, extra));
  assert.equal(result.originalCasesPreserved, true);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.before, { status: 'PASS', total: 3, passed: 2, failed: 0, ignored: 1 });
  assert.deepEqual(result.added, [{ command: first.command, name: 'new', status: 'ok', count: 1 }]);
  assert.deepEqual(result, compareRustReports(report(second, first), report(extra, second)));
});

void test('equal totals cannot conceal lost duplicates or cases moved between targets', () => {
  const before = report(run('one', [['same', 'ok'], ['same', 'ok'], ['same', 'ok']]));
  const other = run('two', [['same', 'ok'], ['same', 'ok']]);
  const after = report(run('one', [['same', 'ok']]), other);
  const result = compareRustReports(before, after);
  assert.equal(result.before.total, result.after.total);
  assert.equal(result.originalCasesPreserved, false);
  assert.deepEqual(result.missing, [{ command: before.runs[0]!.command, name: 'same', status: 'ok', count: 2 }]);
  assert.deepEqual(result.added, [{ command: other.command, name: 'same', status: 'ok', count: 2 }]);
});

void test('retains failures, repairs and full ignored reasons as distinct observations', () => {
  const before = report(run('one', [['retained', 'FAILED'], ['fixed', 'FAILED'], ['device', 'ignored, GPU']]));
  const after = report(run('one', [['retained', 'FAILED'], ['fixed', 'ok'], ['device', 'ignored, audio']]));
  const result = compareRustReports(before, after);
  assert.equal(result.after.failed, 1);
  assert.deepEqual(result.missing.map(x => [x.name, x.status]), [['device', 'ignored, GPU'], ['fixed', 'FAILED']]);
  assert.deepEqual(result.added.map(x => [x.name, x.status]), [['device', 'ignored, audio'], ['fixed', 'ok']]);
});

void test('rejects empty evidence, unknown formats and inconsistent libtest counts', () => {
  const valid = report(run('one', [['case', 'ok']]));
  const corrupt = structuredClone(valid);
  corrupt.runs[0]!.cases[0]!.status = 'ignored';
  assert.throws(() => compareRustReports(valid, corrupt), /after: runs\[0\].*libtest/);
  assert.throws(() => compareRustReports(valid, report()), /no test cases/);
  assert.throws(() => compareRustReports({ ...valid, identity: 'other' }, valid), /before: expected/);
  assert.throws(() => compareRustReports(valid, report(run('one', [['case', 'unknown']]))), /invalid status/);
});

void test('comparison CLI reports additions, failed candidates, losses and invalid input separately', t => {
  const dir = mkdtempSync(join(tmpdir(), 'rust-comparison-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cli = fileURLToPath(new URL('../check-r10-architecture-rust-regression.ts', import.meta.url));
  const base = report(run('one', [['case', 'ok']]));
  writeFileSync(join(dir, 'before.json'), JSON.stringify(base));
  const invoke = (after: unknown) => {
    writeFileSync(join(dir, 'after.json'), JSON.stringify(after));
    return spawnSync(process.execPath, [cli, '--compare', 'before.json', 'after.json'], { cwd: dir, encoding: 'utf8' });
  };
  const unchanged = invoke(base);
  assert.equal(unchanged.status, 0, unchanged.stderr);
  const { inputs } = JSON.parse(unchanged.stdout);
  assert.match(inputs.beforeSha256, /^[0-9a-f]{64}$/);
  assert.equal(inputs.beforeSha256, inputs.afterSha256);
  const failed = invoke(report(run('one', [['case', 'ok'], ['new', 'FAILED']])));
  assert.equal(failed.status, 1, failed.stderr);
  assert.equal(JSON.parse(failed.stdout).originalCasesPreserved, true);
  const lost = invoke(report(run('one', [['replacement', 'ok']])));
  assert.equal(lost.status, 1);
  assert.equal(JSON.parse(lost.stdout).originalCasesPreserved, false);
  assert.equal(invoke({}).status, 2);
});

void test('rejects a PASS contradicted by the evidence in either report', () => {
  const successful = run('one', [['case', 'ok']]);
  const valid = report(successful);
  const inconsistent = [
    { ...valid, changedInputs: [['src/lib.rs', 'old-hash']] },
    { ...valid, baselineCoverage: [{ status: 'FAIL' }] },
    { ...valid, runs: [{ ...successful, exit: 101 }] },
    { ...valid, runs: [{ ...successful, exit: null, error: 'timed out' }] },
    { ...valid, runs: [{ ...successful, error: 'process error' }] },
    { ...valid, runs: [{ ...successful, summaries: [{ ...successful.summaries[0]!, filtered: 1 }] }] },
  ];
  for (const invalid of inconsistent) {
    assert.throws(() => compareRustReports(valid, invalid), /after: .*PASS/);
    assert.throws(() => compareRustReports(invalid, valid), /before: .*PASS/);
  }
});

void test('lists every missing observation when Cargo fails before running any test', () => {
  const original = run('one', [['case', 'ok'], ['case', 'ok']]);
  const valid = report(original);
  const aborted = { ...valid, status: 'FAIL', runs: [{ ...original, cases: [], summaries: [], exit: 101 }] };
  const result = compareRustReports(valid, aborted);
  assert.deepEqual(result.after, { status: 'FAIL', total: 0, passed: 0, failed: 0, ignored: 0 });
  assert.equal(result.originalCasesPreserved, false);
  assert.deepEqual(result.missing, [{ command: original.command, name: 'case', status: 'ok', count: 2 }]);
  assert.throws(() => compareRustReports(aborted, valid), /before: report contains no test cases/);
  assert.throws(() => compareRustReports(valid, { ...aborted, runs: [] }), /after: report contains no test cases/);
});
