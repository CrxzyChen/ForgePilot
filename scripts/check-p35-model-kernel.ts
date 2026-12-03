import { evidenceRun } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { cpus, totalmem } from 'node:os';
import { captureReleaseSource, assertReleaseSourceUnchanged } from './release-source-provenance.mjs';

const root = resolve('.');
const source = captureReleaseSource(root);
mkdirSync(join(root, 'artifacts'), { recursive: true });
const evidence = evidenceRun('p35-model-kernel');
const cases = [
  { file: 'check-p35-model-document.ts', args: [] },
  { file: 'check-p35-model-geometry.ts', args: [] },
  { file: 'check-p35-workspace-lock.ts', args: [] },
  { file: 'check-p35-history-recovery.ts', args: [] },
  { file: 'check-p35-model-authoring.ts', args: [] },
  { file: 'check-p35-model-worker.ts', args: [] },
  { file: 'check-p35-model-jobs.ts', args: [] },
  { file: 'check-p35-model-authoring.ts', args: ['--bundled'] },
  { file: 'check-p35-model-worker.ts', args: ['--bundled'] },
];
const results = [];
for (const [index, test] of cases.entries()) {
  const began = performance.now();
  const run = spawnSync(
    process.execPath,
    [join(root, 'scripts', test.file), ...test.args],
    {
      cwd: root,
      windowsHide: true,
      encoding: 'utf8',
      timeout: 90000,
    },
  );
  const log = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
  const logName = `${index + 1}-${test.file.replace('.ts', '')}.log`;
  writeFileSync(join(evidence, logName), log);
  assert.equal(run.status, 0, `${test.file}: ${run.error?.message ?? log}`);
  const reports = (run.stdout ?? '')
    .split(/\r?\n/u)
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line));
  assert(
    reports.length && reports.every((report) => report.result === 'passed'),
    `${test.file}: missing result`,
  );
  results.push({
    ...test,
    durationMs: Math.round(performance.now() - began),
    log: logName,
    reports,
  });
  console.log(`[P35] ${test.file} ${test.args.join(' ')} passed`);
}
assertReleaseSourceUnchanged(source, captureReleaseSource(root));
const report = {
  gate: 'P35 model kernel',
  source: source.source,
  machine: {
    platform: process.platform,
    architecture: process.arch,
    node: process.version,
    cpu: cpus()[0]?.model,
    logicalProcessors: cpus().length,
    memoryBytes: totalmem(),
  },
  results,
  evidence,
  excludes: [
    'P36 native editor',
    'P37 resource/import/runtime publication',
    'P38 Copilot integration acceptance',
    'P39 independent game',
    'P40 delivery acceptance',
  ],
  result: 'passed',
};
writeFileSync(join(evidence, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
