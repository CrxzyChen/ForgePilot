import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { assessEnvironment, type EnvironmentSample } from './r10/performance-environment.ts';
import { PerformanceEnvironmentSampler } from './r10/performance-environment-sampler.ts';

const descriptorPath = 'docs/testing/R10-PERFORMANCE-PREFLIGHT-v1.json';
const descriptor = JSON.parse(readFileSync(descriptorPath, 'utf8'));
const profile = JSON.parse(readFileSync(descriptor.profile, 'utf8'));
const files = [
  descriptorPath,
  descriptor.profile,
  'scripts/measure-r10-performance-preflight.ts',
  'scripts/r10/performance-environment.ts',
  'scripts/r10/performance-environment-sampler.ts',
  'scripts/r10/read-performance-environment.ps1',
];
const hashes = () =>
  Object.fromEntries(
    files.map((file) => [
      file,
      createHash('sha256').update(readFileSync(file)).digest('hex'),
    ]),
  );
const sourceHashes = hashes();
const base = resolve('artifacts/r10-performance-preflight-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const samples: EnvironmentSample[] = [];
const intervals: ReturnType<typeof assessEnvironment>[] = [];
const ids = [process.pid];
const threshold = profile.execution.noise.maxUnattributedCpuPercent;
const sampler = new PerformanceEnvironmentSampler();
let status = 'ERROR';
let error: string | undefined;
let aggregate: ReturnType<typeof assessEnvironment> | undefined;
let hashesVerified = false;
try {
  if (descriptor.windows !== 20 || descriptor.intervalMs !== 1000)
    throw Error('Unsupported preflight revision');
  samples.push(await sampler.sample(ids));
  for (let i = 0; i < descriptor.windows; i++) {
    await delay(descriptor.intervalMs);
    samples.push(await sampler.sample(ids));
    intervals.push(
      assessEnvironment(samples[i]!, samples[i + 1]!, ids, threshold),
    );
  }
  aggregate = assessEnvironment(samples[0]!, samples.at(-1)!, ids, threshold);
  hashesVerified = JSON.stringify(sourceHashes) === JSON.stringify(hashes());
  if (!hashesVerified) throw Error('Preflight source identity changed');
  status =
    aggregate.status === 'PASS' &&
    intervals.every((row) => row.status === 'PASS')
      ? 'READY_FOR_MEASUREMENT'
      : 'INVALID_ENVIRONMENT';
} catch (cause) {
  error = cause instanceof Error ? cause.message : String(cause);
} finally {
  sampler.close();
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        revision: descriptor.revision,
        status,
        qualification: 'NOT_RUN',
        scope:
          'Observed idle environment only; not a benchmark or subsequent-run qualification',
        recordedAt: new Date().toISOString(),
        host: {
          platform: process.platform,
          node: process.version,
          pid: process.pid,
        },
        threshold,
        expectedWindows: descriptor.windows,
        invalidWindows: intervals.filter((row) => row.status !== 'PASS').length,
        samples,
        intervals,
        aggregate,
        sourceHashes,
        hashesVerified,
        error,
      },
      null,
      2,
    ),
  );
}
console.log(
  JSON.stringify({ status, output, windows: intervals.length, error }),
);
process.exitCode =
  status === 'ERROR' ? 1 : status === 'INVALID_ENVIRONMENT' ? 2 : 0;
