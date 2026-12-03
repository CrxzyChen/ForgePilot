import { verifyR13R14IgnoreLedger } from './r13-r14-ignore-ledger.ts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import contract from '../../docs/design/R13-SCENE-PERSISTENCE-CONTRACT.json' with { type: 'json' };
import type { FunctionalPlan } from '../../lib/engine-development.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { verifyEngineReceipt } from './engine-receipt.ts';
import { closingRevalidationArguments } from './closing-revalidation.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { createSceneSaveFixture } from './scene-save-fixture.ts';
import { measureR13PlayerJourney } from './r13-player-measurement.ts';
import { r13PlayerBinary } from './r13-player-journey.ts';
import { referenceMachine } from './reference-machine.ts';
import { percentile } from './runtime-measurement.ts';
import {
  sceneRuntimeBudgets,
  type measureSceneSaveRuntime,
} from './scene-save-measurement.ts';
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
const round = plan.rounds.find((r) => r.code === 'R13')!;
const paths = round.tasks.slice(0, 5).flatMap((t) => t.evidence);
mkdirSync('artifacts/engine-functional/r13-acceptance', { recursive: true });
const scratch = mkdtempSync(
  resolve('artifacts/engine-functional/r13-acceptance/run-'),
);
const fixture = createSceneSaveFixture(scratch);
const runtime = resolve('target/release/game-runtime.exe');
const artifacts: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(scratch, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  artifacts.push(path);
  return value;
}
function receipt(task: string) {
  const path = paths.find((p) => readJson<{ task: string }>(p).task === task);
  assert(path, `${task}: evidence not installed`);
  return verifyEngineReceipt(path, contract.identity);
}
function rawArtifact<T>(task: string, name: string) {
  const path = Object.keys(receipt(task).artifactHashes).find((p) =>
    p.endsWith(name + '.json'),
  );
  assert(path, `${task}: missing ${name}`);
  return readJson<T>(path);
}
await runEngineGate(
  'R13',
  contract.identity,
  'P77-02',
  'ACCEPTANCE',
  [
    {
      id: 'P77-02-C1',
      run() {
        assert.equal(paths.length, 5);
        const receipts = paths.map((p) =>
          verifyEngineReceipt(p, contract.identity),
        );
        assert.deepEqual(
          receipts.map((r) => r.task),
          ['P75-01', 'P75-02', 'P76-01', 'P76-02', 'P77-01'],
        );
        return raw('functional-coverage', {
          requiredCases: 20,
          receipts: paths,
          cases: receipts.flatMap((r) => r.cases.map((c) => c.id)),
          failures: [],
          skips: [],
          scope:
            'frozen current SDK /2 and selected 2D, physics2D, physics3D/navigation fixtures only',
          historicalFailureBaselineIsNotFeatureQualification: true,
        });
      },
    },
    {
      id: 'P77-02-C2',
      async run() {
        const hardware = referenceMachine();
        assert.equal(hardware.id, contract.budgets.referenceMachineId);
        const save = rawArtifact<{
          saveP95: number;
          restoreP95: number;
          measurements: Array<
            Awaited<ReturnType<typeof measureSceneSaveRuntime>>
          >;
          slowIo: {
            injectedMs: number;
            hostEventServiceP95Ms: number;
            closeMs: number;
            terminal: string;
          };
        }>('P76-01', 'save-cost-isolation-and-budgets');
        assert.equal(save.measurements.length, 18);
        for (let scene = 0; scene < 3; scene++) {
          const repeated = save.measurements.filter(
            (m) => m.sceneIndex === scene && m.repetition > 0,
          );
          assert.equal(repeated.length, 3);
          assert.deepEqual(
            repeated.map((m) => m.repetition),
            [1, 2, 3],
          );
          for (const m of save.measurements.filter(
            (m) => m.sceneIndex === scene,
          )) {
            assert.equal(m.timing.length, 600);
            assert(Object.values(sceneRuntimeBudgets(m)).every(Boolean));
          }
        }
        assert(save.saveP95 <= contract.budgets.saveCompletionP95Ms);
        assert(save.restoreP95 <= contract.budgets.restoreCompletionP95Ms);
        assert.equal(save.slowIo.injectedMs, 5000);
        assert(
          save.slowIo.hostEventServiceP95Ms <=
            contract.budgets.inputServiceP95Ms,
        );
        assert(save.slowIo.closeMs <= contract.budgets.closeMaxMs);
        assert.equal(save.slowIo.terminal, 'NATIVE_LIFECYCLE_CLOSED');
        const scenes = rawArtifact<Array<{ mode: string; elapsedMs: number }>>(
          'P76-02',
          'scene-cycles',
        );
        for (const mode of ['direct', 'worker']) {
          const rows = scenes.filter((r) => r.mode === mode);
          assert.equal(rows.length, 30);
          assert(
            percentile(
              rows.map((r) => r.elapsedMs),
              0.95,
            ) <= contract.budgets.sceneSwitchCompletionP95Ms,
          );
        }
        const coldHosts = [];
        for (const mode of ['direct', 'worker'] as const)
          for (let scene = 0; scene < 3; scene++) {
            const start = performance.now();
            const session =
              mode === 'direct'
                ? await NativeProjectSession.open(fixture.root, runtime, {
                    manifestPath: fixture.manifests[scene],
                  })
                : await NativeSessionHost.open(fixture.root, runtime, {
                    manifestPath: fixture.manifests[scene],
                  });
            const coldReadyMs = performance.now() - start;
            try {
              assert.equal(session.tick, 0);
            } finally {
              const started = performance.now();
              await session.close();
              const closeMs = performance.now() - started;
              coldHosts.push({ mode, scene, coldReadyMs, closeMs });
              assert(coldReadyMs <= contract.budgets.coldSceneReadyMaxMs);
              assert(closeMs <= contract.budgets.closeMaxMs);
              await NativeSessionHost.shutdownIdleWorkers();
            }
          }
        const player = await measureR13PlayerJourney(
          fixture,
          join(scratch, 'player-measurement'),
        );
        artifacts.push(...player.artifacts);
        for (const ms of player.report.coldReadyMs)
          assert(ms <= contract.budgets.coldSceneReadyMaxMs);
        for (const ms of player.report.closeMs)
          assert(ms <= contract.budgets.closeMaxMs);
        for (const [key, budget] of [
          ['elapsedMs', contract.budgets.sceneSwitchCompletionP95Ms],
          ['saveMs', contract.budgets.saveCompletionP95Ms],
          ['loadMs', contract.budgets.restoreCompletionP95Ms],
        ] as const)
          assert(
            percentile(
              player.report.rows.map((r) => r[key]),
              0.95,
            ) <= budget,
          );
        assert(
          player.memory.final!.peakRssBytes <=
            contract.budgets.playerPeakRssMiB * 1024 ** 2,
        );
        assert(
          player.memory.final!.rssBytes - player.memory.warm!.rssBytes <=
            contract.budgets.postCycleRssGrowthMiB * 1024 ** 2,
        );
        const f03 = rawArtifact<{
          publicClonedComponents: number;
          internalAdditionalCopies: number;
        }>('P76-01', 'F03-copy-attribution');
        assert.equal(f03.publicClonedComponents, 512);
        assert.equal(f03.internalAdditionalCopies, 0);
        return raw('reference-scene-persistence-qualification', {
          hardware,
          coldHosts,
          save,
          player,
          sceneCycleEvidence: paths.find(
            (p) => readJson<{ task: string }>(p).task === 'P76-02',
          ),
          identity: 'r13-reference-cpu-persistence-lifecycle/1',
          status: 'PASSED',
          scope:
            'frozen CPU/world/save/restore/scene/queue/host-dispatch/process-residency budgets only',
          coldScope:
            'fresh native world and VM; fixture export already prepared source definitions; Worker source loading inside measured open',
          wholeFrameQualification: 'R18_NOT_RUN',
          physicalInput: 'NOT_RUN',
          audioDevice: 'NOT_RUN',
          externalIoRollback: 'NOT_IMPLEMENTED',
          crossHostSaveInterchange: 'NOT_IMPLEMENTED',
        });
      },
    },
    {
      id: 'P77-02-C3',
      run() {
        const regression = verifiedRustRegression();
        const preservation = retainedRustAssertions();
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
        const playerLogs = Object.keys(receipt('P77-01').artifactHashes).filter(
          (p) => /(?:writer|reader)-command\.json$/u.test(p),
        );
        assert.equal(playerLogs.length, 2);
        for (const path of playerLogs) {
          const log = readJson<{ exit: number; stdout: string }>(path);
          assert.equal(log.exit, 0);
          assert.match(log.stdout, /1 passed; 0 failed; 0 ignored/u);
        }
        return raw('regression-and-original-identities', {
          regression: regression.report,
          preservation,
          globalIgnoredUnaccepted: regression.ignored,
          ignoredIdentityLedger: ignored,
          explicitlyExecutedPlayerProofs: playerLogs,
          architecture: validateFrameworkSources(),
          scope:
            'original ignores and historical failures remain unchanged; only explicitly executed required R13 cases are accepted',
        });
      },
    },
    {
      id: 'P77-02-C4',
      run() {
        assert.equal(
          hashFile(contract.sdk.declaration),
          contract.sdk.declarationSha256,
        );
        const run = spawnSync(
          process.execPath,
          [
            'scripts/check-engine-functional-planning.ts',
            ...closingRevalidationArguments(plan, 'P77-02'),
          ],
          {
            encoding: 'utf8',
            windowsHide: true,
            timeout: 30000,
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
          layers: {
            engine:
              'COMPLETE_SELECTED_EXECUTION_CHECKPOINT_AND_ORDERED_SCENE_REPLACEMENT',
            compiler: 'VERSIONED_SOURCE_AND_THREE_SCENE_CATALOG_ADMISSION',
            guestSdk: 'EXISTING_CHECKED_MAILBOX_REQUESTS_NO_NEW_PUBLIC_METHODS',
            studio: 'ACTUAL_WORKER_SAME_SELECTED_SCENE_LOAD_AND_CATALOG_SWITCH',
            player:
              'ACTUAL_EXPORTED_PACKAGE_WORKER_SAVED_CATALOG_SCENE_RESTORE',
            humanAi:
              'SHARED_COMMAND_OWNER_REVIEW_APPROVAL_TRANSACTION_AND_DURABLE_REVIEW_AUDIT',
          },
          qualification: 'PER_CASE_SCOPE_ONLY',
          unavailable: contract.excludes,
          next: 'P78-01 freeze R14 physics/navigation contract',
          scope:
            'update canonical progress only after this receipt passes; historical failures and whole-frame limitations remain explicit',
        });
      },
    },
  ],
  [
    'scripts/engine/check-p77-acceptance.ts',
    'scripts/engine/engine-receipt.ts',
    'scripts/engine/closing-revalidation.ts',
    'scripts/engine/r13-player-measurement.ts',
    'scripts/engine/r13-player-journey.ts',
    'scripts/engine/scene-save-fixture.ts',
    'scripts/engine/scene-save-measurement.ts',
    'scripts/engine/evidence.ts',
    'scripts/engine/reference-machine.ts',
    'scripts/engine/runtime-measurement.ts',
    'scripts/engine/rust-preservation.ts',
    'scripts/engine/r13-r14-ignore-ledger.ts',
    'docs/design/R13-R14-RUST-IGNORE-LEDGER-ADDENDUM.json',
    'scripts/check-engine-functional-planning.ts',
    'docs/design/R13-SCENE-PERSISTENCE-CONTRACT.json',
    'scripts/engine/checked-evidence-digests.ts',
    'scripts/engine/planning-evidence-prefetch.ts',
    'scripts/engine/evidence-digest-worker.ts',
    'docs/design/R10-RUST-ASSERTION-PRESERVATION.json',
    contract.sdk.declaration,
    runtime,
    r13PlayerBinary(),
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
    'target/release/ai-game-player.exe',
    ...paths,
    ...rustInputs(),
    ...nativeRuntimeEvidenceSources(),
    ...fixture.files,
    ...readdirSync('templates/sdk', { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name)),
  ],
  () => [...new Set(artifacts)],
);
