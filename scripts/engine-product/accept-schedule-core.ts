import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { sourceModuleFiles } from '../r10/architecture-source-imports.ts';

const base = resolve('artifacts/engine-product/N01');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'acceptance-'));
const rust = verifiedRustRegression();
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const paths = [
  ...new Set([
    'docs/development/contracts/N01-HOST-SCHEDULE.md',
    'artifacts/engine-product/N01/failure-baseline.json',
    'scripts/engine-product/accept-schedule-core.ts',
    'scripts/engine-product/check-host-schedule.ts',
    'scripts/engine-product/check-host-protocol.ts',
    'scripts/engine-product/check-studio-schedule.ts',
    'scripts/engine-product/prepare-schedule-window.ts',
    'scripts/engine-product/check-player-window.py',
    'scripts/engine/runtime-fixture.ts',
    'scripts/engine/runtime-window-fixture.ts',
    ...[
      'studio/runtime-host',
      'studio/workspace',
      'studio/contracts',
      'studio/compiler',
      'studio/presentation',
      'studio/resource-validation',
    ].flatMap(sourceModuleFiles),
  ]),
];
const hashes = Object.fromEntries(paths.map((p) => [p, hash(p)]));
const runs: { command: string[]; exit: number | null; log: string }[] = [];
function run(executable: string, args: string[]) {
  const result = spawnSync(executable, args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const log = join(output, `${runs.length}.log`);
  writeFileSync(log, result.stdout + result.stderr);
  runs.push({ command: [executable, ...args], exit: result.status, log });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result.stdout.trim();
}
const criteria = [
  {
    id: 'N01-01-A1',
    status: 'NOT_RUN',
    basis:
      'One runtime policy; Player adapter checked against its exact injected timeline; real Studio port and lifecycle use that library.',
  },
  {
    id: 'N01-01-A2',
    status: 'NOT_RUN',
    basis:
      'Single-flight and ordered native worker/input assertions, plus real protocol duplicate/stale permit rejection.',
  },
  {
    id: 'N01-01-A3',
    status: 'NOT_RUN',
    basis:
      'Pre-implementation failure baseline and frozen 2-step/1ms/100ms policy; injected boundary, overload and explicit recovery checks.',
  },
];
const report: Record<string, unknown> = {
  identity: 'engine-product-schedule-core-acceptance/1',
  task: 'N01-01',
  status: 'FAIL',
  rustReport: rust.report,
  hashes: { ...rust.hashes, ...rust.binaries, ...hashes },
  runs,
  criteria,
  qualification: 'NOT_RUN',
  remaining: [
    'N01-02 independent normal dispatch versus window/presentation consumption',
    'N01-03 complete slow Tick, focus loss, replacement and terminal input coverage',
    'N02 bounded presentation and reliable output delivery',
  ],
  ignored: rust.ignored,
};
try {
  const required = [
    'early_wake_and_single_flight_preserve_accumulated_deadline',
    'catch_up_yields_and_overload_preserves_debt',
    'pause_step_restore_and_failure_have_explicit_boundaries',
    'player_clock_adapter_matches_shared_core_under_late_wakes',
    'native_worker_commits_ordered_ticks_and_closes_inflight_guest',
    'native_window_poll_is_nonblocking_bounded_and_stops_at_capture_tick',
    'native_window_overload_retains_input_until_explicit_step_recovery',
  ];
  for (const name of required)
    assert(
      rust.runs
        .flatMap((r: { cases: { name: string; status: string }[] }) => r.cases)
        .some(
          (c: { name: string; status: string }) =>
            c.name.endsWith('::' + name) && c.status === 'ok',
        ),
      name,
    );
  report.requiredRustCases = required;
  for (const script of [
    'check-host-protocol.ts',
    'check-host-schedule.ts',
    'check-studio-schedule.ts',
  ])
    run(process.execPath, ['scripts/engine-product/' + script]);
  const windowOutput = run(process.execPath, [
    'scripts/engine-product/prepare-schedule-window.ts',
  ]);
  run('python', [
    '-X',
    'utf8',
    'scripts/engine-product/check-player-window.py',
    windowOutput,
  ]);
  report.playerWindow = join(windowOutput, 'result.json');
  const window = JSON.parse(
    readFileSync(join(windowOutput, 'result.json'), 'utf8'),
  );
  assert.equal(window.status, 'PASS');
  assert.equal(window.checks.length, 3);
  const fixture = JSON.parse(
    readFileSync(join(windowOutput, 'fixture.json'), 'utf8'),
  );
  report.fixtureHashes = Object.fromEntries(
    fixture.files.map((p: string) => [p, hash(p)]),
  );
  assert.deepEqual(
    Object.fromEntries(paths.map((p) => [p, hash(p)])),
    hashes,
    'Source changed during acceptance',
  );
  verifiedRustRegression();
  criteria.forEach((c) => {
    c.status = 'PASS';
  });
  report.status = 'PASS';
} catch (error) {
  report.error = String(error);
} finally {
  report.artifactHashes = Object.fromEntries(
    runs.map((r) => [r.log, hash(r.log)]),
  );
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
}
console.log({ status: report.status, output, criteria });
assert.equal(report.status, 'PASS', output);
