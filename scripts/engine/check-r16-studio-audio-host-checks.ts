import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';

type Receipt = {
  status: string;
  task: string;
  cases: Array<{ id: string; status: string; details?: unknown }>;
  failures: unknown[];
  skips: unknown[];
  changedInputs: unknown[];
  hashes: Record<string, string>;
  artifactHashes: Record<string, string>;
  sourceSnapshots: Record<string, string>;
};
const paths = process.argv.slice(2);
assert.equal(
  paths.length,
  7,
  'Pass host, device, output, original checks, then UI DPI1/1.5/2 receipts',
);
const receipts = paths.map((p) => readJson<Receipt>(p));
const baselinePath =
  'artifacts/engine-functional/R16/studio-audio-host-baseline/run-FJV7Ts/result.json';
const baseline = readJson<Receipt>(baselinePath);
const failurePath =
  'artifacts/engine-functional/R16/studio-audio-ui-dpi-1/run-qYhLAo/result.json';
const failure = readJson<Receipt>(failurePath);
const failureSnapshotPath =
  'artifacts/engine-functional/r16-studio-audio-ui-failure/failure.json';
const failureSnapshot = readJson<{
  source: string;
  snapshot: string;
  sha256: string;
}>(failureSnapshotPath);
const rustPath =
  'artifacts/r10-architecture/rust-regression/run-n5ryAI/result.json';
const rust = readJson<{
  status: string;
  hashes: Record<string, string>;
  binaries: Record<string, string>;
  changedInputs: unknown[];
  runs: Array<{
    exit: number;
    log: string;
    cases: Array<{ name: string; target: string; status: string }>;
    summaries: Array<{ failed: number; filtered: number }>;
  }>;
}>(rustPath);
const base = resolve(
  'artifacts/engine-functional/r16-studio-audio-host-checks',
);
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')),
  files: string[] = [];
