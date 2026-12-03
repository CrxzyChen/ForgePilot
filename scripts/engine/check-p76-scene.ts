import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import contract from '../../docs/design/R13-SCENE-PERSISTENCE-CONTRACT.json' with { type: 'json' };
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { nativeDefinitionWork } from '../../studio/compiler/native-project-loader.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { createSceneSaveFixture, saveSceneId } from './scene-save-fixture.ts';
import { runR13PlayerJourney, r13PlayerBinary } from './r13-player-journey.ts';
import { percentile } from './runtime-measurement.ts';
import { processObservation } from './reference-machine.ts';
import { runEngineGate } from './evidence.ts';
import { retainedHostAssertions } from './host-assertion-preservation.ts';

mkdirSync('artifacts/engine-functional/r13-scenes', { recursive: true });
const scratch = mkdtempSync(
  resolve('artifacts/engine-functional/r13-scenes/run-'),
);
const fixture = createSceneSaveFixture(scratch);
const runtime = resolve('target/release/game-runtime.exe'),
  playerTests = r13PlayerBinary();
const artifacts: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(scratch, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  artifacts.push(path);
  return value;
}
function collect(directory: string) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) collect(path);
    else artifacts.push(path);
  }
}
function command(binary: string, args: string[], name: string) {
  const run = spawnSync(binary, args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 300000,
    maxBuffer: 32 * 1024 ** 2,
  });
  raw(name, {
    command: [binary, ...args],
    exit: run.status,
    error: run.error?.message,
    stdout: run.stdout,
    stderr: run.stderr,
  });
  for (const line of (run.stdout + run.stderr).split(/\r?\n/u)) {
    try {
      const json = JSON.parse(line) as { output?: string };
      if (json.output && existsSync(json.output)) collect(json.output);
    } catch {
      /* Other lines are retained verbatim in the command evidence. */
    }
    const path = line
      .match(/D:\\game-creator\\artifacts\\[^\r\n]+/u)?.[0]
      ?.trim();
    if (path && existsSync(path)) collect(path);
  }
  assert.equal(run.error, undefined);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  return run;
}
function original(script: string, name: string, extra: string[] = []) {
  return command(process.execPath, [script, ...extra], name);
}
function playerTest(name: string, outputName: string) {
  const run = command(
    playerTests,
    [name, '--exact', '--nocapture', '--test-threads=1'],
    outputName,
  );
  assert.match(
    run.stdout,
    /1 passed; 0 failed; 0 ignored/u,
    'zero selected tests is not evidence',
  );
}
const empty = (count: number) => Array.from({ length: count }, () => []);
const cycles: unknown[] = [],
  memories: unknown[] = [];
