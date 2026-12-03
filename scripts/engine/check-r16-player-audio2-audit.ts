import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

type Case = { name: string; status: string; target: string };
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
    summaries: Array<{
      passed: number;
      failed: number;
      ignored: number;
      filtered: number;
    }>;
  }>;
};
type Receipt = {
  status: string;
  hashes: Record<string, string>;
  artifactHashes: Record<string, string>;
  changedInputs: unknown[];
  failures: unknown[];
  skips: unknown[];
  cases: Array<{ id: string; status: string }>;
};
const [rustPath, tracePath, checksPath] = process.argv.slice(2);
assert(
  rustPath && tracePath && checksPath,
  'Pass current Rust, trace and checks result.json paths',
);
const priorPath =
  'artifacts/r10-architecture/rust-regression/run-bqdtQP/result.json';
const baselinePath =
  'artifacts/engine-functional/r16-player-audio2-baseline/run-Ye420w/baseline.json';
const processPath =
  'artifacts/engine-functional/r16-player-audio2-baseline/run-Ye420w/process.json';
const rust = readJson<Rust>(rustPath),
  prior = readJson<Rust>(priorPath);
const trace = readJson<Receipt>(tracePath),
  checks = readJson<Receipt>(checksPath);
const baseline = readJson<{
  files: Array<{ path: string; snapshot: string; sha256: string }>;
}>(baselinePath);
const coverage = rust.runs.flatMap((r) => r.cases),
  original = prior.runs.flatMap((r) => r.cases);
