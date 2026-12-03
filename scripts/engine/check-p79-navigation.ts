import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { hashFile, runEngineGate } from './evidence.ts';
import { verifyEngineReceipt, type EngineReceipt } from './engine-receipt.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import {
  requireRustCases,
  rustInputs,
  verifiedRustRegression,
} from '../r10/architecture-rust-regression.ts';
import { retainedRustAssertions } from './rust-preservation.ts';
import {
  validNativeBackendWork,
  navigationWorkKeys,
} from '../../studio/runtime-host/native-backend-work.ts';
import type { NativeAdvance } from '../../studio/contracts/session-data.ts';
import {
  motionBudgetObservations,
  type measureMotionRuntime,
} from './motion-measurement.ts';
import contract from '../../docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json' with { type: 'json' };
import { referenceMachine } from './reference-machine.ts';

const inputs = new Map<string, { path: string; receipt: EngineReceipt }>();
for (const [task, identity, count] of [
  ['navigation-preflight', 'r14-navigation-scenarios/1', 2],
  ['navigation-states', 'r14-navigation-scenarios/1', 2],
  ['navigation-negatives', 'r14-navigation-scenarios/1', 2],
  ['navigation-lifecycle', 'r14-navigation-scenarios/1', 2],
  ['navigation-exit', 'r14-navigation-scenarios/1', 2],
  ['navigation-follow', 'r14-navigation-follow/1', 1],
  ['content-v2-hot', 'r14-physics-content/2', 2],
  ['player-process-work', 'r14-player-process-work/1', 3],
] as const) {
  const directory = join('artifacts/engine-functional/R14', task);
  const paths = readdirSync(directory)
    .map((n) => join(directory, n, 'result.json'))
    .filter(existsSync)
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  assert(paths.length, 'Missing actual receipt ' + task);
  const path = paths[0]!,
    receipt = JSON.parse(readFileSync(path, 'utf8')) as EngineReceipt;
  assert.equal(receipt.task, task);
  assert.equal(receipt.identity, identity);
  assert.equal(receipt.status, 'PASS');
  assert.equal(receipt.cases.length, count);
  assert.equal(new Set(receipt.cases.map((c) => c.id)).size, count);
  assert(receipt.cases.every((c) => c.status === 'PASS'));
  assert.deepEqual(receipt.failures, []);
  assert.deepEqual(receipt.skips, []);
  assert.deepEqual(receipt.changedInputs, []);
  // Even the freshly repeated baseline used for adjacent arrival must bind
  // current sources. An immutable pre-fix baseline is never functionality proof.
  for (const [file, hash] of Object.entries({
    ...receipt.hashes,
    ...receipt.artifactHashes,
  }))
    assert.equal(hashFile(file), hash, 'Stale ' + task + ' ' + file);
  inputs.set(task, { path, receipt });
}
function partial(task: string) {
  const item = inputs.get(task)!;
  return { report: item.path, cases: item.receipt.cases };
}
function artifact<T>(task: string, suffix: string) {
  const path = Object.keys(inputs.get(task)!.receipt.artifactHashes).find((p) =>
    p.endsWith(suffix),
  );
  assert(path, 'Missing ' + task + ' ' + suffix);
  return { path, data: JSON.parse(readFileSync(path, 'utf8')) as T };
}
type NavigationSave = { data: { checkpoint: { base64: string } } };
function savedNavigation(save: NavigationSave) {
  const bytes = Buffer.from(save.data.checkpoint.base64, 'base64');
  assert.equal(bytes.subarray(0, 8).toString(), 'AIGEXEC2');
  const length = bytes.readUInt32LE(8);
  return JSON.parse(bytes.subarray(48, 48 + length).toString()).navigation;
}
const plan = JSON.parse(
  readFileSync('docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'utf8'),
);
const round = plan.rounds.find((r: { code: string }) => r.code === 'R14');
const prerequisites = ['P78-01', 'P78-02', 'P79-01'].map(
  (id) =>
    round.tasks.find((t: { id: string }) => t.id === id).evidence[0] as string,
);
await runEngineGate(
  'R14',
  contract.identity,
  'P79-02',
  'IMPLEMENTATION',
  [
    {
      id: 'P79-02-C1',
      run() {
        for (const path of prerequisites)
          verifyEngineReceipt(path, contract.identity);
        const baseline = inputs.get('navigation-preflight')!.receipt;
        const adjacent = baseline.cases[0]!.details as {
          status: string;
          failure: unknown;
          agents: number;
          playerMatching: unknown;
        };
        assert.equal(adjacent.status, 'ACTUAL_FULL_SCALE_BASELINE_PASS');
        assert.equal(adjacent.failure, null);
        assert.equal(adjacent.agents, 64);
        assert.equal(adjacent.playerMatching, true);
        const crossing = baseline.cases[1]!.details as { status: string };
        assert.equal(crossing.status, 'ATTRIBUTABLE_FULL_SCALE_FAILURE');
        const complete = artifact<NavigationSave>(
          'navigation-follow',
          'complete-save.json',
        );
        const navigation = savedNavigation(complete.data);
        const rows = Object.values(navigation.snapshots) as Array<{
          status: string;
          following: string;
          error: string | null;
        }>;
        assert.equal(rows.length, 64);
        const arrived = rows.filter(
          (r) => r.status === 'ready' && r.following === 'Arrived',
        ).length;
        const blocked = rows.filter(
          (r) =>
            r.status === 'failed' &&
            r.following === 'Stopped' &&
            r.error === 'NAV_FOLLOW_BLOCKED',
        ).length;
        assert.equal(arrived + blocked, 64);
        assert(arrived > 0 && blocked > 0);
        return {
          ordinary64Arrival: partial('navigation-preflight'),
          states: partial('navigation-states'),
          blocked: partial('navigation-follow'),
          terminalCounts: { arrived, blocked, nonterminal: 0 },
          completeSave: complete.path,
          originalScenarioAll64CrossArrival: 'FAILED_NOT_ACCEPTED',
          scope:
            'Original adjacent64 arrival, selected16-obstacle replan or explicit task failure, outside/unreachable and physical-wall nonpenetration. No crowd or automatic physics obstacle registration',
        };
      },
    },
    {
      id: 'P79-02-C2',
      run() {
        return {
          negative: partial('navigation-negatives'),
          cancelRetarget: partial('navigation-lifecycle'),
          rust: requireRustCases([
            'retarget_and_cancel_drop_obsolete_in_progress_queries',
            'replacement_invalidates_queued_searching_and_ready_requests',
            'invalid_obstacle_batches_and_failed_build_preserve_live_state',
            'node_exhaustion_flags_survive_success_and_tiny_pools_reject',
            'follow_progress_tick_and_saved_limits_are_strict_and_duplicate_step_is_idempotent',
          ]),
          scope:
            'Actual7 guest and4 compiler rejection variants plus all64 cancel/retarget and source-bound obsolete save rejection; failed sessions stay quarantined',
        };
      },
    },
    {
      id: 'P79-02-C3',
      run() {
        return {
          sourceInvalidation: partial('navigation-lifecycle'),
          removedAgentWorldExit: partial('navigation-exit'),
          completeBlockedSave: partial('navigation-follow'),
          rust: requireRustCases([
            'navigation_save_restores_solver_obstacles_cancel_and_removed_agent',
            'navigation_save_rejects_forged_observations_and_source',
            'barrier_removal_recovers_current_destination_without_reviving_cancelled_agent',
            'obstacle_navigation_and_physics_checkpoint_resume_identical_motion',
            'blocked_progress_complete_restore_retargets_without_obsolete_failure',
          ]),
          scope:
            'Selected full solver/script/world/navigation continuation within each host, failed progress continuation, one removed agent, host close and fresh world. No cross-host save format interchange or implicit streaming',
        };
      },
    },
    {
      id: 'P79-02-C4',
      run() {
        assert.equal(
          referenceMachine().id,
          contract.budgets.referenceMachineId,
        );
        const measured = artifact<{
          rows: Array<Awaited<ReturnType<typeof measureMotionRuntime>>>;
        }>('content-v2-hot', 'observed-1.json');
        assert.equal(measured.data.rows.length, 7);
        const repetitions = measured.data.rows.filter(
          (r) => r.observed && r.repetition > 0,
        );
        assert.deepEqual(
          repetitions.map((r) => r.repetition),
          [1, 2, 3],
        );
        const checked = [];
        for (const row of measured.data.rows) {
          assert.equal(row.status, 'PASS');
          assert.equal(row.committedTicks, 720);
          assert.equal(row.stateHash, measured.data.rows[0]!.stateHash);
          if (!row.observed) {
            assert.equal(row.backendWork, undefined);
            continue;
          }
          assert.equal(row.timing.length, 600);
          assert(
            Object.values(motionBudgetObservations(row)).every(
              (v) => v === true,
            ),
          );
          const raw = JSON.parse(
            gunzipSync(readFileSync(row.raw)).toString(),
          ) as { samples: NativeAdvance[]; state: NavigationSave };
          let previous = Object.fromEntries(
              navigationWorkKeys.map((k) => [k, 0]),
            ),
            previousTick = 0;
          for (const sample of raw.samples) {
            assert.equal(sample.failure, null);
            assert(
              validNativeBackendWork(sample.backend_work, true, true, true),
            );
            assert(sample.backend_work);
            const nav = sample.backend_work.navigation!;
            assert.equal(nav.source_rasterizations, 1);
            for (const key of navigationWorkKeys)
              assert(nav[key] >= previous[key]!);
            assert(
              nav.scheduling_units - previous.scheduling_units! <=
                (sample.next_tick - previousTick) * 64,
            );
            assert(
              nav.iterations - previous.iterations! <=
                (sample.next_tick - previousTick) * 64,
            );
            assert(nav.completed <= nav.query_starts);
            assert(nav.query_starts - nav.completed <= 64);
            assert.equal(sample.work!.module_compilations, 1);
            assert.equal(sample.world_work!.full_world_snapshots, 0);
            previous = nav;
            previousTick = sample.next_tick;
          }
          const final = row.navigationWork!;
          assert.equal(final.source_rasterizations, 1);
          assert.equal(final.cooks, 4);
          assert.equal(final.obstacle_updates, 3);
          assert.equal(final.query_starts, 192);
          assert.equal(final.completed, 192);
          if (row.batch === 1) {
            const before = raw.samples.find((s) => s.next_tick === 30)!
              .backend_work!.navigation;
            const after = raw.samples.find((s) => s.next_tick === 31)!
              .backend_work!.navigation;
            assert.deepEqual(
              after,
              before,
              'Identical obstacle batch must do no rebuild or search',
            );
          }
          const navSave = savedNavigation(raw.state),
            world = JSON.parse(navSave.world);
          assert.equal(world.schema, 'native-navigation-save/2');
          assert.equal(world.payload.agents.length, 64);
          assert.deepEqual(world.payload.pending, []);
          for (const agent of world.payload.agents) {
            assert(agent.task.iterations <= 4096);
            if (agent.task.state.Ready)
              assert(agent.task.state.Ready.points.length <= 128);
          }
          checked.push({
            raw: row.raw,
            batch: row.batch,
            repetition: row.repetition,
            final,
            p95: row.p95,
            p99: row.p99,
            cpuMsPerTick: row.cpuMsPerTick,
            peakRssBytes: row.peakRssBytes,
          });
        }
        const player = inputs.get('player-process-work')!.receipt.cases[1]!
          .details as {
          profile: string;
          repetitions: number;
          measuredSteps: number;
          rows: Array<{
            index: number;
            budgets: Record<string, boolean>;
            work: {
              navigation: {
                source_rasterizations: number;
                cooks: number;
                obstacle_updates: number;
                query_starts: number;
                completed: number;
              };
            };
          }>;
        };
        assert.equal(player.profile, 'release');
        assert.equal(player.repetitions, 3);
        assert.equal(player.measuredSteps, 600);
        assert.equal(player.rows.length, 6);
        for (const row of player.rows) {
          assert(Object.values(row.budgets).every((v) => v === true));
          if (row.index === 1) {
            const n = row.work.navigation;
            assert.equal(n.source_rasterizations, 1);
            assert.equal(n.cooks, 4);
            assert.equal(n.obstacle_updates, 3);
            assert.equal(n.query_starts, n.completed);
          }
        }
        return {
          sdk: partial('content-v2-hot'),
          player: partial('player-process-work'),
          checked,
          rust: requireRustCases([
            'shared_budget_is_fair_and_rejects_excess_before_mutation',
            'obstacle_catalog_capacity_and_multi_agent_receipt_are_bounded_and_ordered',
          ]),
          regression: verifiedRustRegression().report,
          preservation: retainedRustAssertions(),
          scope:
            'Original120 warm+600 measured,256 bodies,32 manual characters,64 agents,16 obstacles; three reference-machine Release repetitions and batch1/4/8/counters-off parity. Queue and search bounds checked; no GPU/window FPS or physical input qualification',
        };
      },
    },
  ],
  [
    'scripts/engine/check-p79-navigation.ts',
    'scripts/engine/engine-receipt.ts',
    'scripts/engine/evidence.ts',
    'scripts/engine/motion-measurement.ts',
    'scripts/engine/rust-preservation.ts',
    'docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json',
    'docs/design/R14-NAVIGATION-SCENARIOS.json',
    'docs/design/R14-NAVIGATION-FOLLOW-CONTRACT.json',
    ...prerequisites,
    ...[...inputs.values()].map((i) => i.path),
    ...rustInputs(),
    ...nativeRuntimeEvidenceSources(),
  ],
  () => [],
);
