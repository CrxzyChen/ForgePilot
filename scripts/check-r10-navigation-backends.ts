import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve('tools/navigation-backend-probe');
const base = resolve('artifacts/r10-navigation-backends-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const files = [
  'docs/testing/R10-NAVIGATION-BACKEND-PROBE-v1.json',
  'scripts/check-r10-navigation-backends.ts',
  'tools/navigation-backend-probe/Cargo.toml',
  'tools/navigation-backend-probe/Cargo.lock',
  'tools/navigation-backend-probe/landmass/Cargo.toml',
  'tools/navigation-backend-probe/landmass/Cargo.lock',
  'tools/navigation-backend-probe/src/main.rs',
].map((file) => resolve(file));
const sha = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');
const fingerprint = () =>
  Object.fromEntries(files.map((file) => [file, sha(file)]));
const save = (name: string, value: unknown) =>
  writeFileSync(join(output, name), JSON.stringify(value, null, 2));
const hashes = fingerprint();
const results: unknown[] = [];
let failure: string | null = null;
try {
  for (const candidate of ['polyanya', 'landmass']) {
    const directory = candidate === 'polyanya' ? root : join(root, 'landmass');
    const build = spawnSync(
      'cargo',
      [
        'build',
        '--locked',
        '--release',
        '--manifest-path',
        join(directory, 'Cargo.toml'),
      ],
      { encoding: 'utf8', timeout: 240_000, windowsHide: true },
    );
    writeFileSync(
      join(output, `${candidate}-build.log`),
      `${build.stdout}\n${build.stderr}`,
    );
    assert.equal(build.status, 0, build.error?.message ?? build.stderr);
    const executable = join(
      directory,
      'target/release',
      candidate === 'polyanya'
        ? 'r10-navigation-backend-probe.exe'
        : 'r10-navigation-landmass-probe.exe',
    );
    const binaryHash = sha(executable);
    const trials: Record<string, unknown>[] = [];
    for (let trial = 0; trial < 3; trial++) {
      const run = spawnSync(executable, [], {
        encoding: 'utf8',
        timeout: 30_000,
        windowsHide: true,
        env: {
          ...process.env,
          PATH: join(process.env.SystemRoot ?? 'C:/Windows', 'System32'),
        },
      });
      writeFileSync(
        join(output, `${candidate}-${trial}.stdout`),
        run.stdout ?? '',
      );
      writeFileSync(
        join(output, `${candidate}-${trial}.stderr`),
        run.stderr ?? '',
      );
      assert.equal(run.status, 0, run.error?.message ?? run.stderr);
      const result = JSON.parse(run.stdout) as Record<string, unknown>;
      assert.equal(result.status, 'PASS');
      assert.equal(result.steepRejected, true);
      if (trial > 0)
        assert.deepEqual(
          result.cases,
          trials[0]!.cases,
          `${candidate}: fresh-process path/agent results differ`,
        );
      trials.push(result);
    }
    assert.equal(sha(executable), binaryHash);
    results.push({ candidate, executable, binaryHash, trials });
  }
  assert.deepEqual(
    fingerprint(),
    hashes,
    'Probe inputs changed during execution',
  );
} catch (error) {
  failure = String(error);
}
save('result.json', {
  status: failure === null ? 'PASS' : 'FAIL',
  qualification: 'NOT_RUN',
  hashes,
  results,
  failure,
  scope:
    'Isolated Windows release backend experiments; not native SDK, navigation capability or reference-hardware qualification',
});
console.log(
  `${failure === null ? 'PASS' : 'FAIL'} navigation backends ${output}`,
);
if (failure) throw new Error(failure);