const changed = [
  'studio/electron/renderer/native-studio-audio-session.ts',
  'studio/electron/renderer/native-studio-audio.ts',
  'studio/electron/renderer/use-native-studio-audio.ts',
  'studio/electron/renderer/StudioAudioControl.tsx',
  'studio/electron/renderer/native-audio-device-controller.ts',
  'studio/electron/renderer/native-audio-output.ts',
  'scripts/engine/check-r16-studio-audio-host.ts',
  'scripts/engine/check-r16-studio-audio-ui.ts',
  'scripts/engine/check-r16-studio-audio-host-baseline.ts',
  process.argv[1]!,
];
async function command(id: string, args: string[]) {
  const child = spawn(process.execPath, args, {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '',
    stderr = '';
  child.stdout.on('data', (d) => {
    stdout += d;
  });
  child.stderr.on('data', (d) => {
    stderr += d;
  });
  const timer = setTimeout(() => child.kill(), 180000);
  const exit = await new Promise<number | null>((yes, no) => {
    child.once('error', no);
    child.once('exit', yes);
  }).finally(() => clearTimeout(timer));
  const path = join(out, id + '.json');
  writeFileSync(path, JSON.stringify({ args, exit, stdout, stderr }, null, 2));
  files.push(path);
  assert.equal(exit, 0, stdout + stderr);
  return { path, stdout };
}
function verify(hashes: Record<string, string>) {
  for (const [path, hash] of Object.entries(hashes))
    assert.equal(hashFile(path), hash, path);
  return Object.keys(hashes).length;
}
// Type checks cover the complete host graph, including new UI and workspace consumers.
const tsSources = ['studio', 'lib', 'components', 'app'].flatMap((dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(ts|tsx|js|mjs|json|css)$/u.test(e.name))
    .map((e) => join(e.parentPath, e.name)),
);
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'studio-audio-host-checks',
  'CURRENT_STUDIO_HOST_LOCAL_NOT_ROUND_ACCEPTANCE',
  [
    {
      id: 'immutable-missing-entry-baseline-and-retained-fixture-failure',
      run() {
        assert.equal(baseline.status, 'FAIL');
        assert.equal(baseline.failures.length, 1);
        assert.equal(baseline.cases.length, 1);
        for (const [source, snapshot] of Object.entries(
          baseline.sourceSnapshots,
        ))
          assert.equal(
            hashFile(join(dirname(baselinePath), snapshot)),
            baseline.hashes[source],
          );
        assert.equal(failure.status, 'FAIL');
        assert.equal(failure.failures.length, 1);
        assert.equal(
          hashFile(failureSnapshot.snapshot),
          failureSnapshot.sha256,
        );
        assert.equal(
          failureSnapshot.sha256,
          Object.entries(failure.hashes).find(
            ([path]) => resolve(path) === resolve(failureSnapshot.source),
          )?.[1],
        );
        verify(failure.artifactHashes);
        return {
          baseline: baselinePath,
          originalSnapshots: Object.keys(baseline.sourceSnapshots).length,
          fixtureFailure: failurePath,
          preservedAdmission: 'stale Tick rejected; fixture repaired',
        };
      },
    },
    {
      id: 'current-source-and-exact-host-device-output-original-regressions',
      run() {
        const counts = [9, 9, 11, 4];
        return receipts.slice(0, 4).map((r, index) => {
          assert.equal(r.status, 'PASS');
          assert.equal(r.cases.length, counts[index]);
          assert.equal(
            r.cases.filter((c) => c.status === 'PASS').length,
            counts[index],
          );
          assert.equal(
            r.failures.length + r.skips.length + r.changedInputs.length,
            0,
          );
          return {
            path: paths[index],
            cases: counts[index],
            sourceHashes: verify(r.hashes),
            artifactHashes: verify(r.artifactHashes),
          };
        });
      },
    },
    {
      id: 'three-actual-electron-hook-toolbar-journeys',
      run() {
        return receipts.slice(4).map((r, index) => {
          assert.equal(r.status, 'PASS');
          assert.equal(r.cases.length, 1);
          assert.equal(r.cases[0]!.status, 'PASS');
          assert.equal(
            r.failures.length + r.skips.length + r.changedInputs.length,
            0,
          );
          verify(r.hashes);
          verify(r.artifactHashes);
          const detail = r.cases[0]!.details as { report: string; dpi: number };
          const evidence = readJson<{
            status: string;
            records: unknown[];
            actualHook: boolean;
            actualWebAudio: boolean;
            fullWorkbench: boolean;
            physicalLoopback: boolean;
            dpi: number;
          }>(detail.report);
          assert.equal(evidence.status, 'PASS');
          assert.equal(evidence.records.length, 6);
          assert(evidence.actualHook && evidence.actualWebAudio);
          assert(!evidence.fullWorkbench && !evidence.physicalLoopback);
          assert.equal(evidence.dpi, [1, 1.5, 2][index]);
          return {
            path: paths[index + 4],
            phases: 6,
            dpi: evidence.dpi,
            publicProject: false,
            physicalLoopback: false,
          };
        });
      },
    },
    {
      id: 'unchanged-rust-source-binaries-and-original973-case-statuses',
      run() {
        assert.equal(rust.status, 'PASS');
        assert.equal(rust.changedInputs.length, 0);
        verify(rust.hashes);
        verify(rust.binaries);
        const cases = rust.runs.flatMap((r) => {
          assert.equal(r.exit, 0);
          assert(r.summaries.every((s) => s.failed === 0 && s.filtered === 0));
          files.push(r.log);
          return r.cases;
        });
        assert.equal(cases.length, 973);
        assert.equal(cases.filter((c) => c.status === 'ok').length, 861);
        assert.equal(
          cases.filter((c) => c.status.startsWith('ignored')).length,
          112,
        );
        return {
          receipt: rustPath,
          sourceAndBinaryRehashedUnchanged: true,
          passed: 861,
          ignoredUnaccepted: 112,
          newRustRun: false,
        };
      },
    },
    {
      id: 'full-host-types',
      run: () =>
        command('types', [
          'node_modules/typescript/bin/tsc',
          '--noEmit',
          '--pretty',
          'false',
        ]),
    },
    {
      id: 'all-changed-typescript-lint',
      run: () =>
        command('lint', ['node_modules/oxlint/bin/oxlint', ...changed]),
    },
    {
      id: 'actual-typescript-cargo-dependency-guard',
      run: () => command('guard', ['scripts/check-r10-architecture-guard.ts']),
    },
  ],
  [
    process.argv[1]!,
    ...changed,
    ...tsSources,
    ...nativeRuntimeEvidenceSources(),
    ...paths,
    baselinePath,
    failurePath,
    failureSnapshotPath,
    failureSnapshot.snapshot,
    rustPath,
    'tsconfig.json',
    'docs/design/R16-STUDIO-AUDIO-HOST-CONTRACT.json',
  ],
  () => files,
);
