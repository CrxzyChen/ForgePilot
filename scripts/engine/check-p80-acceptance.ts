import { verifyR13R14IgnoreLedger } from './r13-r14-ignore-ledger.ts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import contract from '../../docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json' with { type: 'json' };
import type { FunctionalPlan } from '../../lib/engine-development.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import { createMotionWindowFixture } from './motion-window-fixture.ts';
import { verifyEngineReceipt } from './engine-receipt.ts';
import { closingRevalidationArguments } from './closing-revalidation.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { processObservation, referenceMachine } from './reference-machine.ts';
import { percentile } from './runtime-measurement.ts';
import { retainedRustAssertions } from './rust-preservation.ts';
import {
  verifiedRustRegression,
  rustInputs,
} from '../r10/architecture-rust-regression.ts';
import { validateFrameworkSources } from '../r10/architecture-guard.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';

const plan = readJson<FunctionalPlan>(
  'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
);
const round = plan.rounds.find((r) => r.code === 'R14')!;
const paths = round.tasks.slice(0, 5).flatMap((t) => t.evidence);
mkdirSync('artifacts/engine-functional/r14-acceptance', { recursive: true });
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r14-acceptance/run-'),
);
const runtime = resolve('target/release/game-runtime.exe');
const artifacts: string[] = [];
const fixtures = [0, 1].map((index) => {
  const directory = join(output, 'dimension-' + index);
  mkdirSync(directory);
  return createMotionWindowFixture(directory, index);
});
function raw(name: string, value: unknown) {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  artifacts.push(path);
  return value;
}
function receipt(task: string) {
  const path = paths.find((p) => readJson<{ task: string }>(p).task === task);
  assert(path, 'Missing task evidence ' + task);
  return verifyEngineReceipt(path, contract.identity);
}
await runEngineGate(
  'R14',
  contract.identity,
  'P80-02',
  'ACCEPTANCE',
  [
    {
      id: 'P80-02-C1',
      run() {
        assert.equal(paths.length, 5);
        const receipts = paths.map((path) =>
          verifyEngineReceipt(path, contract.identity),
        );
        assert.deepEqual(
          receipts.map((r) => r.task),
          ['P78-01', 'P78-02', 'P79-01', 'P79-02', 'P80-01'],
        );
        assert.equal(
          new Set(receipts.flatMap((r) => r.cases.map((c) => c.id))).size,
          20,
        );
        return raw('functional-coverage', {
          requiredCases: 20,
          receipts: paths,
          failures: [],
          skips: [],
          scope:
            'Frozen selected 2D/3D physics and 3D navigation, complete native saves and two delivery hosts only',
          originalAll64CrossArrival: 'FAILED_NOT_ACCEPTED',
          boundedBlockedTaskFailure:
            'ACCEPTED_NO_CROWD_OR_AUTOMATIC_COLLIDER_REGISTRATION',
          baselineIsNotFeatureQualification: true,
        });
      },
    },
    {
      id: 'P80-02-C2',
      async run() {
        const hardware = referenceMachine();
        assert.equal(hardware.id, contract.budgets.referenceMachineId);
        // The implementation receipts validate every raw 600-Tick sample,
        // original scale, three repetitions, work counters and Release Player.
        const physics = receipt('P79-01').cases[3]!.details;
        const navigation = receipt('P79-02').cases[3]!.details;
        assert(physics && navigation);
        const rows = [];
        for (const [index, fixture] of fixtures.entries()) {
          for (const mode of ['direct', 'worker'] as const) {
            for (let repetition = 1; repetition <= 3; repetition++) {
              const saveRoot = join(
                output,
                `slots-${index}-${mode}-${repetition}`,
              );
              const store = new PlayerSaveStore(
                saveRoot,
                'fixture:r14-closing',
              );
              const start = performance.now();
              const session =
                mode === 'direct'
                  ? await NativeProjectSession.open(fixture.root, runtime, {
                      render: false,
                    })
                  : await NativeSessionHost.open(fixture.root, runtime, {
                      persistence: {
                        root: saveRoot,
                        gameId: 'fixture:r14-closing',
                      },
                      render: false,
                    });
              const coldReadyMs = performance.now() - start;
              assert(coldReadyMs <= contract.budgets.coldReadyMaxMs);
              const save = async (slot: string) =>
                mode === 'direct'
                  ? (session as NativeProjectSession).savePersistent(
                      store,
                      slot,
                    )
                  : (session as NativeSessionHost).savePersistent(slot);
              const load = async (slot: string) =>
                mode === 'direct'
                  ? (session as NativeProjectSession).loadPersistent(
                      store,
                      slot,
                    )
                  : (session as NativeSessionHost).loadPersistent(slot);
              let closeMs = 0;
              try {
                const reply = await session.advance([
                  [],
                  [{ action: 'motion:action', value: 1, phase: 'value' }],
                ]);
                assert.equal(reply.failure, null);
                const warm = processObservation(session.pid!);
                const saves: number[] = [],
                  restores: number[] = [],
                  inputs: number[] = [];
                for (let cycle = 0; cycle < 10; cycle++) {
                  const saving = performance.now();
                  await save('slot-0');
                  saves.push(performance.now() - saving);
                  const loading = performance.now();
                  assert.equal((await load('slot-0')).status, 'loaded');
                  restores.push(performance.now() - loading);
                  await save('slot-1');
                  assert.deepEqual(store.read('slot-1'), store.read('slot-0'));
                  const dispatch = performance.now();
                  const next = await session.advance([
                    [
                      {
                        action: 'motion:action',
                        value: cycle % 2,
                        phase: 'value',
                      },
                    ],
                  ]);
                  inputs.push(performance.now() - dispatch);
                  assert.equal(next.failure, null);
                }
                const final = processObservation(session.pid!);
                assert(
                  final.peakRssBytes <=
                    contract.budgets.runtimePeakRssMiB * 1024 ** 2,
                );
                assert(
                  final.rssBytes - warm.rssBytes <=
                    contract.budgets.postCycleRssGrowthMiB * 1024 ** 2,
                );
                assert(
                  percentile(saves, 0.95) <= contract.budgets.saveRestoreP95Ms,
                );
                assert(
                  percentile(restores, 0.95) <=
                    contract.budgets.saveRestoreP95Ms,
                );
                assert(
                  percentile(inputs, 0.95) <=
                    contract.budgets.inputServiceP95Ms,
                );
                rows.push({
                  index,
                  mode,
                  repetition,
                  coldReadyMs,
                  saves,
                  restores,
                  inputs,
                  warm,
                  final,
                });
              } finally {
                const closing = performance.now();
                await session.close();
                closeMs = performance.now() - closing;
                assert(closeMs <= contract.budgets.closeMaxMs);
                if (mode === 'direct')
                  assert.equal(
                    (session as NativeProjectSession).transportResidency
                      .childProcesses,
                    0,
                  );
                else
                  assert.equal(
                    (session as NativeSessionHost).residency.native,
                    0,
                  );
                raw(`close-${index}-${mode}-${repetition}`, {
                  closeMs,
                  worldsAfterClose: 0,
                });
                await NativeSessionHost.shutdownIdleWorkers();
              }
            }
          }
        }
        assert.equal(rows.length, 12);
        return raw('reference-motion-qualification', {
          identity: 'r14-reference-cpu-motion-lifecycle/1',
          status: 'PASSED',
          hardware,
          physics,
          navigation,
          rows,
          lifecycleCycles: 120,
          scope:
            'Frozen reference CPU, bounded successful work, native process residency, cold/close, complete save/restore and host input dispatch only',
          performanceSamples:
            'Current bound implementation receipts retain original120 warm+600 measured, three repetitions, batches1/4/8 and counters-off parity',
          wholeFrameQualification: 'R18_NOT_RUN',
          physicalKeyboard: 'NOT_RUN',
          photonLatency: 'NOT_RUN',
          crowdAvoidance: 'NOT_IMPLEMENTED',
          automaticColliderRegistration: 'NOT_IMPLEMENTED',
          crossHostSaveInterchange: 'NOT_IMPLEMENTED',
          externalIoRollback: 'NOT_IMPLEMENTED',
        });
      },
    },
    {
      id: 'P80-02-C3',
      run() {
        const regression = verifiedRustRegression(),
          preservation = retainedRustAssertions();
        assert.equal(preservation.proof.length, 677);
        assert.equal(preservation.retainedMacroAssertions, 4234);
        const ignored = verifyR13R14IgnoreLedger(regression.ignored);
        assert.equal(ignored.historical.length, 104);
        assert(
          regression.runs.every(
            (r: {
              exit: number;
              summaries: Array<{ failed: number; filtered: number }>;
            }) =>
              r.exit === 0 &&
              r.summaries.every((s) => s.failed === 0 && s.filtered === 0),
          ),
        );
        artifacts.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        const integrations = receipt('P80-01');
        const screenshotPaths = Object.keys(integrations.artifactHashes).filter(
          (p) => /studio-[01]\.png$/u.test(p),
        );
        assert.equal(screenshotPaths.length, 4);
        return raw('regression-and-original-identities', {
          regression: regression.report,
          preservation,
          globalIgnoredUnaccepted: regression.ignored,
          ignoredIdentityLedger: ignored,
          architecture: validateFrameworkSources(),
          actualStudioScreenshots: screenshotPaths,
          originalAll64CrossArrival: 'FAILED_NOT_ACCEPTED',
          scope:
            'Required selected cases passed; original ignores and historical failures remain unaccepted',
        });
      },
    },
    {
      id: 'P80-02-C4',
      run() {
        assert.equal(
          hashFile(contract.sdk.declaration),
          contract.sdk.declarationSha256,
        );
        const run = spawnSync(
          process.execPath,
          [
            'scripts/check-engine-functional-planning.ts',
            ...closingRevalidationArguments(plan, 'P80-02'),
          ],
          {
            encoding: 'utf8',
            windowsHide: true,
            timeout: 60000,
            maxBuffer: 8 * 1024 ** 2,
          },
        );
        raw('board-consistency', {
          exit: run.status,
          stdout: run.stdout,
          stderr: run.stderr,
        });
        assert.equal(run.status, 0, run.stdout + run.stderr);
        return raw('closure-ready', {
          completedCasesAfterThisGate: 24,
          ownerAccepted: false,
          qualification: 'PER_CASE_SCOPE_ONLY',
          layers: {
            engine:
              'RESIDENT_SELECTED_SOLVER_BOUNDED_NAVIGATION_AND_TERMINAL_FOLLOW',
            compiler:
              'EXPLICIT_PHYSICS2_RESTITUTION_AND_3D_NAVIGATION_ADMISSION',
            guestSdk:
              'EXISTING_CHECKED_SEMANTIC_QUERY_MOTION_NAVIGATION_OPERATIONS',
            studio: 'REAL_WORKER_NATIVE_HOST_AND_ELECTRON_2D_3D_RENDER',
            player:
              'EXPORTED_RELEASE_PACKAGE_MATCHED_PHYSICS_NAVIGATION_AND_POSTED_FOCUS_RELEASE',
            humanAi:
              'SHARED_COMMANDS_APPROVAL_TRANSACTION_AND_ACTUAL_BROKER_TRACE',
          },
          unavailable: contract.excludes,
          originalAll64CrossArrival: 'FAILED_NOT_ACCEPTED',
          next: 'P81-01 freeze R15 rendering/animation contract',
        });
      },
    },
  ],
  [
    'scripts/engine/check-p80-acceptance.ts',
    'scripts/engine/engine-receipt.ts',
    'scripts/engine/closing-revalidation.ts',
    'scripts/engine/evidence.ts',
    'scripts/engine/motion-window-fixture.ts',
    'scripts/engine/motion-fixture.ts',
    'scripts/engine/reference-machine.ts',
    'scripts/engine/runtime-measurement.ts',
    'scripts/engine/rust-preservation.ts',
    'scripts/engine/r13-r14-ignore-ledger.ts',
    'docs/design/R13-R14-RUST-IGNORE-LEDGER-ADDENDUM.json',
    'scripts/check-engine-functional-planning.ts',
    'docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json',
    'scripts/engine/checked-evidence-digests.ts',
    'scripts/engine/planning-evidence-prefetch.ts',
    'scripts/engine/evidence-digest-worker.ts',
    'docs/design/R14-PHYSICS-CONTENT-V2.json',
    'docs/design/R14-NAVIGATION-FOLLOW-CONTRACT.json',
    'docs/design/R10-RUST-ASSERTION-PRESERVATION.json',
    contract.sdk.declaration,
    runtime,
    'target/release/ai-game-player.exe',
    ...paths,
    ...rustInputs(),
    ...nativeRuntimeEvidenceSources(),
    ...fixtures.flatMap((f) => f.files),
    ...readdirSync('templates/sdk', { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name)),
  ],
  () => artifacts,
);
