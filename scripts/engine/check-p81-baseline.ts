import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import contract from '../../docs/design/R15-RENDER-ANIMATION-CONTRACT.json' with { type: 'json' };
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { native3dComponents } from '../../studio/resource-validation/native-render3d.ts';
import { createRenderAnimationFixture } from './render-animation-fixture.ts';
import { hashFile, runEngineGate } from './evidence.ts';
import { processObservation, referenceMachine } from './reference-machine.ts';
import { percentile } from './runtime-measurement.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import type { NativeAdvance } from '../../studio/contracts/session-data.ts';

mkdirSync('artifacts/engine-functional/r15-baseline', { recursive: true });
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r15-baseline/run-'),
);
const runtime = resolve('target/release/game-runtime.exe'),
  player = resolve('target/release/ai-game-player.exe');
const files: string[] = [];
const fixtures: ReturnType<typeof createRenderAnimationFixture>[] = [];
const raw = (name: string, value: unknown) => {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
};
async function measure(
  fixture: ReturnType<typeof createRenderAnimationFixture>,
  batch: number,
  observed: boolean,
  repetition: number,
) {
  console.log(
    `R15 baseline materials=${fixture.materials} batch=${batch} observed=${observed} repetition=${repetition}`,
  );
  const samples: NativeAdvance[] = [];
  let session: NativeProjectSession | undefined,
    failure: unknown = null,
    coldReadyMs: number | null = null,
    closeMs: number | null = null;
  let warm: ReturnType<typeof processObservation> | undefined,
    final: ReturnType<typeof processObservation> | undefined;
  let saved: unknown;
  const start = performance.now();
  try {
    session = await NativeProjectSession.open(fixture.root, runtime, {
      render: false,
      observe: false,
      observeTiming: observed,
      observeSdkAccess: observed,
    });
    coldReadyMs = performance.now() - start;
    for (let tick = 0; tick < 720; tick += batch) {
      if (tick === 120) warm = processObservation(session.pid!);
      const result: NativeAdvance = await session.advance(
        fixture.frames.slice(tick, tick + batch),
      );
      samples.push(result);
      if (result.failure) {
        failure = { phase: 'advance', tick, ...result.failure };
        break;
      }
      assert.equal(result.next_tick, tick + batch);
    }
    final = processObservation(session.pid!);
    if (!failure) {
      const store = new PlayerSaveStore(
        join(
          output,
          `slots-${fixture.materials}-${batch}-${observed}-${repetition}`,
        ),
        'fixture:r15-baseline',
      );
      await session.savePersistent(store, 'slot-0');
      saved = store.read('slot-0');
    }
  } catch (error) {
    failure = { phase: 'host', error: String(error) };
  } finally {
    if (session) {
      const closing = performance.now();
      await session.close();
      closeMs = performance.now() - closing;
      assert.equal(session.transportResidency.childProcesses, 0);
      assert.equal(session.transportResidency.queuedRequests, 0);
    }
  }
  const timing = samples
    .flatMap((s) => s.timing?.records ?? [])
    .filter((r) => r.tick >= 120 && r.committed)
    .map((r) => r.elapsed_ms);
  const record = {
    materials: fixture.materials,
    batch,
    observed,
    repetition,
    status: failure ? 'FAIL' : 'PASS',
    failure,
    coldReadyMs,
    closeMs,
    committedTicks: samples.at(-1)?.next_tick ?? 0,
    p95: timing.length ? percentile(timing, 0.95) : null,
    p99: timing.length ? percentile(timing, 0.99) : null,
    meanProcessCpuMsPerTick:
      warm && final ? (final.cpuMs - warm.cpuMs) / 600 : null,
    warm,
    final,
    work: samples.at(-1)?.work,
    worldWork: samples.at(-1)?.world_work,
    stateHash: saved
      ? createHash('sha256').update(JSON.stringify(saved)).digest('hex')
      : null,
  };
  const path = join(
    output,
    `runtime-${fixture.materials}-${batch}-${observed}-${repetition}.json.gz`,
  );
  writeFileSync(
    path,
    gzipSync(JSON.stringify({ record, timing, samples, saved })),
  );
  files.push(path);
  return { ...record, raw: path };
}
await runEngineGate(
  'R15',
  contract.identity,
  'P81-02',
  'BASELINE',
  [
    {
      id: 'P81-02-C1',
      run() {
        for (const materials of [1, 4]) {
          const f = createRenderAnimationFixture(
            join(output, 'materials-' + materials),
            materials,
          );
          fixtures.push(f);
          files.push(...f.files);
          assert.equal(
            f.objects.filter((o) => o.id.startsWith('static:')).length,
            512,
          );
          assert.equal(f.definition.command.animation!.bindings.length, 32);
          assert.equal(
            f.definition.command.animation!.skins!.length,
            materials * 32,
          );
          assert.equal(f.source.clips.length, 3);
          assert.equal(f.source.skeletons[0]!.bones.length, 16);
          assert.equal(
            f.source.skins.reduce((n, skin) => n + skin.vertices.length, 0),
            1536,
          );
        }
        return {
          fixtures: fixtures.map((f) => ({
            root: f.root,
            materials: f.materials,
            staticMeshes: 512,
            actors: 32,
            clips: 3,
            bones: 16,
            cornersPerActor: 1536,
            sourceHash: hashFile(
              join(f.root, 'animations/source.animation.json'),
            ),
            packageHash: hashFile(f.packagePath),
            admittedRevision: f.definition.command.project_revision,
          })),
          targetPointLights: 4,
          targetPointLightAdmission: 'NOT_IMPLEMENTED',
          advancedTargets: contract.gapsBeforeBaseline,
          seed: 1501,
          scope:
            'Fresh full-size current basic skin fixture plus immutable unsupported-target evidence, not advanced feature PASS',
        };
      },
    },
    {
      id: 'P81-02-C2',
      async run() {
        const fixture = fixtures[1]!,
          rows = [];
        const original = readFileSync(
            join(fixture.root, 'scripts/runtime.json'),
          ),
          manifest = JSON.parse(original.toString());
        for (const [name, value] of [
          [
            'target-render-selection',
            {
              ...manifest,
              version: 'game-project/9',
              rendering: { version: 'native-scene-render/1' },
            },
          ],
          [
            'target-animator-selection',
            {
              ...manifest,
              animation: {
                ...manifest.animation,
                version: 'native-scene-animation/3',
              },
            },
          ],
        ] as const) {
          let rejection: string | null = null;
          try {
            writeFileSync(
              join(fixture.root, 'scripts/runtime.json'),
              JSON.stringify(value),
            );
            prepareNativeProjectDefinition(fixture.root);
          } catch (error) {
            rejection = String(error);
          } finally {
            writeFileSync(join(fixture.root, 'scripts/runtime.json'), original);
          }
          assert(
            rejection,
            'A target selection unexpectedly became admitted before its baseline',
          );
          rows.push({
            feature: name,
            status: 'NOT_IMPLEMENTED',
            observedRejection: rejection,
          });
        }
        const light = {
          ...structuredClone(fixture.objects[0]!),
          components: [
            {
              id: 'instance:light',
              type: 'render:point-light',
              enabled: true,
              data: { color: '#ffffff', intensity: 4, radius: 20 },
            },
          ],
        };
        let rejection: string | null = null;
        try {
          native3dComponents(light);
        } catch (error) {
          rejection = String(error);
        }
        assert(rejection);
        rows.push({
          feature: 'selected-point-light',
          status: 'NOT_IMPLEMENTED',
          observedRejection: rejection,
        });
        const session = await NativeProjectSession.open(fixture.root, runtime, {
          render: true,
        });
        try {
          const reply = await session.advance([[], []]);
          raw('actual-short-native-reply', reply);
          const snapshot = session.renderSnapshot(1, 2);
          raw('actual-short-native-snapshot', snapshot);
          rows.push({
            feature: 'basic-selected-skin-runtime',
            status: reply.failure ? 'FAIL' : 'PASS',
            observedFailure: JSON.stringify(reply.failure),
            snapshot: snapshot ? 'EMITTED' : 'MISSING',
          });
        } finally {
          await session.close();
        }
        const request = raw('player-request', { ticks: 720, inputs: [] }),
          observation = join(output, 'player-observation.json');
        const child = spawnSync(
          player,
          [
            '--package',
            fixture.packagePath,
            '--observe-runtime',
            observation,
            '--request',
            request,
          ],
          {
            encoding: 'utf8',
            windowsHide: true,
            timeout: 120000,
            maxBuffer: 8 * 1024 ** 2,
          },
        );
        raw('player-command', {
          exit: child.status,
          error: child.error?.message,
          stdout: child.stdout,
          stderr: child.stderr,
        });
        if (child.status === 0) {
          files.push(observation);
          const result = JSON.parse(readFileSync(observation, 'utf8'));
          rows.push({
            feature: 'ordinary-release-player720-basic-ticks',
            status: 'PASS',
            tick: result.tick,
          });
        } else
          rows.push({
            feature: 'ordinary-release-player720-basic-ticks',
            status: 'FAIL',
            observedFailure: child.stdout + child.stderr,
          });
        rows.push({
          feature: 'actual-window600-frames-cpu-gpu-pixel-performance',
          status: 'NOT_RUN',
          observedRejection:
            'Headless observation is not window/GPU/render qualification',
        });
        return {
          rows,
          scope:
            'Real baseline outcomes and unavailable targets preserved; baseline receipt PASS does not grant these features or budgets',
        };
      },
    },
    {
      id: 'P81-02-C3',
      async run() {
        const rows = [];
        for (const fixture of fixtures) {
          let initialHash: string | null = null;
          for (const [batch, observed, repetition] of [
            [8, true, 0],
            [1, true, 0],
            [4, true, 0],
            [8, false, 0],
            [8, true, 1],
            [8, true, 2],
            [8, true, 3],
          ] as const) {
            const row = await measure(fixture, batch, observed, repetition);
            rows.push(row);
            if (row.status === 'PASS') {
              assert.equal(row.committedTicks, 720);
              initialHash ??= row.stateHash;
              assert.equal(
                row.stateHash,
                initialHash,
                'Counter and batch modes must preserve full encoded state',
              );
            }
          }
        }
        raw('measurements', rows);
        return {
          rows,
          measuredScope:
            'Native committed-clock/script CPU only; no pose sampling, GPU frame or stable FPS claim',
          actorPoseCounters: 'NOT_IMPLEMENTED',
          controllerCounters: 'NOT_IMPLEMENTED',
          staticGpuUploadCounters: 'NOT_RUN',
          frameGpuTimings: 'NOT_RUN',
          scope:
            '14 actual modes at full scale; baseline failures remain failures, not hidden or treated as functionality acceptance',
        };
      },
    },
    {
      id: 'P81-02-C4',
      run() {
        const hardware = referenceMachine();
        assert.equal(hardware.id, contract.budgets.referenceMachineId);
        assert.equal(contract.fixture.ticks, 600);
        assert.equal(contract.fixture.warmupTicks, 120);
        assert.equal(contract.fixture.repetitions, 3);
        assert.equal(contract.fixture.staticMeshes, 512);
        assert.equal(contract.fixture.animatedActors, 32);
        assert.equal(contract.fixture.localLights, 4);
        assert.equal(contract.budgets.frameProcessingP95Ms, 16.7);
        assert.equal(contract.budgets.gpuMainPassP95Ms, 8);
        assert.equal(contract.budgets.work.hotStaticMeshUploads, 0);
        return raw('frozen-reference-and-budgets', {
          hardware,
          fixture: contract.fixture,
          budgets: contract.budgets,
          qualification: 'NOT_RUN',
          baselineRule:
            'Actual failure or unsupported target is recorded before implementation; budget threshold and scene scale remain immutable',
        });
      },
    },
  ],
  [
    'scripts/engine/check-p81-baseline.ts',
    'scripts/engine/render-animation-fixture.ts',
    'scripts/r10/neutral-animation-glb.ts',
    'scripts/engine/evidence.ts',
    'scripts/engine/reference-machine.ts',
    'scripts/engine/runtime-measurement.ts',
    'docs/design/R15-RENDER-ANIMATION-CONTRACT.json',
    contract.sdk.declaration,
    runtime,
    player,
    ...nativeRuntimeEvidenceSources(),
  ],
  () => files,
);
