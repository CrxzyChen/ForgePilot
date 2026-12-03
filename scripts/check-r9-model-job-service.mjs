import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const output = mkdtempSync(resolve('artifacts/r9-model-job-service-'));
const command = ['node', 'scripts/check-p35-model-jobs.ts'];
const run = spawnSync(process.execPath, command.slice(1), {
  encoding: 'utf8',
  windowsHide: true,
  timeout: 60000,
  env: {
    ...process.env,
    AIGAME_COMPUTE_SERVICE_DIRECTORY: join(output, 'private-service'),
  },
});
writeFileSync(join(output, 'check.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
const assertions = JSON.parse(run.stdout.trim());
assert.equal(assertions.result, 'passed');
const paths = [
  'studio/workspace/compute-client.ts',
  'studio/model/model-scheduled-build.ts',
  'studio/model/model-build-jobs.ts',
  'studio/model/model-build-executor.ts',
  'studio/tasks/coordinator.ts',
  'studio/tasks/client.ts',
  'studio/tasks/transport.ts',
  'scripts/check-p35-model-jobs.ts',
  'scripts/check-r9-model-job-service.mjs',
];
const sources = Object.fromEntries(
  paths.map((path) => [
    path,
    createHash('sha256').update(readFileSync(path)).digest('hex'),
  ]),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      acceptanceId: 'P56-01',
      scope:
        'existing ModelBuildJobs application path now uses shared computation service; remaining three chains pending',
      command,
      exitCode: run.status,
      assertions,
      sources,
      environment: { node: process.version, platform: process.platform },
      log: join(output, 'check.log'),
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, output }, null, 2));
