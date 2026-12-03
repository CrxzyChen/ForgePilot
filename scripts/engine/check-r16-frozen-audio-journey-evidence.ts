import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const current: Array<[string, number]> = [
  [
    'artifacts/engine-functional/R16/public-audio-journey-source/run-miBd8p/result.json',
    1,
  ],
  [
    'artifacts/engine-functional/R16/player-audio-journey-capture/run-13GGDI/result.json',
    1,
  ],
  [
    'artifacts/engine-functional/r16-player-audio-signal-analysis/run-6nf8zqix/result.json',
    15,
  ],
  [
    'artifacts/engine-functional/R16/studio-audio-journey-capture/run-PEi2xe/result.json',
    1,
  ],
  [
    'artifacts/engine-functional/r16-studio-audio-signal-analysis/run-oc2cgtsv/result.json',
    15,
  ],
  [
    'artifacts/engine-functional/r16-studio-audio-control-clocks/run-haov1c9u/result.json',
    7,
  ],
  [
    'artifacts/engine-functional/r16-audio-signal-analysis/run-twr8qap_/result.json',
    17,
  ],
];
const historical = [
  'artifacts/engine-functional/R16/studio-audio-journey-capture/run-eoO8NR/result.json',
  'artifacts/engine-functional/r16-studio-audio-signal-analysis/run-zkxch_jl/result.json',
  'artifacts/engine-functional/r16-studio-audio-signal-analysis/run-iivnbd8x/result.json',
];
const snapshots = [
  'artifacts/engine-functional/r16-studio-audio-journey/run-gnyBll/probe-before-cleanup-result-fix.mjs',
  'artifacts/engine-functional/r16-studio-audio-journey/run-oo2dzu/probe-before-single-timestamp-fix.mjs',
  'artifacts/engine-functional/r16-studio-audio-journey/run-rxCHap/clock-bridge-before-precise-UTC.py',
];
type Report = {
  status: string;
  qualification: string;
  cases: Array<{ id: string; status: string }>;
  hashes: Record<string, string>;
  artifactHashes?: Record<string, string>;
  changedInputs?: unknown[];
  skips?: unknown[];
};
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8')) as Report;
const inputs = new Set([process.argv[1]!, ...historical, ...snapshots]);
const cached = new Map<string, string>();
const hash = (path: string) => {
  const key = resolve(path);
  if (!cached.has(key)) cached.set(key, hashFile(path));
  return cached.get(key)!;
};
const currentReports = current.map(([path, count]) => {
  const receipt = read(path);
  inputs.add(path);
  for (const file of Object.keys({
    ...receipt.hashes,
    ...receipt.artifactHashes,
  }))
    inputs.add(file);
  return { path, count, receipt };
});
mkdirSync('artifacts/engine-functional/r16-frozen-audio-journey-evidence', {
  recursive: true,
});
const out = mkdtempSync(
  resolve('artifacts/engine-functional/r16-frozen-audio-journey-evidence/run-'),
);
const artifacts: string[] = [];
function command(name: string, args: string[]) {
  const result = spawnSync(process.execPath, args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 180000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const path = join(out, name + '.json');
  writeFileSync(
    path,
    JSON.stringify(
      {
        command: [process.execPath, ...args],
        exit: result.status,
        error: result.error?.message,
        stdout: result.stdout,
        stderr: result.stderr,
      },
      null,
      2,
    ),
  );
  artifacts.push(path);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return { path };
}
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'frozen-audio-journey-evidence',
  'BOTH_ORDINARY_HOST_STABLE_ENDPOINT_SIGNAL_INTEGRITY_NOT_FULL_QUALIFICATION',
  [
    {
      id: 'current-source-capture-numerical-and-negative-case-coverage',
      run() {
        return currentReports.map(({ path, count, receipt }) => {
          assert.equal(receipt.status, 'PASS', path);
          assert.equal(receipt.cases.length, count, path);
          assert(
            receipt.cases.every((c) => c.status === 'PASS'),
            path,
          );
          assert.equal(receipt.qualification, 'NOT_RUN', path);
          assert.equal(
            (receipt.changedInputs?.length ?? 0) + (receipt.skips?.length ?? 0),
            0,
          );
          for (const [p, h] of Object.entries({
            ...receipt.hashes,
            ...receipt.artifactHashes,
          }))
            assert.equal(hash(p), h, p);
          return { path, cases: count };
        });
      },
    },
    {
      id: 'preserved-cleanup-and-clock-failures-with-exact-observer-revisions',
      run() {
        const byHash = new Map(snapshots.map((p) => [hash(p), p]));
        return historical.map((path) => {
          const receipt = read(path);
          assert.equal(receipt.status, 'FAIL');
          assert(receipt.cases.some((c) => c.status === 'FAIL'));
          const substitutions = [];
          for (const [p, expected] of Object.entries({
            ...receipt.hashes,
            ...receipt.artifactHashes,
          })) {
            if (hash(p) === expected) continue;
            const snapshot = byHash.get(expected);
            assert(snapshot, 'No exact preserved revision: ' + p);
            substitutions.push({ original: p, snapshot, sha256: expected });
          }
          return { path, substitutions, status: 'FAIL_RETAINED' };
        });
      },
    },
    {
      id: 'unchanged-Rust-source-binaries-and-original-ignored-cases',
      run() {
        const rust = verifiedRustRegression();
        assert(
          rust.report.replaceAll('\\', '/').endsWith('run-CBhbHA/result.json'),
        );
        return {
          report: rust.report,
          total: 985,
          passed: 873,
          ignoredUnaccepted: 112,
          productionRustChanged: false,
        };
      },
    },
    {
      id: 'complete-typescript',
      run: () =>
        command('types', ['node_modules/typescript/bin/tsc', '--noEmit']),
    },
    {
      id: 'targeted-measurement-lint',
      run: () =>
        command('lint', [
          'node_modules/oxlint/bin/oxlint',
          process.argv[1]!,
          'scripts/engine/prepare-r16-public-audio-journey.ts',
          'scripts/engine/check-r16-player-audio-journey.ts',
          'scripts/engine/check-r16-studio-audio-journey.ts',
          'scripts/engine/r16-studio-audio-journey-probe.mjs',
        ]),
    },
  ],
  [...inputs],
  () => artifacts,
);
