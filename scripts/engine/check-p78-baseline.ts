import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import contract from '../../docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json' with { type: 'json' };
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { createMotionFixture } from './motion-fixture.ts';
import {
  measureMotionRuntime,
  motionBudgetObservations,
} from './motion-measurement.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import { referenceMachine } from './reference-machine.ts';

mkdirSync('artifacts/engine-functional/r14-baseline', { recursive: true });
const scratch = mkdtempSync(
  resolve('artifacts/engine-functional/r14-baseline/run-'),
);
const fixture = createMotionFixture(scratch),
  runtime = resolve('target/release/game-runtime.exe'),
  player = resolve('target/release/ai-game-player.exe');
const artifacts: string[] = [];
const raw = <T>(name: string, value: T): T => {
  const file = join(scratch, name + '.json');
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
  artifacts.push(file);
  return value;
};
const measurements: Awaited<ReturnType<typeof measureMotionRuntime>>[] = [];
const command = (args: string[], name: string) => {
  const result = spawnSync(player, args, {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 120000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return raw(name, {
    command: [player, ...args],
    exit: result.status,
    error: result.error?.message,
    stdout: result.stdout,
    stderr: result.stderr,
  });
};
await runEngineGate(
  'R14',
  contract.identity,
  'P78-02',
  'BASELINE',
  [
    {
      id: 'P78-02-C1',
      run() {
        assert.equal(fixture.definitions.length, 2);
        for (const [index, d] of fixture.definitions.entries()) {
          assert.equal(d.command.physics!.world.bodies.length, 256);
          assert.equal(d.command.components.length, 768);
          assert.equal(
            d.command.navigation?.agents.length ?? 0,
            index === 1 ? 64 : 0,
          );
          assert.equal(d.command.seed, 1401);
        }
        assert.equal(fixture.frames.length, 720);
        assert.equal(fixture.frames.slice(120).length, 600);
        const verification = command(
          ['--package', fixture.packagePath, '--verify'],
          'player-admission',
        );
        assert.equal(
          verification.exit,
          0,
          verification.stdout + verification.stderr,
        );
        assert.equal(JSON.parse(verification.stdout).ok, true);
        return raw('immutable-fixture', {
          contract: contract.version,
          fixture: contract.fixture,
          hashes: Object.fromEntries(
            fixture.files.map((f) => [f, hashFile(f)]),
          ),
          scope:
            'Source/fixture and actual Player package admission, not runtime qualification',
        });
      },
    },
    {
      id: 'P78-02-C2',
      async run() {
        const observations = [];
        for (let sceneIndex = 0; sceneIndex < 2; sceneIndex++) {
          const m = await measureMotionRuntime(
            fixture,
            runtime,
            scratch,
            sceneIndex,
            8,
            true,
            0,
          );
          measurements.push(m);
          artifacts.push(m.raw);
          observations.push({
            sceneIndex,
            status: m.status,
            failure: m.failure,
            committedTicks: m.committedTicks,
            budget: motionBudgetObservations(m),
          });
        }
        const request = join(scratch, 'player-request.json'),
          output = join(scratch, 'player-observation.json');
        writeFileSync(request, JSON.stringify({ ticks: 720, inputs: [] }));
        artifacts.push(request);
        const playerRun = command(
          [
            '--package',
            fixture.packagePath,
            '--observe-runtime',
            output,
            '--request',
            request,
          ],
          'player-runtime',
        );
        if (playerRun.exit === 0) artifacts.push(output);
        return raw('failure-baseline', {
          observations,
          playerRun,
          gaps: contract.gapsBeforeBaseline,
          physicsAndNavigationCounters: 'NOT_EXPOSED_BY_CURRENT_SESSION_DTO',
          requiredLater: contract.fixture.scenarios,
          status: 'BASELINE_RECORDED',
          qualification: 'NOT_RUN',
        });
      },
    },
    {
      id: 'P78-02-C3',
      async run() {
        const equivalence = [];
        for (let sceneIndex = 0; sceneIndex < 2; sceneIndex++) {
          const rows = [];
          for (const [batch, observed] of [
            [1, true],
            [4, true],
            [8, false],
          ] as const) {
            console.log(
              `R14 baseline scene=${sceneIndex} batch=${batch} counters=${observed}`,
            );
            const m = await measureMotionRuntime(
              fixture,
              runtime,
              scratch,
              sceneIndex,
              batch,
              observed,
              0,
            );
            measurements.push(m);
            rows.push(m);
            artifacts.push(m.raw);
          }
          const successful = rows.filter((m) => m.status === 'PASS');
          if (successful.length === rows.length)
            assert(
              successful.every((m) => m.stateHash === successful[0]!.stateHash),
              'Batch/diagnostics changed complete saved state',
            );
          equivalence.push({
            sceneIndex,
            status:
              successful.length === rows.length
                ? 'PASS'
                : 'NOT_RUN_DUE_TO_RECORDED_RUNTIME_FAILURE',
            rows: rows.map((m) => ({
              batch: m.batch,
              observed: m.observed,
              status: m.status,
              failure: m.failure,
              stateHash: m.stateHash,
            })),
          });
          for (let repetition = 1; repetition <= 3; repetition++) {
            console.log(
              `R14 baseline scene=${sceneIndex} repetition=${repetition}`,
            );
            const m = await measureMotionRuntime(
              fixture,
              runtime,
              scratch,
              sceneIndex,
              8,
              true,
              repetition,
            );
            measurements.push(m);
            artifacts.push(m.raw);
          }
        }
        return raw('raw-work-timing-equivalence', {
          equivalence,
          measurements,
          budgetObservations: measurements.map((m) => ({
            sceneIndex: m.sceneIndex,
            repetition: m.repetition,
            budget: motionBudgetObservations(m),
          })),
          scope:
            'Actual failures and missing counters are retained. Baseline evidence acceptance does not establish implementation or performance acceptance.',
        });
      },
    },
    {
      id: 'P78-02-C4',
      run() {
        assert(contract.frozen);
        assert.deepEqual(contract.remainingDecisions, []);
        const hardware = referenceMachine();
        assert.equal(hardware.id, contract.budgets.referenceMachineId);
        assert.equal(contract.fixture.repetitions, 3);
        for (const sceneIndex of [0, 1])
          assert.deepEqual(
            measurements
              .filter((m) => m.sceneIndex === sceneIndex && m.repetition > 0)
              .map((m) => m.repetition),
            [1, 2, 3],
          );
        return raw('frozen-budget-profile', {
          hardware,
          profile: 'Release',
          fixture: contract.fixture,
          budgets: contract.budgets,
          measurementStatuses: measurements.map((m) => ({
            sceneIndex: m.sceneIndex,
            batch: m.batch,
            repetition: m.repetition,
            status: m.status,
            committedTicks: m.committedTicks,
          })),
          qualification: 'NOT_RUN',
          scope:
            'Frozen budget and reproducible failure baseline; no automatic qualification of failed or unmeasured paths',
        });
      },
    },
  ],
  [
    'docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json',
    'scripts/engine/check-p78-baseline.ts',
    'scripts/engine/motion-fixture.ts',
    'scripts/engine/motion-measurement.ts',
    'scripts/engine/evidence.ts',
    'scripts/engine/reference-machine.ts',
    runtime,
    player,
    ...nativeRuntimeEvidenceSources(),
    ...fixture.files,
  ],
  () => artifacts,
);
