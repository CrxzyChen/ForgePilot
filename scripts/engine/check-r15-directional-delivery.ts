import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createDirectionalProject } from './directional-project-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { runEngineGate } from './evidence.ts';
import { ProjectError } from '../../studio/contracts/project.ts';
import { componentRuntimeSupport } from '../../studio/capabilities/runtime-support.ts';
mkdirSync('artifacts/engine-functional/r15-directional-delivery', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-directional-delivery/run-'),
  ),
  files: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
}
function player(pkg: unknown, ticks: number, name: string) {
  const observation = join(output, name + '-observation.json');
  const run = spawnSync(
    resolve('target/debug/ai-game-player.exe'),
    [
      '--package',
      raw(name + '-package', pkg),
      '--observe-runtime',
      observation,
      '--request',
      raw(name + '-request', { ticks, inputs: [] }),
    ],
    {
      encoding: 'utf8',
      timeout: 60000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    },
  );
  raw(name + '-process', {
    exit: run.status,
    error: run.error?.message,
    stdout: run.stdout,
    stderr: run.stderr,
  });
  assert(!run.error);
  if (run.status === 0) {
    files.push(observation);
    return JSON.parse(readFileSync(observation, 'utf8'));
  }
  return { exit: run.status, error: run.stdout + run.stderr };
}
function packageSource(fixture: ReturnType<typeof createDirectionalProject>) {
  return prepareNativePlayerPackage(
    fixture.root,
    {
      id: 'fixture:directional-package',
      name: 'Directional source',
      version: '1',
    },
    fixture.manifest.scene,
    '0.4.0-preview.1',
  ).payload;
}
const runtime = resolve('target/debug/game-runtime.exe');
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'directional-delivery',
  'SELECTED_DIRECTIONAL_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'fresh-eight-source-sdk-independent-player-save-rebuild-and-static-array-reuse',
      async run() {
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        const fixture = createDirectionalProject(output);
        const support = componentRuntimeSupport(fixture.root)(
          'render:directional-light',
          true,
        );
        assert.equal(support.state, 'available');
        assert.equal(support.scope, 'data-and-3d-presentation');
        files.push(...fixture.files);
        const pkg = packageSource(fixture),
          rows = [];
        const session = await NativeProjectSession.open(fixture.root, runtime, {
          render: true,
        });
        let restored: NativeProjectSession | undefined;
        try {
          const initial = session.renderSnapshot(1, 0)!;
          assert.equal(initial.payload.lights.length, 5);
          assert.equal(initial.payload.lights[0]!.kind, 'point');
          assert.equal(initial.payload.drawables.length, 2);
          let checkpoint: unknown;
          for (let tick = 1; tick <= 12; tick++) {
            assert.equal((await session.advance([[]])).failure, null);
            const snapshot = session.renderSnapshot(1, tick)!;
            assert.equal(snapshot.payload.drawables, initial.payload.drawables);
            const observed = player(pkg, tick, 'tick-' + tick);
            assert.equal(
              observed.status,
              'completed',
              JSON.stringify(observed),
            );
            assert.deepEqual(observed.renderSnapshot.payload, snapshot.payload);
            rows.push({ tick, snapshot, observed });
            if (tick === 2) {
              checkpoint = await session.checkpoint();
              restored = await NativeProjectSession.open(
                fixture.root,
                runtime,
                { render: true },
              );
              await restored.restore(checkpoint);
              assert.deepEqual(
                restored.renderSnapshot(1, 0)?.payload,
                snapshot.payload,
              );
            } else if (tick > 2 && restored) {
              assert.equal((await restored.advance([[]])).failure, null);
              assert.deepEqual(
                restored.renderSnapshot(1, tick)?.payload,
                snapshot.payload,
              );
              assert.deepEqual(
                await restored.checkpoint(),
                await session.checkpoint(),
              );
            }
          }
          assert(
            rows[0]!.snapshot.payload.lights.some(
              (l) => l.kind === 'directional' && !l.shadow,
            ),
          );
          assert(
            rows[1]!.snapshot.payload.lights.some(
              (l) => l.kind === 'directional' && l.shadow,
            ),
          );
          assert.equal(rows[8]!.snapshot.payload.lights.length, 4);
          assert.equal(rows[9]!.snapshot.payload.lights.length, 5);
          const before = session.renderSnapshot(1, 12)!.payload.lights;
          await session.advance([[]]);
          assert.equal(session.renderSnapshot(1, 13)!.payload.lights, before);
          raw('sdk-player-save-parity', { initial, rows, checkpoint });
          return {
            sourceObjects: 8,
            staticMeshes: 2,
            points: 4,
            directional: 1,
            actualTicks: 12,
            restoredTick: 2,
            subsequentRestoreTicks: 10,
            staticDrawables: 'REUSED',
            unchangedLightCatalog: 'REUSED',
            sourceSupport: 'PARTIAL_NOT_FORMAL_ACCEPTANCE',
            full51232Gpu: 'NOT_RUN',
          };
        } finally {
          await restored?.close();
          await session.close();
          assert.equal(session.transportResidency.childProcesses, 0);
        }
      },
    },
    {
      id: 'strict-source-fields-nonzero-and-independent-player-descriptor-negatives',
      run() {
        const fixture = createDirectionalProject(output, 'negatives');
        files.push(...fixture.files);
        const light = fixture.scene.objects.find(
            (o) => o.id === 'fixture:directional',
          )!,
          c = light.components[1]!,
          original = structuredClone(c.data),
          observations = [];
        for (const change of [
          { direction: { x: 0, y: 0, z: 0 } },
          { direction: { x: 101, y: 0, z: 0 } },
          { color: '#ffffff80' },
          { intensity: 17 },
          { ambientIntensity: -1 },
          { shadowEnabled: 1 },
          { rendererHandle: 1 },
        ]) {
          c.data = { ...original, ...change };
          fixture.put(fixture.manifest.scene, fixture.scene);
          let error = '';
          try {
            prepareNativeProjectDefinition(fixture.root);
          } catch (e) {
            assert(e instanceof ProjectError);
            assert.match(e.code, /^NATIVE_RENDER/u);
            error = e.code + ': ' + e.message;
          }
          assert.match(error, /NATIVE_RENDER|direction|Directional|fields/u);
          observations.push({ change, error });
        }
        c.data = original;
        fixture.put(fixture.manifest.scene, fixture.scene);
        const pkg = packageSource(fixture) as unknown as {
          runtime: {
            native: {
              program: {
                registry: {
                  components: Array<{
                    type: string;
                    fields: Array<{
                      name: string;
                      constraints?: Record<string, unknown>;
                    }>;
                  }>;
                };
              };
            };
          };
        };
        for (const weaken of ['remove-nonzero', 'extra-field']) {
          const altered = structuredClone(pkg),
            descriptor =
              altered.runtime.native.program.registry.components.find(
                (d) => d.type === 'render:directional-light',
              )!;
          if (weaken === 'remove-nonzero')
            delete descriptor.fields.find((f) => f.name === 'direction')!
              .constraints!.nonzeroVector;
          else descriptor.fields.push({ name: 'gpuHandle' });
          const observed = player(altered, 1, weaken);
          assert.notEqual(observed.exit, 0);
          assert.match(observed.error, /selected directional schema/u);
          observations.push({ weaken, observed });
        }
        raw('actual-negatives', observations);
        return {
          sourceNegatives: 7,
          independentPlayerSchemaNegatives: 2,
          newSdkOperations: 0,
        };
      },
    },
    {
      id: 'second-directional-after-committed-sdk-tick-is-terminal-and-no-stale-snapshot',
      async run() {
        const fixture = createDirectionalProject(output, 'terminal');
        const second = structuredClone(
          fixture.scene.objects.find((o) => o.id === 'fixture:directional')!,
        );
        second.id = 'fixture:second';
        second.name = 'Second';
        second.order = 8;
        second.components[1]!.enabled = false;
        fixture.scene.objects.push(second);
        fixture.manifest.systems[0]!.writable.push({
          object: second.id,
          component: second.components[1]!.id,
        });
        fixture.put(fixture.manifest.scene, fixture.scene);
        fixture.put('scripts/runtime.json', fixture.manifest);
        fixture.put(
          'scripts/light.ts',
          fixture.source.replace(
            'onFixedUpdate(ctx){',
            "onFixedUpdate(ctx){if(ctx.tick===0)ctx.setComponentEnabled('fixture:second','instance:directional',true);",
          ),
        );
        files.push(...fixture.files);
        const pkg = packageSource(fixture);
        const session = await NativeProjectSession.open(fixture.root, runtime, {
          render: true,
        });
        try {
          assert.equal(session.renderSnapshot(1, 0)!.payload.lights.length, 5);
          await assert.rejects(
            session.advance([[]]),
            /directional|LIGHT_BUDGET/u,
          );
          assert.equal(session.renderSnapshot(1, 1), undefined);
          await assert.rejects(session.advance([[]]), /failed session/u);
          assert.equal(session.transportResidency.childProcesses, 0);
          const observed = player(pkg, 1, 'terminal');
          assert.match(observed.error, /directional|LIGHT_BUDGET/u);
          raw('actual-terminal', {
            diagnostic: session.renderDiagnostic,
            residency: session.transportResidency,
            observed,
          });
          return {
            worldTickMayHaveCommitted: true,
            staleSnapshot: 'UNAVAILABLE',
            continuation: 'REJECTED',
            childProcesses: 0,
            solverOrIoRollback: 'NOT_CLAIMED',
          };
        } finally {
          await session.close();
        }
      },
    },
    {
      id: 'three-selected-scene-entries-independently-reject-inactive-weakened-directional-schema',
      run() {
        const fixture = createDirectionalProject(output, 'catalog');
        files.push(...fixture.files);
        const scenes: Record<string, { manifest: string }> = {};
        for (let index = 0; index < 3; index++) {
          const manifestPath = `scripts/scene-${index}.json`,
            scenePath = `scenes/scene-${index}.game.json`;
          const scene = {
            ...structuredClone(fixture.scene),
            id: `scene:r15-directional-${index}`,
          };
          fixture.put(scenePath, scene);
          fixture.put(manifestPath, { ...fixture.manifest, scene: scenePath });
          scenes[scene.id] = { manifest: manifestPath };
          files.push(
            join(fixture.root, manifestPath),
            join(fixture.root, scenePath),
          );
        }
        fixture.put('scripts/scenes.json', {
          version: 'native-scene-catalog/1',
          scenes,
        });
        files.push(join(fixture.root, 'scripts/scenes.json'));
        const built = packageSource(fixture);
        type Registry = {
          components: Array<{
            type: string;
            fields: Array<{
              name: string;
              constraints?: Record<string, unknown>;
            }>;
          }>;
        };
        const native = built.runtime.native as unknown as {
          version: string;
          scene_catalog: Record<
            string,
            { native: { program: { registry: Registry } } }
          >;
        };
        assert.equal(native.version, 'native-player/12');
        assert.equal(Object.keys(native.scene_catalog).length, 3);
        const observed = player(built, 12, 'catalog-player');
        assert.equal(observed.status, 'completed', JSON.stringify(observed));
        const bad = structuredClone(built);
        const entry = Object.values(
          (bad.runtime.native as unknown as typeof native).scene_catalog,
        )[1]!.native;
        delete entry.program.registry.components
          .find((c) => c.type === 'render:directional-light')!
          .fields.find((f) => f.name === 'direction')!.constraints!
          .nonzeroVector;
        const rejection = player(bad, 1, 'inactive-descriptor-negative');
        assert.equal(rejection.exit, 1);
        assert.match(rejection.error, /selected directional schema/u);
        raw('catalog-admission', { observed, rejection });
        return {
          entries: 3,
          bundle: 'native-player/12',
          inactiveDescriptor: 'REJECTED',
          actualSceneSwitch: 'NOT_RUN_IN_THIS_GATE',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    'scripts/engine/check-r15-directional-delivery.ts',
    'scripts/engine/directional-project-fixture.ts',
    'docs/design/R15-DIRECTIONAL-SOURCE-CONTRACT.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
