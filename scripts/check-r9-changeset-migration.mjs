import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const output = mkdtempSync(resolve('artifacts/r9-changeset-migration-'));
const checks = [
  'check-r9-preview-process.mjs',
  'check-r9-changeset-preview.mjs',
  'check-r9-changeset-domain.mjs',
  'check-r9-asset-selection.mjs',
  'check-r9-defects.mjs',
  'check-r9-changeset-baseline.mjs',
  'check-r9-compensation.mjs',
  'check-r9-changeset-recovery.mjs',
];
const results = [];
for (const check of checks) {
  const start = performance.now();
  const run = spawnSync(process.execPath, [`scripts/${check}`], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 180000,
    env: {
      ...process.env,
      AIGAME_COMPUTE_SERVICE_DIRECTORY: join(output, 'private-service'),
    },
  });
  writeFileSync(join(output, `${check}.log`), run.stdout + run.stderr);
  results.push({
    check,
    exitCode: run.status,
    durationMs: performance.now() - start,
    error: run.error?.message,
  });
  writeFileSync(
    join(output, 'progress.json'),
    JSON.stringify(results, null, 2),
  );
  assert.equal(run.status, 0, `${check}: ${run.stdout}${run.stderr}`);
  console.log(`PASS ${check}`);
}
const paths = [
  'studio/workspace/changesets/index.ts',
  'studio/workspace/changesets/preview-task.ts',
  'studio/workspace/changesets/preview-protocol.ts',
  'studio/workspace/changesets/preview-worker.ts',
  'studio/workspace/changesets/preview-executor.ts',
  'studio/runtime-host/adapters/preview-process.ts',
  'studio/workspace/studio-command-registry.ts',
  'studio/model/model-import-preview-executor.ts',
  'studio/model/model-import-preview-worker.ts',
  'studio/workspace/asset-jobs/index.ts',
  ...checks.map((c) => `scripts/${c}`),
  'scripts/check-r9-changeset-migration.mjs',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      acceptanceId: 'P56-03',
      scope:
        'Current ChangeSet Worker ownership, asynchronous proposals, cancellation, review and fixed transaction regressions',
      checks: results,
      sources: Object.fromEntries(
        paths.map((p) => [
          p,
          createHash('sha256').update(readFileSync(p)).digest('hex'),
        ]),
      ),
      environment: { node: process.version, platform: process.platform },
      command: ['node', 'scripts/check-r9-changeset-migration.mjs'],
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, output }));
