import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMotionFixture } from './motion-fixture.ts';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import {
  verifiedRustRegression,
  rustInputs,
} from '../r10/architecture-rust-regression.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { validNativeBackendWork } from '../../studio/runtime-host/native-backend-work.ts';
import { validNativeContactWork } from '../../studio/runtime-host/native-contact-work.ts';

const profile = process.argv[2] ?? 'debug';
assert(['debug', 'release'].includes(profile));
mkdirSync('artifacts/engine-functional/r14-player-motion-work', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r14-player-motion-work/run-'),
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
  assert.equal(definition.command.physics!.version, 'native-physics/4');
  assert.equal(
    definition.command.navigation?.agents.length ?? 0,
    index ? 64 : 0,
  );
  const packagePath = join(fixture.root, 'motion-package.json');
  writeFileSync(
    packagePath,
    JSON.stringify(
      prepareNativePlayerPackage(
        fixture.root,
        {
          id: 'fixture:r14-player-motion',
          name: 'Player Motion',
          version: '1',
        },
        fixture.scenes[index]!,
        '0.4.0-preview.1',
      ).payload,
    ),
  );
  files.push(...fixture.files, packagePath);
  return { ...fixture, packagePath, index };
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
    { encoding: 'utf8', windowsHide: true, timeout: 120000 },
  );
  const log = raw(`process-${index}-${label}`, {
    exit: child.status,
    error: child.error?.message,
    stdout: child.stdout,
    stderr: child.stderr,
  });
  return { child, observation, log };
}
await runEngineGate(
  'R14',
  'r14-player-motion-work/1',
  'player-motion-work',
  'PARTIAL_IMPLEMENTATION_NOT_ACCEPTED',
  [
    {
      id: 'actual-independent-player-full-world-diagnostics-and-default-parity',
      run() {
        const rows = [];
        for (let index = 0; index < 2; index++) {
          const samples = [];
          for (const observed of [false, true]) {
            const { child, observation, log } = run(index, String(observed), {
              ticks: 120,
              inputs: [],
              ...(observed
                ? { observeMotionWork: 'native-player-motion-work/1' }
                : {}),
            });
            assert.equal(child.status, 0, child.stdout + child.stderr);
            files.push(observation);
            const result = JSON.parse(readFileSync(observation, 'utf8'));
            assert.equal(result.tick, 120);
            assert.equal(result.backend, 'game-runtime');
            assert.equal(result.components.length, 768);
            if (observed) {
              const w = result.motion_work;
              assert(w);
              assert.deepEqual(
                Object.keys(w).sort(),
                [
                  'version',
                  'physics',
                  'navigation',
                  'contacts',
                  'ticks',
                ].sort(),
              );
              assert.equal(w.version, 'native-player-motion-work/1');
              assert(
                validNativeBackendWork(
                  {
                    version: 'native-backend-work/1',
                    physics: w.physics,
                    navigation: w.navigation,
                  },
                  true,
                  true,
                  index === 1,
                ),
              );
              assert(validNativeContactWork(w.contacts, true, true));
              assert.equal(w.physics.steps, 120);
              assert.equal(w.physics.configured_insertions, 256);
              assert.equal(w.physics.cold_checkpoint_captures, 1);
              assert.equal(w.contacts.active_contact_scans, 120);
              assert.equal(
                w.contacts.changed_events_returned,
                w.contacts.changed_events_emitted,
              );
              assert.equal(
                w.physics.query_requests,
                120 + w.physics.commands_applied,
              );
              if (index) assert.equal(w.navigation.source_rasterizations, 1);
              assert.equal(w.ticks.length, 120);
              w.ticks.forEach(
                (
                  record: { tick: number; elapsed_ms: number },
                  tick: number,
                ) => {
                  assert.deepEqual(Object.keys(record).sort(), [
                    'elapsed_ms',
                    'tick',
                  ]);
                  assert.equal(record.tick, tick);
                  assert(
                    Number.isFinite(record.elapsed_ms) &&
                      record.elapsed_ms >= 0,
                  );
                },
              );
              rows.push({
                dimension: index ? '3d' : '2d',
                bodies: 256,
                characters: index ? 32 : 0,
                agents: index ? 64 : 0,
                work: w,
                log,
                scope:
                  'Actual current Player work and120 steps; not720-Tick CPU/RSS or window qualification',
              });
              delete result.motion_work;
            } else assert(!Object.hasOwn(result, 'motion_work'));
            samples.push(result);
          }
          assert.notEqual(
            samples[0].renderSnapshot.sessionId,
            samples[1].renderSnapshot.sessionId,
          );
          samples[1].renderSnapshot.sessionId =
            samples[0].renderSnapshot.sessionId;
          assert.deepEqual(
            samples[1],
            samples[0],
            'Only opaque host identity may differ; all default authoritative/component/presentation output must agree',
          );
        }
        return { profile, rows, defaultParity: true, qualification: 'NOT_RUN' };
      },
    },
    {
      id: 'actual-player-rejects-malformed-selection-and-retains-tick-bound',
      run() {
        const rows = [];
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
            observeMotionWork: selection,
          });
          assert.notEqual(child.status, 0);
          assert.match(
            child.stdout + child.stderr,
            /NATIVE_PLAYER_MOTION_WORK_SELECTION/,
          );
          rows.push({ index, log, rejected: true });
        }
        for (const [label, request, error] of [
          [
            'unknown',
            { ticks: 1, unknown: true },
            'NATIVE_PLAYER_REQUEST_UNSUPPORTED',
          ],
          [
            'bound',
            { ticks: 10001, observeMotionWork: 'native-player-motion-work/1' },
            'NATIVE_PLAYER_TICK_LIMIT',
          ],
        ] as const) {
          const { child, log } = run(0, label, request);
          assert.notEqual(child.status, 0);
          assert((child.stdout + child.stderr).includes(error));
          rows.push({ index: label, log, rejected: true });
        }
        return { rows, originalBound: 10000 };
      },
    },
    {
      id: 'actual-player-complete-solver-script-world-save-and-source-selection',
      run() {
        const names = [
          'selected_player_motion_observation_is_optional_source_scoped_and_strict',
          'player_motion_work_keeps_complete_solver_script_world_save_equal',
        ];
        const regression = verifiedRustRegression();
        for (const name of names)
          assert(
            regression.runs[1].cases.some(
              (item: { name: string; status: string }) =>
                item.name.endsWith('::' + name) && item.status === 'ok',
            ),
            'Missing actual Player case: ' + name,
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
    'scripts/engine/check-r14-player-motion-work.ts',
    'docs/design/R14-PLAYER-MOTION-WORK-CONTRACT.json',
    'scripts/engine/motion-fixture.ts',
    player,
    ...rustInputs(),
    ...nativeRuntimeEvidenceSources(),
  ],
  () => files,
);
