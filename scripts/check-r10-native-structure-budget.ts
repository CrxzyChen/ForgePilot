import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const base = resolve('artifacts/r10-native-structure-budget-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const files = [
  ...new Set([
    ...nativeRuntimeEvidenceSources(),
    'docs/testing/R10-NATIVE-STRUCTURE-BUDGET-v1.json',
    'scripts/check-r10-native-structure-budget.ts',
  ]),
].sort();
const fingerprint = () =>
  Object.fromEntries(
    files.map((file) => [
      file,
      createHash('sha256').update(readFileSync(file)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
let work: unknown = null;
let status = 'FAIL';
let failure: string | null = null;
try {
  const run = spawnSync(
    'cargo',
    [
      'test',
      '--locked',
      '-p',
      'ai-game-runtime',
      '--lib',
      'structure_budget',
      '--',
      '--nocapture',
    ],
    {
      encoding: 'utf8',
      env: { ...process.env, NODE_ENV: 'test' },
      timeout: 180_000,
    },
  );
  const log = `${run.stdout ?? ''}${run.stderr ?? ''}`;
  writeFileSync(join(output, 'test.log'), log);
  assert.equal(run.error, undefined);
  assert.equal(run.status, 0, log);
  assert.match(log, /6 passed; 0 failed/u);
  const match = /STRUCTURE_WORK (\{[^\r\n]+\})/u.exec(log);
  assert.ok(match);
  work = JSON.parse(match[1]);
  assert.deepEqual(work, {
    spawnBudgetVisits: 640,
    spawnConflictVisits: 0,
    destroyBudgetVisits: 640,
    destroyConflictVisits: 0,
    destroyConflictLookups: 256,
    commitBudgetVisits: 0,
  });
  assert.deepEqual(fingerprint(), hashes);
  status = 'PASS';
} catch (error) {
  failure = String(error);
  process.exitCode = 1;
} finally {
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        correctness: status,
        qualification: 'NOT_RUN',
        work,
        hashes,
        hashesVerified: status === 'PASS',
        error: failure,
        scope:
          'Structural admission work and transaction semantics; representative sessions and physical lifecycle are separate reports.',
      },
      null,
      2,
    ),
  );
  console.log(status, 'native structural admission', output, failure ?? '');
}
