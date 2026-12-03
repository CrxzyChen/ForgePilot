import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import contract from '../docs/design/R11-RUNTIME-CONTRACT.json' with { type: 'json' };
import { hashFile, runEngineGate } from './engine/evidence.ts';
import { retainedRustAssertions } from './engine/rust-preservation.ts';
import { closingRevalidationArguments } from './engine/closing-revalidation.ts';
import {
  verifiedRustRegression,
  rustInputs,
} from './r10/architecture-rust-regression.ts';
import { validateFrameworkSources } from './r10/architecture-guard.ts';
import type { FunctionalPlan } from '../lib/engine-development.ts';
import type { measureRuntime } from './engine/runtime-measurement.ts';

type Report = {
  task: string;
  status: string;
  scope: string;
  failures: unknown[];
  skips: unknown[];
  changedInputs: unknown[];
  hashes: Record<string, string>;
  artifactHashes: Record<string, string>;
  sourceSnapshots: Record<string, string>;
  cases: Array<{ id: string; status: string; details: unknown }>;
};
type WindowObservation = {
  mode: string;
  samples: unknown[];
  p95Ms: number;
  inputServiceMs: number;
  focusRelease: string;
  exitCode: number;
  closeMs: number;
  failures: unknown[];
  skips: unknown[];
};
type Performance = {
  measurements: Awaited<ReturnType<typeof measureRuntime>>[];
  windows: WindowObservation[];
};
type Counts = { passed: number; failed: number; ignored: number };
type Regression = {
  report: string;
  ignored: Array<{ name: string; status: string; target: string }>;
  baselineCoverage: unknown[];
  runs: Array<{
    exit: number;
    summaries: Array<Counts & { filtered: number }>;
  }>;
};

