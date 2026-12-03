import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
type Case = { name: string; target: string; status: string };
type Rust = {
  status: string;
  hashes: Record<string, string>;
  binaries: Record<string, string>;
  changedInputs: unknown[];
  ignored: Case[];
  runs: Array<{
    exit: number;
    error?: string;
    log: string;
    cases: Case[];
    summaries: Array<{ failed: number; filtered: number }>;
  }>;
};
type Receipt = {
  task: string;
  status: string;
  scope: string;
  hashes: Record<string, string>;
  artifactHashes: Record<string, string>;
  sourceSnapshots: Record<string, string>;
  cases: Array<{ status: string; id: string }>;
  failures: unknown[];
  skips: unknown[];
  changedInputs: unknown[];
};
const [rustPath, devicePath, portPath, hostPath, tracePath, ...repeatPaths] =
  process.argv.slice(2);
assert(
  rustPath && devicePath && portPath && hostPath && tracePath,
  'Pass current Rust, direct device, audio port, host adapter and real Runtime trace result.json paths',
);
assert.equal(
  repeatPaths.length,
  2,
  'Pass two additional port loopback receipts after the phase fix',
);
const repeated = repeatPaths.map((p) => readJson<Receipt>(p));
const failurePath =
  'artifacts/engine-functional/R16/player-audio-port/run-cTYbSK/result.json';
const phaseSnapshotsPath =
  'artifacts/engine-functional/r16-player-audio-port-phase-failure/snapshots.json';
const phaseSnapshots = readJson<{
  sources: Array<{ source: string; snapshot: string; sha256: string }>;
}>(phaseSnapshotsPath);
const failure = readJson<Receipt>(failurePath);
const beforePhaseFixPath =
  'artifacts/r10-architecture/rust-regression/run-UAxLwK/result.json';
const beforePhaseFix = readJson<Rust>(beforePhaseFixPath);
const priorPath =
    'artifacts/r10-architecture/rust-regression/run-kPdxqe/result.json',
  baselinePath =
    'artifacts/engine-functional/R16/player-audio-host-baseline/run-FlIgbA/result.json';
const rust = readJson<Rust>(rustPath),
  prior = readJson<Rust>(priorPath),
  device = readJson<Receipt>(devicePath),
  port = readJson<Receipt>(portPath),
  host = readJson<Receipt>(hostPath),
  trace = readJson<Receipt>(tracePath),
  baseline = readJson<Receipt>(baselinePath);
const base = resolve(
  'artifacts/engine-functional/r16-player-audio-host-checks',
);
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')),
  files: string[] = [];