const identity = (c: Case) => c.target + '::' + c.name;
const inputs = new Set([
  process.argv[1]!,
  rustPath,
  tracePath,
  checksPath,
  priorPath,
  baselinePath,
  processPath,
  'docs/design/R16-PLAYER-AUDIO2-CONTRACT.json',
  ...baseline.files.map((f) => f.snapshot),
  ...rust.runs.map((r) => r.log),
  ...Object.keys(rust.hashes),
  ...Object.keys(rust.binaries),
  ...Object.keys(trace.hashes),
  ...Object.keys(trace.artifactHashes),
  ...Object.keys(checks.hashes),
  ...Object.keys(checks.artifactHashes),
]);
function exactHashes(hashes: Record<string, string>) {
  for (const [path, sha] of Object.entries(hashes))
    assert.equal(hashFile(path), sha, path);
  return Object.keys(hashes).length;
}
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'player-audio2-audit',
  'INTERNAL_PLAYER_AUDIO2_NOT_PUBLIC_OR_PHYSICAL_QUALIFICATION',
  [
    {
      id: 'frozen-contract-and-actual-failure-baseline',
      run() {
        for (const file of baseline.files)
          assert.equal(hashFile(file.snapshot), file.sha256, file.snapshot);
        const contract = baseline.files.find(
          (f) => f.path === 'docs/design/R16-PLAYER-AUDIO2-CONTRACT.json',
        )!;
        assert.equal(hashFile(contract.path), contract.sha256);
        const run = readJson<{ exit: number; stdout: string }>(processPath);
        assert.notEqual(run.exit, 0);
        assert.match(run.stdout, /running 1 test/u);
        assert.match(run.stdout, /0 passed; 1 failed; 0 ignored/u);
        assert.match(run.stdout, /unknown field `buses`/u);
        const old = readFileSync(
          baseline.files.find(
            (f) => f.path === 'crates/player/src/native_audio_v2_tests.rs',
          )!.snapshot,
          'utf8',
        );
        const current = readFileSync(
          'crates/player/src/native_audio_v2_tests.rs',
          'utf8',
        );
        const body = (s: string) =>
          s
            .match(
              /fn native_audio_v2_initial_target_state_is_admitted\(\) \{[^}]+\}/u,
            )![0]
            .replaceAll(/\s+/gu, '');
        assert.equal(body(current), body(old));
        return {
          executedFailureCases: 1,
          initialAssertionUnchanged: true,
          snapshots: baseline.files.length,
        };
      },
    },
    {
      id: 'current-full-rust-coverage-original-identities-and-assertions',
      run() {
        assert.equal(rust.status, 'PASS');
        assert.deepEqual(rust.changedInputs, []);
        assert.equal(original.length, 946);
        assert.equal(coverage.length, 954);
        const current = new Map(coverage.map((c) => [identity(c), c.status]));
        for (const c of original)
          assert.equal(current.get(identity(c)), c.status, identity(c));
        assert.equal(rust.ignored.length, 112);
        for (const r of rust.runs) {
          assert.equal(r.exit, 0);
          assert(!r.error);
          for (const s of r.summaries) {
            assert.equal(s.failed, 0);
            assert.equal(s.filtered, 0);
          }
        }
        const newCases = coverage.filter(
          (c) => !original.some((o) => identity(o) === identity(c)),
        );
        assert.equal(newCases.length, 8);
        for (const c of newCases) {
          assert.equal(c.status, 'ok');
          assert(c.name.startsWith('native_audio_v2_tests::'));
        }
        const preserved = Object.entries(prior.hashes).filter(
          ([p]) => p.startsWith('crates/player/') && p.endsWith('_tests.rs'),
        );
        assert.deepEqual(
          preserved
            .filter(([p]) => p.includes('/native_audio_'))
            .map(([p]) => p)
            .sort(),
          [
            'crates/player/src/native_audio_output_tests.rs',
            'crates/player/src/native_audio_projection_tests.rs',
            'crates/player/src/native_audio_residency_tests.rs',
            'crates/player/src/native_audio_validation_tests.rs',
          ],
        );
        for (const [path, sha] of preserved)
          assert.equal(hashFile(path), sha, path);
        const embedded = baseline.files.find(
          (f) => f.path === 'crates/player/src/audio/projection.rs',
        )!;
        const testBlock = (s: string) =>
          s
            .match(/#\[cfg\(test\)\][\s\S]+?\nuse std/u)![0]
            .replaceAll('\r', '');
        assert.equal(
          testBlock(readFileSync(embedded.path, 'utf8')),
          testBlock(readFileSync(embedded.snapshot, 'utf8')),
        );
        return {
          total: 954,
          passed: 842,
          ignoredUnaccepted: 112,
          originalPreserved: 946,
          unchangedPlayerTestFiles: preserved.length,
          newCases,
        };
      },
    },
    {
      id: 'actual-runtime-trace-and-checks-current-artifacts',
      run() {
        for (const [r, count] of [
          [trace, 4],
          [checks, 3],
        ] as const) {
          assert.equal(r.status, 'PASS');
          assert.equal(r.cases.length, count);
          assert(r.cases.every((c) => c.status === 'PASS'));
          assert.deepEqual(r.failures, []);
          assert.deepEqual(r.skips, []);
          assert.deepEqual(r.changedInputs, []);
          exactHashes(r.hashes);
          exactHashes(r.artifactHashes);
        }
        const reference = readJson<{
          steps: unknown[];
          recovery: { tick: number };
          equivalentBatches: number[];
        }>('fixtures/engine/runtime/audio2-player-reference.json');
        assert.equal(reference.steps.length, 720);
        assert.equal(reference.recovery.tick, 421);
        assert.deepEqual(reference.equivalentBatches, [1, 4, 8]);
        return {
          traceCases: 4,
          checkCases: 3,
          realRuntimeBatches: [1, 4, 8],
          ticks: 720,
          restoredTicks: 299,
          notEndpointCapture: true,
        };
      },
    },
    {
      id: 'current-rust-sources-and-binaries',
      run() {
        return {
          sourceFiles: exactHashes(rust.hashes),
          binaries: exactHashes(rust.binaries),
        };
      },
    },
    {
      id: 'formal-count-and-static-unavailability-marker',
      run() {
        assert(
          readFileSync('crates/player/src/native_player.rs', 'utf8').includes(
            'return Err("NATIVE_AUDIO_V2_UNAVAILABLE".into());',
          ),
        );
        const status = readJson<{
          accepted: number;
          currentTask: string;
          qualification: string;
        }>('docs/design/R16-IMPLEMENTATION-STATUS.json');
        assert.equal(status.accepted, 2);
        assert.equal(status.currentTask, 'P85-01');
        assert.equal(status.qualification, 'NOT_RUN');
        return {
          formalAccepted: 32,
          total: 48,
          R16: 2,
          internalOnly: true,
          playerDeviceLifecycle: false,
          publicProject10Audio2: false,
          publicBoundaryExecution: 'NOT_RUN_STATIC_MARKER_ONLY',
          physicalPlayback: false,
          performanceQualification: 'NOT_RUN',
        };
      },
    },
  ],
  [...inputs],
);