mkdirSync('artifacts/engine-functional/r11-acceptance', { recursive: true });
const scratch = mkdtempSync(
  resolve('artifacts/engine-functional/r11-acceptance/run-'),
);
const plan = JSON.parse(
  readFileSync('docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'utf8'),
) as FunctionalPlan;
const round = plan.rounds[0];
const paths = round.tasks
  .slice(0, 5)
  .flatMap((t: { evidence: string[] }) => t.evidence);
const reports = paths.map((path: string) => ({
  path,
  report: JSON.parse(readFileSync(path, 'utf8')) as Report,
}));
const artifacts: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(scratch, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2));
  artifacts.push(path);
  return value;
}
function verify(path: string, report: Report) {
  assert.equal(report.status, 'PASS');
  assert.deepEqual(report.failures, []);
  assert.deepEqual(report.skips, []);
  assert.deepEqual(report.changedInputs, []);
  assert.equal(report.cases.length, 4);
  assert(report.cases.every((c) => c.status === 'PASS'));
  for (const [file, hash] of Object.entries(report.hashes)) {
    const actual =
      report.scope === 'BASELINE'
        ? resolve(dirname(path), report.sourceSnapshots[file])
        : file;
    assert.equal(hashFile(actual), hash, `${report.task}: stale ${file}`);
  }
  for (const [file, hash] of Object.entries(report.artifactHashes))
    assert.equal(hashFile(file), hash);
}
const inputs = [
  'scripts/check-engine-p71-acceptance.ts',
  'scripts/check-engine-functional-planning.ts',
  'scripts/engine/checked-evidence-digests.ts',
    'scripts/engine/planning-evidence-prefetch.ts',
    'scripts/engine/evidence-digest-worker.ts',
  'scripts/engine/rust-preservation.ts',
  'scripts/engine/closing-revalidation.ts',
  'scripts/engine/engine-receipt.ts',
  'scripts/engine/evidence.ts',
  'docs/design/R11-RUNTIME-CONTRACT.json',
  'docs/design/R10-RUST-ASSERTION-PRESERVATION.json',
  'docs/testing/R10-ARCHITECTURE-DEFERRED.json',
  ...paths,
  'target/release/game-runtime.exe',
  'target/release/ai-game-player.exe',
  'target/debug/game-runtime.exe',
  'target/debug/ai-game-player.exe',
  ...rustInputs(),
  ...retainedRustAssertions().files,
];
await runEngineGate(
  'R11',
  'r11-runtime-foundation/1',
  'P71-02',
  'ACCEPTANCE',
  [
    {
      id: 'P71-02-C1',
      run() {
        assert.equal(reports.length, 5);
        assert.equal(new Set(reports.map((r) => r.report.task)).size, 5);
        for (const entry of reports) verify(entry.path, entry.report);
        assert.deepEqual(
          reports.map((e) => e.report.task),
          ['P69-01', 'P69-02', 'P70-01', 'P70-02', 'P71-01'],
        );
        return raw('functional-case-coverage', {
          tasks: reports.map((e) => ({
            task: e.report.task,
            path: e.path,
            cases: e.report.cases.map((c) => c.id),
          })),
          requiredCases: 20,
          failures: [],
          skips: [],
          baselineIsNotFeatureQualification: true,
        });
      },
    },
    {
      id: 'P71-02-C2',
      run() {
        const scheduling = reports.find(
          (e) => e.report.task === 'P70-02',
        )!.report;
        const samples = scheduling.cases.find((c) => c.id === 'P70-02-C4')!
          .details as Performance;
        assert.equal(samples.measurements.length, contract.budgets.repetitions);
        for (const m of samples.measurements) {
          assert(m.worldWork);
          assert(m.p95 !== null && m.p99 !== null);
          assert(m.p95 <= contract.budgets.tickElapsedP95Ms);
          assert(m.p99 <= contract.budgets.tickElapsedP99Ms);
          assert(m.cpuMsPerTick <= contract.budgets.meanProcessCpuMsPerTick);
          assert(
            m.maxRssBytes <= contract.budgets.runtimePeakRssMiB * 1024 ** 2,
          );
          assert(
            m.warmRssGrowthBytes <=
              contract.budgets.warmRssGrowthMiB * 1024 ** 2,
          );
          assert.equal(m.worldWork.full_world_snapshots, 0);
          assert.equal(m.worldWork.full_world_snapshot_charge_bytes, 0);
          assert.equal(m.work.module_compilations, 16);
          assert.equal(m.worldWork.overflowed, false);
          assert.equal(m.timing.length, 600);
          assert.equal(m.worldWork.staged_component_clones, 512 * 720);
          assert.equal(m.worldWork.candidate_validations, 512 * 720);
          assert.equal(m.worldWork.query_candidates_visited, 512 * 720);
        }
        const normal = samples.windows.find((w) => w.mode === 'normal');
        const slow = samples.windows.find((w) => w.mode === 'slow');
        assert(normal && slow);
        assert.equal(normal.samples.length, 120);
        assert(normal.p95Ms <= contract.budgets.inputToVisibleP95Ms);
        assert.equal(normal.focusRelease, 'PASS');
        assert(
          slow.inputServiceMs <= contract.budgets.slowFixtureInputServiceP95Ms,
        );
        for (const w of [normal, slow]) {
          assert.equal(w.exitCode, 0);
          assert(w.closeMs <= contract.budgets.closeCompletionMaxMs);
          assert.deepEqual(w.failures, []);
          assert.deepEqual(w.skips, []);
        }
        return raw('reference-profile-qualification', {
          status: 'PASSED',
          identity: 'r11-reference-cpu-posted-window/1',
          budgets: contract.budgets,
          measurements: samples.measurements,
          windows: [normal, slow],
          scope:
            'Frozen 512x4 / 16 systems / Release reference CPU and posted Win32 input to composed pixels; no physical keyboard, scan-out, GPU frame budget or R18 long-run qualification',
          physicalInput: 'NOT_RUN',
          scanOut: 'NOT_RUN',
          completeEngineQualification: 'NOT_RUN',
        });
      },
    },
    {
      id: 'P71-02-C3',
      run() {
        const regression = verifiedRustRegression() as Regression;
        const preservation = retainedRustAssertions();
        assert.equal(preservation.retainedMacroAssertions, 4234);
        const originalNames = new Set(
          preservation.proof.map((item) => item.currentId.split('::').at(-2)),
        );
        const originalIgnored = regression.ignored.filter((item) =>
          originalNames.has(item.name.split('::').at(-1)),
        );
        assert.equal(originalIgnored.length, 102);
        const addedIgnored = regression.ignored.filter(
          (item) => !originalNames.has(item.name.split('::').at(-1)),
        );
        assert(
          regression.runs.every(
            (r) =>
              r.exit === 0 &&
              r.summaries.every((s) => s.failed === 0 && s.filtered === 0),
          ),
        );
        const counts = regression.runs
          .flatMap((r) => r.summaries)
          .reduce(
            (a, s) => ({
              passed: a.passed + s.passed,
              failed: a.failed + s.failed,
              ignored: a.ignored + s.ignored,
            }),
            { passed: 0, failed: 0, ignored: 0 },
          );
        const architecture = validateFrameworkSources();
        const deferred = JSON.parse(
          readFileSync('docs/testing/R10-ARCHITECTURE-DEFERRED.json', 'utf8'),
        );
        return raw('regression-and-preservation', {
          regressionReport: regression.report,
          counts,
          originalLibraryCoverage: regression.baselineCoverage,
          originalSourceProof: preservation,
          originalIgnoredUnaccepted: originalIgnored,
          addedIgnoredUnaccepted: addedIgnored,
          deferred,
          architecture,
          scope:
            'R11 required neutral CPU/posted-window cases have zero skips; original fixture/device ignores remain unaccepted for the whole Goal',
          lineEndingNormalization:
            'CRLF to LF only; string contents and assertion order otherwise retained',
        });
      },
    },
    {
      id: 'P71-02-C4',
      run() {
        const consistency = spawnSync(
          'node',
          [
            'scripts/check-engine-functional-planning.ts',
            ...closingRevalidationArguments(plan, 'P71-02'),
          ],
          { encoding: 'utf8', windowsHide: true, timeout: 30000 },
        );
        raw('current-board-consistency', {
          selfEvidencePendingReplacement: round.status === 'PASSED',
          scope:
            round.status === 'PASSED'
              ? 'Current implementation evidence validated; selected prior closing receipts remain provisional until replacement and strict batch validation'
              : 'Strict canonical consistency',
          exit: consistency.status,
          stdout: consistency.stdout,
          stderr: consistency.stderr,
        });
        assert.equal(
          consistency.status,
          0,
          consistency.stdout + consistency.stderr,
        );
        const delivery = reports.find(
          (e) => e.report.task === 'P71-01',
        )!.report;
        assert(delivery.cases.every((c) => c.status === 'PASS'));
        assert.equal(
          hashFile('sdk/game-sdk/game-sdk.d.ts'),
          contract.sdk.declarationSha256,
        );
        return raw('closure-ready', {
          identity: round.identity,
          completedCasesAfterThisGate: 24,
          layers: {
            engine: 'PASS',
            compiler: 'PASS',
            guestSdk: 'PASS',
            studioWorker: 'PASS',
            player: 'PASS',
            humanAiTransactionsAndLiveDiagnostics: 'PASS',
          },
          referenceProfile: 'r11-reference-cpu-posted-window/1',
          ownerAccepted: false,
          next: 'P72-01 freeze R12 space/resource contract',
          scope:
            'Evidence first; canonical plan/checklist/roadmap closure applies only after this report passes, followed by a rendered board check. No full engine or R18 qualification.',
        });
      },
    },
  ],
  inputs,
  () => artifacts,
);