const changed = [
  process.argv[1]!,
  'scripts/engine/check-r16-player-device.ts',
  'scripts/engine/check-r16-player-audio-host-baseline.ts',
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
  for (const [path, sha] of Object.entries(hashes))
    assert.equal(hashFile(path), sha, path);
  return Object.keys(hashes).length;
}
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'player-audio-host-checks',
  'PLAYERAPP_AUDIO_LIFECYCLE_AND_HOST_LOOPBACK_NOT_PUBLIC_PROJECT_WINDOW_QUALIFICATION',
  [
    {
      id: 'retained-actual-phase-failure-and-source-binary-snapshots',
      run() {
        assert.equal(failure.status, 'FAIL');
        assert.equal(failure.cases.length, 2);
        assert.equal(failure.failures.length, 1);
        assert.equal(
          failure.cases.filter((c) => c.status === 'PASS').length,
          1,
        );
        for (const row of phaseSnapshots.sources) {
          assert.equal(hashFile(row.snapshot), row.sha256);
          const original = Object.entries(failure.hashes).find(
            ([p]) => resolve(p) === resolve(row.source),
          );
          assert(original, row.source);
          assert.equal(original[1], row.sha256, row.source);
        }
        return {
          failurePath,
          beforePhaseFixPath,
          snapshots: phaseSnapshots.sources.length,
          artifacts: verify(failure.artifactHashes),
          originalRatioTolerance: 0.15,
          thresholdChanged: false,
        };
      },
    },
    {
      id: 'static-baseline-snapshots-not-executed-device-semantics',
      run() {
        assert.equal(baseline.status, 'FAIL');
        assert.equal(baseline.scope, 'BASELINE');
        assert.equal(baseline.failures.length, 1);
        assert.equal(baseline.cases.length, 1);
        for (const [source, snapshot] of Object.entries(
          baseline.sourceSnapshots,
        )) {
          assert.equal(
            hashFile(join(dirname(baselinePath), snapshot)),
            baseline.hashes[source],
            source,
          );
        }
        return {
          missingEntries: 1,
          executedDeviceSemantics: 'NOT_RUN',
          snapshotCount: Object.keys(baseline.sourceSnapshots).length,
        };
      },
    },
    {
      id: 'full-rust-current-and-all-original-case-identities',
      run() {
        assert.equal(rust.status, 'PASS');
        assert.deepEqual(rust.changedInputs, []);
        const cases = rust.runs.flatMap((r) => r.cases),
          old = prior.runs.flatMap((r) => r.cases);
        assert.equal(old.length, 966);
        assert.equal(cases.length, 973);
        assert.equal(cases.filter((c) => c.status === 'ok').length, 861);
        const id = (c: Case) => c.target + '::' + c.name,
          current = new Map(cases.map((c) => [id(c), c.status]));
        for (const c of old) assert.equal(current.get(id(c)), c.status, id(c));
        assert.equal(beforePhaseFix.status, 'PASS');
        assert.equal(beforePhaseFix.runs.flatMap((r) => r.cases).length, 971);
        for (const c of beforePhaseFix.runs.flatMap((r) => r.cases))
          assert.equal(current.get(id(c)), c.status, id(c));
        assert.equal(
          hashFile('crates/player/src/native_audio_app_v2_tests.rs'),
          beforePhaseFix.hashes[
            'crates/player/src/native_audio_app_v2_tests.rs'
          ],
        );
        const added = cases.filter((c) => !old.some((o) => id(o) === id(c)));
        assert.equal(added.length, 7);
        assert(
          added.every(
            (c) =>
              c.status === 'ok' &&
              (c.name.startsWith('audio::device_session::tests::') ||
                c.name.startsWith('audio::voices::tests::')),
          ),
        );
        assert.equal(rust.ignored.length, 112);
        assert.equal(
          rust.binaries['target/debug/game-runtime.exe'],
          trace.hashes['target/debug/game-runtime.exe'],
          'Runtime trace producer binary identity',
        );
        assert.equal(trace.status, 'PASS');
        assert.equal(trace.cases.length, 4);
        assert(trace.cases.every((c) => c.status === 'PASS'));
        assert.deepEqual(trace.changedInputs, []);
        assert.deepEqual(trace.failures, []);
        assert.deepEqual(trace.skips, []);
        verify(trace.hashes);
        verify(trace.artifactHashes);
        for (const run of rust.runs) {
          assert.equal(run.exit, 0);
          assert(!run.error);
          assert(
            run.summaries.every((s) => s.failed === 0 && s.filtered === 0),
          );
        }
        const unchanged = Object.fromEntries(
          Object.entries(prior.hashes).filter(
            ([p]) => p.startsWith('crates/player/') && p.endsWith('_tests.rs'),
          ),
        );
        verify(unchanged);
        return {
          total: 973,
          passed: 861,
          originalIgnoredUnaccepted: 112,
          originalPreserved: 966,
          prePhaseFixIdentitiesPreserved: 971,
          added,
          unchangedPlayerTestFiles: Object.keys(unchanged).length,
          sources: verify(rust.hashes),
          binaries: verify(rust.binaries),
        };
      },
    },
    {
      id: 'actual-endpoint-loopback-current-source-and-artifacts',
      run() {
        assert.equal(device.task, 'player-device');
        assert.equal(port.task, 'player-audio-port');
        assert.equal(host.task, 'player-audio-host');
        for (const receipt of repeated)
          assert.equal(receipt.task, 'player-audio-port');
        for (const receipt of [device, port, host, ...repeated]) {
          assert.equal(receipt.status, 'PASS');
          assert.equal(receipt.cases.length, 2);
          assert(receipt.cases.every((c) => c.status === 'PASS'));
          assert.deepEqual(receipt.failures, []);
          assert.deepEqual(receipt.skips, []);
          assert.deepEqual(receipt.changedInputs, []);
          verify(receipt.hashes);
          verify(receipt.artifactHashes);
        }
        return {
          sources: verify(device.hashes),
          artifacts: verify(device.artifactHashes),
          portSources: verify(port.hashes),
          portArtifacts: verify(port.artifactHashes),
          hostSources: verify(host.hashes),
          hostArtifacts: verify(host.artifactHashes),
          portRepetitions: 1 + repeated.length,
          appLifecycle: true,
          appFrameOrigin:
            'INJECTED_DETACHED_COMMITTED_DTO_NOT_PUBLIC_NATIVEPLAYER_ADMISSION',
          normalHost: false,
          distinctDeviceSwitch: 'NOT_RUN',
          queueAndTimeoutPort:
            'IMPLEMENTED_INTERNAL_SEMANTICS_REAL_FIVE_SECOND_TEST',
          frozenQualification: 'NOT_RUN',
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
      id: 'targeted-lint',
      run: () =>
        command('lint', ['node_modules/oxlint/bin/oxlint', ...changed]),
    },
    {
      id: 'actual-source-and-cargo-dependency-guard',
      async run() {
        const result = await command('guard', [
          'scripts/check-r10-architecture-guard.ts',
        ]);
        const output = /PASS P68-01: 4\/4 actual cases; ([^\r\n]+)/u.exec(
          result.stdout,
        )?.[1];
        assert(output, result.stdout);
        const path = join(output, 'result.json');
        const guard = readJson<Receipt>(path);
        assert.equal(guard.status, 'PASS');
        assert.equal(guard.cases.length, 4);
        assert(guard.cases.every((c) => c.status === 'PASS'));
        assert.deepEqual(guard.failures, []);
        assert.deepEqual(guard.skips, []);
        assert.deepEqual(guard.changedInputs, []);
        files.push(path);
        return { path, cases: 4, sources: verify(guard.hashes) };
      },
    },
  ],
  [
    ...changed,
    'scripts/engine/evidence.ts',
    rustPath,
    priorPath,
    devicePath,
    portPath,
    hostPath,
    ...repeatPaths,
    failurePath,
    beforePhaseFixPath,
    phaseSnapshotsPath,
    ...phaseSnapshots.sources.map((s) => s.snapshot),
    ...Object.keys(failure.artifactHashes),
    ...repeated.flatMap((r) => Object.keys(r.artifactHashes)),
    tracePath,
    baselinePath,
    ...Object.values(baseline.sourceSnapshots).map((p) =>
      join(dirname(baselinePath), p),
    ),
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(device.artifactHashes),
    ...Object.keys(port.artifactHashes),
    ...Object.keys(host.artifactHashes),
    ...Object.keys(trace.artifactHashes),
    ...rust.runs.map((r) => r.log),
    ...Object.keys(rust.binaries),
    'docs/design/R16-DELIVERY-CONTRACT.json',
    'docs/design/R16-PLAYER-AUDIO-HOST-CONTRACT.json',
    'tsconfig.json',
    '.oxlintrc.json',
  ],
  () => files,
);