let playerRows: Array<{ elapsedMs?: number }> = [];
await runEngineGate(
  'R13',
  contract.identity,
  'P76-02',
  'IMPLEMENTATION',
  [
    {
      id: 'P76-02-C1',
      async run() {
        for (const mode of ['direct', 'worker'] as const) {
          const session =
            mode === 'direct'
              ? await NativeProjectSession.open(fixture.root, runtime, {
                  observeSdkAccess: true,
                })
              : await NativeSessionHost.open(fixture.root, runtime, {
                  render: true,
                  observeSdkAccess: true,
                });
          try {
            let warm: ReturnType<typeof processObservation> | undefined;
            let warmSourceWork: NativeProjectSession['sourceWork'] | undefined;
            for (let index = 0; index < 30; index++) {
              const target = (index + 1) % 3,
                previous = session.scenePath;
              const started = performance.now();
              const reply = await session.advancePersistent([
                [
                  { action: 'fixture:command', phase: 'value', value: 3 },
                  { action: 'fixture:scene', phase: 'value', value: target },
                ],
                [],
              ]);
              const elapsedMs = performance.now() - started;
              assert.equal(reply.status, 'replaced');
              assert.equal(reply.committedFrames, 1);
              assert.equal(reply.cancelledFrames.length, 1);
              assert.equal(reply.persistence.length, 1);
              assert.equal(reply.persistence[0]!.status, 'switched');
              assert.equal(session.selectedSceneId, saveSceneId(target));
              assert.equal(session.tick, 0);
              assert.notEqual(session.scenePath, previous);
              assert.notEqual(reply.final.session, reply.initial.session);
              const continued = await session.advance(empty(8));
              assert.equal(continued.failure, null);
              assert.equal(continued.next_tick, 8);
              assert.equal(continued.work.module_compilations, 4);
              assert.equal(continued.world_work?.full_world_snapshots, 0);
              if (mode === 'worker') {
                assert.deepEqual((session as NativeSessionHost).residency, {
                  worker: 1,
                  native: 1,
                  requests: 0,
                });
                assert.equal(
                  session.renderSnapshot(1, index + 1)!.payload.activeSceneId,
                  saveSceneId(target),
                );
              } else {
                assert.equal(
                  (session as NativeProjectSession).transportResidency
                    .childProcesses,
                  1,
                );
                assert.equal(
                  (session as NativeProjectSession).transportResidency
                    .queuedRequests,
                  0,
                );
              }
              const row = {
                mode,
                index,
                target,
                elapsedMs,
                reply,
                worldWork: continued.world_work,
                work: continued.work,
              };
              cycles.push(row);
              raw('scene-cycles', cycles);
              if (index === 2) {
                warm = processObservation(session.pid!);
                warmSourceWork =
                  mode === 'direct'
                    ? (session as NativeProjectSession).sourceWork
                    : await (session as NativeSessionHost).sourceWork();
                memories.push({
                  mode,
                  phase: 'warm',
                  memory: warm,
                  compiler: warmSourceWork.typescript,
                  definitions: warmSourceWork.definitions,
                });
              }
            }
            assert(warm);
            const final = processObservation(session.pid!);
            assert(
              final.peakRssBytes <=
                contract.budgets.runtimePeakRssMiB * 1024 ** 2,
            );
            assert(
              final.rssBytes - warm.rssBytes <=
                contract.budgets.postCycleRssGrowthMiB * 1024 ** 2,
            );
            assert(warmSourceWork);
            const finalSourceWork =
              mode === 'direct'
                ? (session as NativeProjectSession).sourceWork
                : await (session as NativeSessionHost).sourceWork();
            assert.equal(
              finalSourceWork.typescript.compilations,
              warmSourceWork.typescript.compilations,
            );
            memories.push({
              mode,
              phase: 'final',
              memory: final,
              rssGrowthBytes: final.rssBytes - warm.rssBytes,
              compiler: finalSourceWork.typescript,
              definitions: finalSourceWork.definitions,
            });
          } finally {
            const pid = session.pid!;
            await session.close();
            assert.throws(() => process.kill(pid, 0));
            if (mode === 'worker')
              assert.deepEqual((session as NativeSessionHost).residency, {
                worker: 0,
                native: 0,
                requests: 0,
              });
            else
              assert.equal(
                (session as NativeProjectSession).transportResidency
                  .childProcesses,
                0,
              );
          }
        }
        await NativeSessionHost.shutdownIdleWorkers();
        const player = runR13PlayerJourney(
          fixture,
          join(scratch, 'player'),
          'switch',
        );
        artifacts.push(...player.artifacts);
        playerRows = player.result.rows;
        const latencies = (cycles as Array<{ elapsedMs: number }>).map(
          (row) => row.elapsedMs,
        );
        assert(
          percentile(latencies, 0.95) <=
            contract.budgets.sceneSwitchCompletionP95Ms,
        );
        assert(
          percentile(
            playerRows.map((row) => row.elapsedMs!),
            0.95,
          ) <= contract.budgets.sceneSwitchCompletionP95Ms,
        );
        return raw('three-host-scene-scope', {
          directSwitches: 30,
          studioWorkerSwitches: 30,
          playerSwitches: 30,
          sdkRequests: true,
          directoryVersion: 'native-scene-catalog/1',
          memories,
          lifecycle:
            'old input cancelled at world commit; fresh scene Tick zero; no onEnter/onExit callback API claimed',
          windowSurface: 'NOT_RUN',
        });
      },
    },
    {
      id: 'P76-02-C2',
      run() {
        original(
          'scripts/check-r10-native-scene-transition.ts',
          'original-candidate-failure-stale-input-cancel',
        );
        original(
          'scripts/check-r10-native-sdk-scene-dispatch.ts',
          'original-sdk-unknown-bad-failed-world',
        );
        original(
          'scripts/check-r10-native-scene-close.ts',
          'original-close-publication-race',
        );
        const nav = command(
          'cargo',
          [
            'test',
            '--locked',
            '-p',
            'ai-game-navigation',
            '--lib',
            'tests::replacement_invalidates_queued_searching_and_ready_requests',
            '--',
            '--exact',
            '--nocapture',
          ],
          'original-navigation-old-results',
        );
        assert.match(nav.stdout, /1 passed; 0 failed; 0 ignored/u);
        playerTest(
          'native_player::scenes::tests::player_scenes_failures_preserve_world_and_feed_next_tick',
          'original-player-candidate-failure',
        );
        return raw('old-result-rejection-scope', {
          missing: 'terminal failed receipt',
          constructionFailure: 'original world retained',
          queuedInputs: 'old world cancelled, not replayed',
          navigation:
            'queued/searching/ready tokens rejected after revision replacement',
          closeRace: 'replacement publication prevented after close',
          actualSdkOldSession:
            'neutral Player rejects NATIVE_SAVE_SESSION_CONFLICT',
          solverNavigationRestore:
            'complete transfer only; not a components-only fallback',
        });
      },
    },
    {
      id: 'P76-02-C3',
      run() {
        original(
          'scripts/check-r10-native-scene-resources.ts',
          'original-actual-gpu-resources-100-cycles',
        );
        original(
          'scripts/check-r10-navigation-project.ts',
          'original-navigation-physics-host-save',
          ['--obstacles', '--save'],
        );
        const navigationAssertions = retainedHostAssertions(
          'scripts/r10/navigation-host-save.ts',
          'artifacts/engine-functional/r13-test-wiring/navigation-host-save-before.ts',
        );
        playerTest(
          'native_player::scenes::tests::native_audio_catalog_scene_switch_and_save_restore',
          'original-audio-scene-save-catalog',
        );
        playerTest(
          'audio::residency::tests::native_audio_residency_cancelled_job_cannot_publish_to_new_catalog',
          'original-audio-old-decode-fence',
        );
        playerTest(
          'native_audio_projection_tests::native_audio_projection_absent_source_explicitly_clears_old_voices',
          'original-audio-voice-clear',
        );
        return raw('resource-task-ownership', {
          navigationAssertions,
          meshGpu:
            'actual original 100 switches, old decode cancellation, shared retention and same-key error fence',
          audio:
            'actual PCM loader cancellation/catalog handoff and explicit old voice clear',
          navigation:
            'actual 3D solver/navigation save and host continuation, scoped token invalidation',
          pendingSave:
            'original SDK dispatch exercises save/scene/save ordering and terminal cancellation; pre-commit saved file remains',
          deviceAudioPlayback: 'NOT_RUN',
          primaryFixtureAssets:
            'none; supplementary original resource/audio fixtures executed',
          externalIoRollback: 'NOT_IMPLEMENTED',
        });
      },
    },
    {
      id: 'P76-02-C4',
      async run() {
        assert.equal(cycles.length, 60);
        assert.equal(playerRows.length, 30);
        for (const entry of memories as Array<{
          definitions: ReturnType<typeof nativeDefinitionWork>;
        }>) {
          assert(entry.definitions.entries <= 4);
          assert(entry.definitions.chargedBytes <= 8 * 1024 ** 2);
        }
        const session = await NativeProjectSession.open(fixture.root, runtime);
        const store = new PlayerSaveStore(
          join(scratch, 'ordered-slots'),
          'fixture:ordered-scene',
        );
        try {
          const origin = session.selectedSceneId;
          await session.savePersistent(store, 'slot-0');
          const original = store.read('slot-0');
          const switching = session.advancePersistent([
            [
              { action: 'fixture:command', phase: 'value', value: 3 },
              { action: 'fixture:scene', phase: 'value', value: 1 },
            ],
            [],
          ]);
          const queued = session.advancePersistent(empty(4));
          const switched = await switching,
            cancelled = await queued;
          assert.equal(switched.status, 'replaced');
          assert.equal(cancelled.committedFrames, 0);
          assert.equal(cancelled.cancelledFrames.length, 4);
          assert.equal(session.tick, 0);
          assert.notEqual(session.selectedSceneId, origin);
          assert.deepEqual(
            store.read('slot-0'),
            original,
            'external write already committed is retained',
          );
        } finally {
          await session.close();
          await NativeSessionHost.shutdownIdleWorkers();
        }
        assert.deepEqual(NativeSessionHost.poolResidency, {
          idle: 0,
          retiring: 0,
        });
        return raw('scene-cycle-limits', {
          cycles: { direct: 30, worker: 30, player: 30 },
          memories,
          maximumLiveWorldsPerHostAfterCommit: 1,
          liveWorldsAfterClose: 0,
          completedQueueBacklog: 0,
          staticTypeScriptRecompilationsAfterWarmup: 0,
          newVmFactories: 4,
          ordinaryTickFullSnapshots: 0,
          sdkCallbacksDoNotOwnStorage: true,
          ordinaryHostQueueLimit: 16,
          externalIoRollback: 'NOT_IMPLEMENTED',
          windowAndAudioDeviceQualification: 'NOT_RUN',
        });
      },
    },
  ],
  [
    'docs/design/R13-SCENE-PERSISTENCE-CONTRACT.json',
    'scripts/engine/check-p76-scene.ts',
    'scripts/engine/r13-player-journey.ts',
    'scripts/engine/scene-save-fixture.ts',
    'scripts/engine/evidence.ts',
    'scripts/engine/runtime-measurement.ts',
    'scripts/engine/reference-machine.ts',
    'scripts/check-r10-native-scene-transition.ts',
    'scripts/check-r10-native-sdk-scene-dispatch.ts',
    'scripts/check-r10-native-scene-close.ts',
    'scripts/check-r10-native-scene-resources.ts',
    'scripts/check-r10-navigation-project.ts',
    'scripts/r10/navigation-host-save.ts',
    'scripts/engine/host-assertion-preservation.ts',
    'artifacts/engine-functional/r13-test-wiring/navigation-host-save-before.ts',
    ...readdirSync('crates/player/src', {
      recursive: true,
      withFileTypes: true,
    })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name)),
    runtime,
    playerTests,
    'target/debug/game-runtime.exe',
    ...nativeRuntimeEvidenceSources(),
    ...fixture.files,
  ],
  () => [...new Set(artifacts)],
);
