import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMotionFixture } from './motion-fixture.ts';
import { runEngineGate } from './evidence.ts';
import { referenceMachine } from './reference-machine.ts';
import { percentile } from './runtime-measurement.ts';
import {
  rustInputs,
  verifiedRustRegression,
} from '../r10/architecture-rust-regression.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { validNativeBackendWork } from '../../studio/runtime-host/native-backend-work.ts';
import { validNativeContactWork } from '../../studio/runtime-host/native-contact-work.ts';

const profile = process.argv[2] ?? 'debug';
assert(['debug', 'release'].includes(profile));
const contract = JSON.parse(
  readFileSync('docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json', 'utf8'),
);
const machine = referenceMachine();
assert.equal(machine.id, contract.budgets.referenceMachineId);
mkdirSync('artifacts/engine-functional/r14-player-process-work', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r14-player-process-work/run-'),
);
const player = resolve('target', profile, 'ai-game-player.exe'),
  files: string[] = [];
const raw = (name: string, value: unknown) => {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
};
const fixtures = [0, 1].map((index) => {
  const fixture = createMotionFixture(output, 'player-' + index);
  const manifest = JSON.parse(
    readFileSync(join(fixture.root, fixture.manifests[index]!), 'utf8'),
  );
  manifest.physics.version = 'native-scene-physics/2';
  manifest.physics.layers.forEach((layer: { restitution: number }) => {
    layer.restitution = 0;
  });
  writeFileSync(
    join(fixture.root, 'scripts/runtime.json'),
    JSON.stringify(manifest),
  );
  const definition = prepareNativeProjectDefinition(fixture.root);
  assert.equal(definition.command.physics!.world.bodies.length, 256);
  assert.equal(
    definition.command.navigation?.agents.length ?? 0,
    index ? 64 : 0,
  );
  const packagePath = join(fixture.root, 'process-package.json');
  writeFileSync(
    packagePath,
    JSON.stringify(
      prepareNativePlayerPackage(
        fixture.root,
        {
          id: 'fixture:r14-player-process',
          name: 'Player Process',
          version: '1',
        },
        fixture.scenes[index]!,
        '0.4.0-preview.1',
      ).payload,
    ),
  );
  files.push(...fixture.files, packagePath);
  return { ...fixture, packagePath };
});
function run(index: number, label: string, request: unknown) {
  const requestPath = raw(`request-${index}-${label}`, request),
    observation = join(output, `observation-${index}-${label}.json`);
  const child = spawnSync(
    player,
    [
      '--package',
      fixtures[index]!.packagePath,
      '--observe-runtime',
      observation,
      '--request',
      requestPath,
    ],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 120000,
      maxBuffer: 8 * 1024 * 1024,
    },
  );
  const log = raw(`process-${index}-${label}`, {
    exit: child.status,
    error: child.error?.message,
    stdout: child.stdout,
    stderr: child.stderr,
  });
  return { child, observation, log };
}
type Snapshot = {
  completed_steps: number;
  cpu_ms: number;
  rss_bytes: number;
  peak_rss_bytes: number;
};
function check(snapshot: Snapshot, steps: number) {
  assert.deepEqual(Object.keys(snapshot).sort(), [
    'completed_steps',
    'cpu_ms',
    'peak_rss_bytes',
    'rss_bytes',
  ]);
  assert.equal(snapshot.completed_steps, steps);
  assert(Number.isFinite(snapshot.cpu_ms) && snapshot.cpu_ms >= 0);
  assert(Number.isSafeInteger(snapshot.rss_bytes) && snapshot.rss_bytes > 0);
  assert(
    Number.isSafeInteger(snapshot.peak_rss_bytes) &&
      snapshot.peak_rss_bytes >= snapshot.rss_bytes,
  );
}
await runEngineGate(
  'R14',
  'r14-player-process-work/1',
  'player-process-work',
  'PARTIAL_IMPLEMENTATION_NOT_ACCEPTED',
  [
    {
      id: 'actual-player-process-shape-short-boundary-selection-and-default-parity',
      run() {
        const rows = [];
        for (let index = 0; index < 2; index++) {
          const results = [];
          for (const selected of [false, true]) {
            const { child, observation, log } = run(
              index,
              'short-' + selected,
              {
                ticks: 3,
                ...(selected
                  ? { observeProcessWork: 'native-player-process-work/1' }
                  : {}),
              },
            );
            assert.equal(child.status, 0, child.stdout + child.stderr);
            files.push(observation);
            const result = JSON.parse(readFileSync(observation, 'utf8'));
            if (selected) {
              assert.deepEqual(Object.keys(result.process_work).sort(), [
                'final',
                'version',
                'warm',
              ]);
              assert.equal(
                result.process_work.version,
                'native-player-process-work/1',
              );
              assert.equal(result.process_work.warm, null);
              check(result.process_work.final, 3);
              rows.push({ index, work: result.process_work, log });
              delete result.process_work;
            } else assert(!Object.hasOwn(result, 'process_work'));
            results.push(result);
          }
          results[1].renderSnapshot.sessionId =
            results[0].renderSnapshot.sessionId;
          assert.deepEqual(results[1], results[0]);
        }
        for (const [index, selection] of [
          null,
          false,
          1,
          {},
          [],
          'unknown',
        ].entries()) {
          const { child, log } = run(0, 'invalid-' + index, {
            ticks: 1,
            observeProcessWork: selection,
          });
          assert.notEqual(child.status, 0);
          assert.match(
            child.stdout + child.stderr,
            /NATIVE_PLAYER_PROCESS_WORK_SELECTION/,
          );
          rows.push({ invalid: index, log, rejected: true });
        }
        return { rows, defaultParity: true };
      },
    },
    {
      id: 'actual-release-player-three-repetition-original-720-step-cpu-rss-and-elapsed',
      run() {
        const rows = [];
        for (let index = 0; index < 2; index++) {
          const inputs = fixtures[index]!.frames.flatMap((frames, tick) =>
            frames.map((frame) => ({ tick, ...frame })),
          );
          let authoritative: unknown;
          for (const repetition of [-1, 0, 1, 2]) {
            const selected = repetition >= 0;
            const { child, observation, log } = run(
              index,
              '720-' + repetition,
              {
                ticks: 720,
                inputs,
                ...(selected
                  ? {
                      observeMotionWork: 'native-player-motion-work/1',
                      observeProcessWork: 'native-player-process-work/1',
                    }
                  : {}),
              },
            );
            assert.equal(child.status, 0, child.stdout + child.stderr);
            files.push(observation);
            const result = JSON.parse(readFileSync(observation, 'utf8'));
            assert.equal(result.tick, 720);
            assert.equal(result.components.length, 768);
            if (selected) {
              const w = result.process_work,
                m = result.motion_work;
              assert.deepEqual(Object.keys(w).sort(), [
                'final',
                'version',
                'warm',
              ]);
              assert.equal(w.version, 'native-player-process-work/1');
              check(w.warm, 120);
              check(w.final, 720);
              assert(w.final.cpu_ms >= w.warm.cpu_ms);
              assert(w.final.peak_rss_bytes >= w.warm.peak_rss_bytes);
              assert.equal(m.version, 'native-player-motion-work/1');
              assert.equal(m.ticks.length, 720);
              assert(
                validNativeBackendWork(
                  {
                    version: 'native-backend-work/1',
                    physics: m.physics,
                    navigation: m.navigation,
                  },
                  true,
                  true,
                  index === 1,
                ),
              );
              assert(validNativeContactWork(m.contacts, true, true));
              assert.equal(m.physics.steps, 720);
              assert.equal(m.physics.configured_insertions, 256);
              assert.equal(m.physics.cold_checkpoint_captures, 1);
              assert.equal(m.contacts.active_contact_scans, 720);
              if (index) assert.equal(m.navigation.source_rasterizations, 1);
              m.ticks.forEach(
                (
                  record: { tick: number; elapsed_ms: number },
                  tick: number,
                ) => {
                  assert.equal(record.tick, tick);
                  assert(
                    Number.isFinite(record.elapsed_ms) &&
                      record.elapsed_ms >= 0,
                  );
                },
              );
              const timing = m.ticks
                .slice(120)
                .map((record: { elapsed_ms: number }) => record.elapsed_ms);
              const measurement = {
                p95: percentile(timing, 0.95),
                p99: percentile(timing, 0.99),
                cpuMsPerTick: (w.final.cpu_ms - w.warm.cpu_ms) / 600,
                peakRssBytes: w.final.peak_rss_bytes,
                warmRssGrowthBytes: w.final.rss_bytes - w.warm.rss_bytes,
              };
              const b = contract.budgets;
              const budgets = {
                p95: measurement.p95 <= b.tickElapsedP95Ms,
                p99: measurement.p99 <= b.tickElapsedP99Ms,
                cpu: measurement.cpuMsPerTick <= b.meanProcessCpuMsPerTick,
                peakRss:
                  measurement.peakRssBytes <= b.playerPeakRssMiB * 1024 ** 2,
                warmGrowth:
                  measurement.warmRssGrowthBytes <=
                  b.warmRssGrowthMiB * 1024 ** 2,
              };
              rows.push({
                index,
                repetition,
                measurement,
                budgets,
                observation,
                log,
                work: {
                  physics: m.physics,
                  navigation: m.navigation,
                  contacts: m.contacts,
                },
              });
              raw('measurement-' + index + '-' + repetition, rows.at(-1));
              if (profile === 'release')
                assert(
                  Object.values(budgets).every(Boolean),
                  JSON.stringify(rows.at(-1)),
                );
              delete result.process_work;
              delete result.motion_work;
            } else {
              assert(!Object.hasOwn(result, 'process_work'));
              assert(!Object.hasOwn(result, 'motion_work'));
            }
            delete result.renderSnapshot.sessionId;
            if (!selected) authoritative = result;
            else assert.deepEqual(result, authoritative);
          }
        }
        return {
          profile,
          machine,
          rows,
          measuredSteps: 600,
          repetitions: 3,
          windowQualification: 'NOT_RUN',
          scope:
            'Explicit own-process diagnostic pauses excluded from per-step elapsed; no ordinary window/input qualification',
        };
      },
    },
    {
      id: 'actual-rust-complete-save-disabled-sampler-and-timeout-failure-cleanup',
      run() {
        const regression = verifiedRustRegression();
        const names = [
          'player_process_disabled_paths_never_sample_and_failed_sample_stops_observation',
          'player_process_selection_is_strict_before_steps',
          'player_process_actual_samples_preserve_complete_solver_script_world_save',
          'player_process_sampler_timeout_kills_waits_and_joins_readers',
          'player_process_sampler_bounds_output_and_rejects_failed_read',
        ];
        for (const name of names)
          assert(
            regression.runs[1].cases.some(
              (item: { name: string; status: string }) =>
                item.name.endsWith('::' + name) && item.status === 'ok',
            ),
            name,
          );
        return {
          report: regression.report,
          cases: names,
          failures: 0,
          skips: 0,
        };
      },
    },
  ],
  [
    'scripts/engine/check-r14-player-process-work.ts',
    'docs/design/R14-PLAYER-PROCESS-WORK-CONTRACT.json',
    'docs/design/R14-PLAYER-MOTION-WORK-CONTRACT.json',
    'docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json',
    'scripts/engine/motion-fixture.ts',
    'scripts/engine/reference-machine.ts',
    'scripts/engine/runtime-measurement.ts',
    'scripts/engine/evidence.ts',
    player,
    ...rustInputs(),
    ...nativeRuntimeEvidenceSources(),
  ],
  () => files,
);
