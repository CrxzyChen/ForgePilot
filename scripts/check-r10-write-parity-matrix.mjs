import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { resolve, join, relative, isAbsolute } from 'node:path';

const planPath = 'docs/testing/R10-WRITE-PARITY-MATRIX-v1.json';
const plan = JSON.parse(readFileSync(planPath, 'utf8'));
const base = resolve('artifacts/r10-write-parity-matrix-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const hash = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const sourceHashes = Object.fromEntries(
  [planPath, 'scripts/check-r10-write-parity-matrix.mjs'].map((p) => [
    p,
    hash(p),
  ]),
);
const rows = [];
const verifyInputs = (report) => {
  assert.equal(report.correctness, 'PASS');
  assert.equal(report.hashesVerified, true);
  assert.equal(report.qualification, 'NOT_RUN');
  assert(Object.keys(report.hashes).length > 0);
  for (const [p, expected] of Object.entries(report.hashes))
    assert.equal(hash(p), expected, `Changed evidence input: ${p}`);
};
let status = 'FAIL';
let error;
try {
  for (const row of plan.rows) {
    console.log(`Write parity matrix: ${row.id}`);
    const child = spawnSync(process.execPath, [row.script, ...row.args], {
      cwd: resolve('.'),
      encoding: 'utf8',
      windowsHide: true,
      timeout: 120000,
      maxBuffer: 8 * 1024 * 1024,
    });
    writeFileSync(
      join(output, `${row.id}.log`),
      (child.stdout ?? '') + '\n' + (child.stderr ?? ''),
    );
    const receipt = {
      ...row,
      status: 'FAIL',
      exitCode: child.status,
      report: null,
      reportHash: null,
    };
    rows.push(receipt);
    assert.equal(child.error, undefined);
    assert.equal(child.status, 0, child.stderr);
    const line = child.stdout
      .trim()
      .split(/\r?\n/)
      .findLast(
        (line) => line.startsWith('PASS ') && line.includes('artifacts'),
      );
    assert(line, 'Missing producer report directory');
    const directory = line.match(/[A-Za-z]:[\\/].*$/)?.[0];
    assert(directory, 'Expected Windows producer output');
    const local = relative(resolve('artifacts'), resolve(directory));
    assert(
      !isAbsolute(local) &&
        local !== '..' &&
        !local.startsWith('..\\') &&
        !local.startsWith('../'),
    );
    receipt.report = join(directory, 'result.json');
    const report = JSON.parse(readFileSync(receipt.report, 'utf8'));
    verifyInputs(report);
    receipt.reportHash = hash(receipt.report);
    receipt.inputCount = Object.keys(report.hashes).length;
    receipt.status = 'SLICE_PASS';
  }
  for (const row of rows) {
    assert.equal(hash(row.report), row.reportHash);
    verifyInputs(JSON.parse(readFileSync(row.report, 'utf8')));
  }
  for (const [p, expected] of Object.entries(sourceHashes))
    assert.equal(hash(p), expected);
  status = 'SELECTED_SLICES_PASS';
} catch (cause) {
  error = String(cause);
} finally {
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        version: plan.version,
        status,
        qualification: 'NOT_RUN',
        acceptance: 'IN_PROGRESS',
        rows,
        sourceHashes,
        error,
        gaps: [
          'Installed test execution remains NOT_IMPLEMENTED in bundled-runtime references',
          'This matrix covers named authoring slices, not every SDK/engine operation or autonomous AI journey',
        ],
      },
      null,
      2,
    ),
  );
}
console.log(JSON.stringify({ status, output, error }));
process.exitCode = status === 'SELECTED_SLICES_PASS' ? 0 : 1;
