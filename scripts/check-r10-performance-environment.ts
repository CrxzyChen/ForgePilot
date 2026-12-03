import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { assessEnvironment, type EnvironmentSample } from './r10/performance-environment.ts';
import { PerformanceEnvironmentSampler } from './r10/performance-environment-sampler.ts';
const baseline: EnvironmentSample = {
  logicalProcessors: 2,
  elapsedMs: 0,
  acLineStatus: 1,
  idleTicks: '1000',
  kernelTicks: '2000',
  userTicks: '1000',
  samplerPid: 2,
  processes: [
    { pid: 1, startTicks: '100', cpuTicks: '100' },
    { pid: 2, startTicks: '100', cpuTicks: '20' },
  ],
};
const final: EnvironmentSample = {
  ...baseline,
  elapsedMs: 1000,
  idleTicks: '2800',
  kernelTicks: '3800',
  userTicks: '1200',
  processes: [
    { pid: 1, startTicks: '100', cpuTicks: '200' },
    { pid: 2, startTicks: '100', cpuTicks: '40' },
  ],
};
const result = assessEnvironment(baseline, final, [1]);
assert.equal(result.status, 'PASS');
assert.equal(result.unattributedPercent, 4);
assert.equal(
  assessEnvironment(baseline, { ...final, idleTicks: '2200' }, [1]).status,
  'INVALID_ENVIRONMENT',
);
for (const acLineStatus of [0, 255])
  assert.equal(
    assessEnvironment(baseline, { ...final, acLineStatus }, [1]).status,
    'INVALID_ENVIRONMENT',
  );
for (const bad of [
  { ...final, logicalProcessors: 65 },
  { ...final, idleTicks: '999' },
  { ...final, processes: [] },
  { ...final, elapsedMs: 0 },
  { ...final, kernelTicks: 'garbage' },
  {
    ...final,
    processes: [
      { pid: 1, startTicks: '101', cpuTicks: '200' },
      final.processes[1]!,
    ],
  },
])
  assert.throws(() => assessEnvironment(baseline, bad, [1]));
const sampler = new PerformanceEnvironmentSampler();
let first: EnvironmentSample, last: EnvironmentSample;
try {
  first = await sampler.sample([process.pid]);
  await delay(1000);
  last = await sampler.sample([process.pid]);
  const live = assessEnvironment(first, last, [process.pid]);
  assert.ok(Number.isFinite(live.unattributedPercent));
  await assert.rejects(sampler.sample([2147483647]));
  const again = await sampler.sample([process.pid]);
  assert.equal(again.samplerPid, first.samplerPid);
} finally {
  sampler.close();
}
const base = resolve('artifacts/r10-performance-environment-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const files = [
  'scripts/check-r10-performance-environment.ts',
  'scripts/r10/performance-environment.ts',
  'scripts/r10/performance-environment-sampler.ts',
  'scripts/r10/read-performance-environment.ps1',
  'docs/testing/R10-WINDOWS-PERFORMANCE-ENVIRONMENT-v1.json',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      scope:
        'Sampler correctness and live counter smoke check, not benchmark environment qualification',
      first,
      last,
      live: assessEnvironment(first, last, [process.pid]),
      hashes: Object.fromEntries(
        files.map((p) => [
          p,
          createHash('sha256').update(readFileSync(p)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log('PASS performance environment sampler:', output);
