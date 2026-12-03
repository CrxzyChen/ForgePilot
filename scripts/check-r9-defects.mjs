import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const mode = process.argv[2] ?? '--verify';
assert(['--baseline', '--verify'].includes(mode), 'Use --baseline or --verify');
mkdirSync('artifacts', { recursive: true });
const output = mkdtempSync(resolve('artifacts/r9-defects-'));
const fixtures = [
  'scripts/r9/integrity-fixture.mjs',
  'scripts/r9/asset-concurrency-fixture.mjs',
];
const sourcePaths = [
  ...fixtures,
  'scripts/check-r9-defects.mjs',
  'studio/workspace/studio-command-registry.ts',
  'studio/workspace/changesets/index.ts',
  'studio/workspace/asset-jobs/index.ts',
];
const sources = Object.fromEntries(
  sourcePaths.map((path) => [
    path,
    createHash('sha256').update(readFileSync(path)).digest('hex'),
  ]),
);
const runs = fixtures.map((file) => {
  const result = spawnSync(process.execPath, [file], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
  });
  writeFileSync(
    join(output, `${file.split('/').at(-1)}.log`),
    result.stdout + result.stderr,
  );
  let report;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    /* Infrastructure failure stays distinct. */
  }
  return {
    file,
    exitCode: result.status,
    error: result.error?.message,
    report,
  };
});
const checks = runs.flatMap((run) => run.report?.checks ?? []);
const expectedIds = ['I01', 'I02', 'I03', 'I04', 'A01'];
const infrastructurePassed =
  runs.every((run) => run.exitCode === 0) &&
  JSON.stringify(checks.map((check) => check.id)) ===
    JSON.stringify(expectedIds);
const observations = runs[0].report?.results ?? [];
const asset = runs[1].report;
const byId = Object.fromEntries(observations.map((item) => [item.id, item]));
const baselineReproduced =
  infrastructurePassed &&
  byId.I01?.error === null &&
  byId.I01?.after === 'initial' &&
  byId.I02?.error === null &&
  byId.I02?.status === 'applied' &&
  byId.I02?.target === 'approved-A' &&
  byId.I02?.dependency === 'dependency-v2' &&
  byId.I03?.error === 'CHANGESET_APPLY_DIVERGED' &&
  byId.I03?.after === 'approved-A' &&
  byId.I04?.childExit === 77 &&
  byId.I04?.status === 'approved' &&
  byId.I04?.after === 'approved-A' &&
  byId.I04?.retry === 'CHANGESET_BASE_CHANGED' &&
  byId.I04?.rollback === 'CHANGESET_NOT_ROLLBACKABLE' &&
  asset?.providerCalls === 2 &&
  JSON.stringify(asset?.cancelledSignals) === '[false,true]';
const passed =
  mode === '--baseline'
    ? baselineReproduced
    : infrastructurePassed && checks.every((check) => check.passed === true);
const report = {
  schemaVersion: '1.0.0',
  acceptanceId: 'P53-01',
  mode,
  meaning:
    mode === '--baseline'
      ? 'PASS only proves all five known defects reproduced; no repair accepted'
      : 'PASS requires all five desired behaviors',
  passed,
  infrastructurePassed,
  baselineReproduced,
  time: new Date().toISOString(),
  environment: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
  },
  sources,
  runs,
  checks,
};
writeFileSync(join(output, 'result.json'), JSON.stringify(report, null, 2));
console.log(
  JSON.stringify(
    { output, mode, passed, infrastructurePassed, checks },
    null,
    2,
  ),
);
process.exitCode = passed ? 0 : 1;
