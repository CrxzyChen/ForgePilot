import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { cpus, release } from 'node:os';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import { computeNativePath } from '../studio/runtime-host/compute-native-path.ts';
import { assessNativeCpuUpperBound, type BoundTrial } from './r10/native-cpu-upper-bound.ts';

const base = resolve('artifacts/r10-native-cpu-bound-v3');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const lockPath = 'docs/testing/R10-NATIVE-CPU-BOUND-v3.lock.json';
const lock = JSON.parse(readFileSync(lockPath, 'utf8')) as {
  version: string;
  status: string;
  hashes: Record<string, string>;
};
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const matches = () =>
  Object.entries(lock.hashes).every(([p, h]) => hash(p) === h);
const binary = resolve('target/release/game-runtime.exe');
const binaryHash = hash(binary);
let log = '';
let result: unknown;
let failure: string | null = null;
try {
  assert.equal(lock.version, 'r10-native-cpu-upper-bound-review/3');
  assert.equal(
    lock.status,
    'METHOD_REVIEWED',
    'Current dual-observer method has not been reviewed; do not measure',
  );
  assert(
    lock.hashes &&
      typeof lock.hashes === 'object' &&
      !Array.isArray(lock.hashes),
  );
  const lockedPaths = new Set(Object.keys(lock.hashes).map((p) => resolve(p)));
  for (const required of [
    ...nativeRuntimeEvidenceSources(),
    binary,
    computeNativePath('studio-compute-guard'),
    'docs/testing/R10-NATIVE-DURATION-v5.json',
    'docs/testing/R10-NATIVE-CPU-BOUND-v3.json',
    'docs/testing/R10-REFERENCE-PROFILE-v1.json',
    'docs/testing/R10-WINDOWS-PERFORMANCE-ENVIRONMENT-v1.json',
    'scripts/measure-r10-native-environment-duration.ts',
    'scripts/measure-r10-native-cpu-upper-bound.ts',
    'scripts/r10/native-cpu-upper-bound.ts',
    'scripts/r10/native-access-fixture.ts',
    'scripts/r10/performance-environment-sampler.ts',
    'scripts/r10/performance-environment.ts',
  ])
    assert(
      lockedPaths.has(resolve(required)),
      `Unreviewed method input: ${required}`,
    );
  assert(
    matches(),
    'Reviewed source differs; method requires new review before measuring',
  );
  const clock = JSON.parse(
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        '[ordered]@{frequency=[Diagnostics.Stopwatch]::Frequency;highResolution=[Diagnostics.Stopwatch]::IsHighResolution} | ConvertTo-Json -Compress',
      ],
      { encoding: 'utf8', windowsHide: true },
    ),
  );
  const profile = JSON.parse(
    readFileSync('docs/testing/R10-REFERENCE-PROFILE-v1.json', 'utf8'),
  );
  const machine = {
    cpu: cpus()[0]?.model,
    logicalProcessors: cpus().length,
    os: release(),
    powerPlan: execFileSync('powercfg', ['/getactivescheme'], {
      encoding: 'utf8',
      windowsHide: true,
    }),
    clock,
  };
  const hardwareMatches =
    process.platform === 'win32' &&
    /i7-12700H/.test(machine.cpu ?? '') &&
    machine.logicalProcessors === profile.hardware.logicalProcessors &&
    profile.hardware.os.endsWith(machine.os) &&
    machine.powerPlan.includes(profile.hardware.powerPlan) &&
    clock.highResolution === true;
  writeFileSync(
    join(output, 'identity.json'),
    JSON.stringify(
      { machine, binary, binaryHash, reviewLockHash: hash(lockPath) },
      null,
      2,
    ),
  );
  assert(hardwareMatches, 'Frozen CPU/OS/power-plan profile mismatch');
  assert(clock.frequency >= 1_000_000, 'Insufficient clock resolution');
  console.log(`CPU upper-bound evidence: ${output}`);
  await new Promise<void>((done, reject) => {
    const child = spawn(
      process.execPath,
      [resolve('scripts/measure-r10-native-environment-duration.ts')],
      { windowsHide: true },
    );
    child.stdout.on('data', (bytes: Buffer) => {
      log += bytes.toString();
      process.stdout.write(bytes);
    });
    child.stderr.on('data', (bytes: Buffer) => {
      log += bytes.toString();
      process.stderr.write(bytes);
    });
    child.once('error', reject);
    child.once('exit', (code) =>
      code === 0 ? done() : reject(Error(`Duration runner exited ${code}`)),
    );
  });
  const found = log.match(/Diagnostic output: ([^\r\n]+)/);
  assert(found, 'Missing raw duration output');
  const durationOutput = resolve(found[1]!);
  const duration = JSON.parse(
    readFileSync(join(durationOutput, 'summary.json'), 'utf8'),
  );
  assert.equal(duration.status, 'COMPLETE');
  assert.equal(duration.sourceHashesVerified, true);
  assert.equal(hash(binary), binaryHash, 'Binary changed during measurement');
  const trials = [1, 2, 3].map(
    (n) =>
      JSON.parse(
        readFileSync(join(durationOutput, `trial-${n}.json`), 'utf8'),
      ) as BoundTrial,
  );
  result = {
    ...assessNativeCpuUpperBound(trials, {
      reviewedSourceMatches: matches(),
      hardwareMatches,
      clockFrequency: clock.frequency,
    }),
    qualification: 'NOT_RUN',
    durationOutput,
    binaryHash,
    reviewLockHash: hash(lockPath),
    evidenceHashes: Object.fromEntries(
      [
        'summary.json',
        'source-hashes.json',
        'environment.json',
        ...[1, 2, 3].flatMap((n) => [
          `trial-${n}.json`,
          `environment-trial-${n}.json`,
        ]),
      ].map((p) => [p, hash(join(durationOutput, p))]),
    ),
  };
} catch (error) {
  failure = String(error);
  result = { status: 'INVALID_METHOD', qualification: 'NOT_RUN', failure };
}
writeFileSync(join(output, 'run.log'), log);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(result, null, 2) + '\n',
);
console.log(JSON.stringify({ output, ...(result as object) }));
if ((result as { status: string }).status !== 'BOUND_SATISFIED')
  process.exitCode = 1;
