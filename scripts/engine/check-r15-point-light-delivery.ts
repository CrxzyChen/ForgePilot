import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { retainedRustAssertions } from './rust-preservation.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { createPointLightProject } from './point-light-project-fixture.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { NativeProjectSession as RawNativeProjectSession } from '../../studio/runtime-host/native-project-session.ts';
import { sessionProjectionFactories } from '../../studio/presentation/session-projection-factories.ts';
import { componentRuntimeSupport } from '../../studio/capabilities/runtime-support.ts';
import { NATIVE_POINT_LIGHT_DESCRIPTOR } from '../../studio/contracts/native-point-light-descriptor.ts';
import pointContract from '../../docs/design/R15-POINT-LIGHT-SOURCE-CONTRACT.json' with { type: 'json' };
mkdirSync('artifacts/engine-functional/r15-point-delivery-check', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-point-delivery-check/run-'),
  ),
  files: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
}
function player(pkg: unknown, ticks: number, name: string) {
  const packagePath = raw(name + '-package', pkg),
    request = raw(name + '-request', { ticks, inputs: [] }),
    resultPath = join(output, name + '-observation.json');
  const run = spawnSync(
    resolve('target/debug/ai-game-player.exe'),
    [
      '--package',
      packagePath,
      '--observe-runtime',
      resultPath,
      '--request',
      request,
    ],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 120_000,
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  raw(name + '-process', {
    exit: run.status,
    error: run.error?.message,
    stdout: run.stdout,
    stderr: run.stderr,
  });
  if (run.status === 0) {
    files.push(resultPath);
    return JSON.parse(readFileSync(resultPath, 'utf8'));
  }
  return { error: run.stdout + run.stderr, exit: run.status };
}
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'point-light-delivery',
  'POINT_LIGHT_SUBSET_VERTICAL_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'fresh-selected-source-ordinary-sdk-studio-and-player-committed-light-parity',
      async run() {
        const fixture = createPointLightProject(output);
        files.push(...fixture.files);
        const definition = prepareNativeProjectDefinition(fixture.root);
        assert.equal(definition.rendering?.version, 'native-scene-render/1');
        assert.deepEqual(
          NATIVE_POINT_LIGHT_DESCRIPTOR.fields,
          pointContract.component.fields,
        );
        assert.equal(
          (definition.command.registry as { schemaVersion: string })
            .schemaVersion,
          'native-registry/4',
        );
        assert.equal(
          componentRuntimeSupport(fixture.root)('render:point-light', true)
            .state,
          'available',
        );
        const built = prepareNativePlayerPackage(
          fixture.root,
          { id: 'fixture:r15-point', name: 'Point subset', version: '1' },
          definition.scenePath,
          '0.4.0-preview.1',
        );
        assert.equal(built.payload.runtime.native.version, 'native-player/11');
        const session = await NativeProjectSession.open(
          fixture.root,
          resolve('target/debug/game-runtime.exe'),
          { render: true },
        );
        try {
          const initial = session.renderSnapshot(1, 0);
          assert(initial);
          assert.equal(initial.payload.lights.length, 4);
          for (let tick = 0; tick < 12; tick++) {
            const result = await session.advance([[]]);
            assert.equal(result.failure, null);
            assert.equal(session.renderDiagnostic, undefined);
          }
          const final = session.renderSnapshot(1, 12);
          assert(final);
          assert.equal(final.payload.lights.length, 3);
          assert.equal(final.payload.drawables, initial.payload.drawables);
          const observed = player(built.payload, 12, 'ordinary-player');
          assert.equal(observed.status, 'completed', JSON.stringify(observed));
          assert.deepEqual(observed.renderSnapshot.payload, final.payload);
          raw('ordinary-sdk-and-player-parity', {
            initial,
            final,
            observed,
            checkpoint: await session.checkpoint(),
          });
          return {
            source: 'game-project/9',
            rendering: 'native-scene-render/1',
            bundle: 'native-player/11',
            sdk: 'game-sdk/2',
            actualTicks: 12,
            committedLightAndStaticMeshParity: true,
            staticDisplayListIdentity: 'REUSED',
            full512And32GpuFrameQualification: 'NOT_RUN',
          };
        } finally {
          await session.close();
          assert.equal(session.transportResidency.childProcesses, 0);
        }
      },
    },
    {
      id: 'explicit-selection-no-factory-fallback-and-invalid-source-or-player-schema-reject',
      async run() {
        const fixture = createPointLightProject(output, 'negatives');
        files.push(...fixture.files);
        const original = structuredClone(fixture.manifest);
        for (const change of [
          { version: 'game-project/9', rendering: null },
          { version: 'game-project/9', rendering: undefined },
          {
            version: 'game-project/7',
            rendering: { version: 'native-scene-render/1' },
          },
          {
            version: 'game-project/9',
            rendering: { version: 'native-scene-render/2' },
          },
        ]) {
          fixture.put('scripts/runtime.json', { ...original, ...change });
          assert.throws(() => prepareNativeProjectDefinition(fixture.root));
        }
        fixture.put('scripts/runtime.json', original);
        const { selectedRender: _, ...oldPorts } = sessionProjectionFactories;
        await assert.rejects(
          RawNativeProjectSession.open(
            fixture.root,
            resolve('target/debug/game-runtime.exe'),
            { render: true },
            oldPorts,
          ),
          /Selected rendering factory/u,
        );
        const definition = prepareNativeProjectDefinition(fixture.root);
        const built = prepareNativePlayerPackage(
          fixture.root,
          { id: 'fixture:r15-point', name: 'Point subset', version: '1' },
          definition.scenePath,
          '0.4.0-preview.1',
        ).payload;
        let rejected = 0;
        for (const mutation of [
          'oldBundle',
          'noSelection',
          'version',
          'null',
          'weakRadius',
        ]) {
          const bad = structuredClone(built) as {
            runtime: {
              native: {
                version: string;
                rendering?: unknown;
                program: {
                  registry: {
                    components: Array<{
                      type: string;
                      fields: Array<{ name: string; constraints?: unknown }>;
                    }>;
                  };
                };
              };
            };
          };
          if (mutation === 'oldBundle')
            bad.runtime.native.version = 'native-player/9';
          else if (mutation === 'noSelection')
            delete bad.runtime.native.rendering;
          else if (mutation === 'version')
            bad.runtime.native.rendering = { version: 'native-scene-render/2' };
          else if (mutation === 'null') bad.runtime.native.rendering = null;
          else
            delete bad.runtime.native.program.registry.components
              .find((d) => d.type === 'render:point-light')!
              .fields.find((f) => f.name === 'radius')!.constraints;
          const result = player(bad, 1, 'negative-' + mutation);
          assert.equal(result.exit, 1, JSON.stringify(result));
          rejected++;
        }
        return {
          sourceSelectionNegatives: 4,
          missingSelectedPort: 'REJECTED',
          playerSelectionOrSchemaNegatives: rejected,
          newSdkOperations: 0,
        };
      },
    },
    {
      id: 'selected-scene-catalog-admits-every-entry-and-rejects-mixed-or-downgraded-entry',
      run() {
        const fixture = createPointLightProject(output, 'catalog');
        files.push(...fixture.files);
        const scenes: Record<string, { manifest: string }> = {};
        for (let index = 0; index < 3; index++) {
          const manifestPath = `scripts/scene-${index}.json`,
            scenePath = `scenes/scene-${index}.game.json`;
          const scene = {
            ...structuredClone(fixture.scene),
            id: `scene:r15-point-${index}`,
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
        const definition = prepareNativeProjectDefinition(fixture.root);
        const built = prepareNativePlayerPackage(
          fixture.root,
          { id: 'fixture:r15-point', name: 'Point catalog', version: '1' },
          definition.scenePath,
          '0.4.0-preview.1',
        ).payload;
        const native = built.runtime.native as unknown as {
          version: string;
          scene_catalog: Record<
            string,
            { native: { version: string; rendering?: unknown } }
          >;
        };
        assert.equal(native.version, 'native-player/12');
        assert.equal(Object.keys(native.scene_catalog).length, 3);
        for (const entry of Object.values(native.scene_catalog))
          assert.equal(entry.native.version, 'native-player/11');
        const observed = player(built, 12, 'ordinary-catalog-player');
        assert.equal(observed.status, 'completed', JSON.stringify(observed));
        assert.equal(observed.renderSnapshot.payload.lights.length, 3);
        let rejected = 0;
        for (const mutation of [
          'bundleVersion',
          'noSelection',
          'wrongSelection',
        ]) {
          const bad = structuredClone(built);
          const entry = Object.values(
            (bad.runtime.native as unknown as typeof native).scene_catalog,
          )[1]!.native;
          if (mutation === 'bundleVersion') entry.version = 'native-player/9';
          else if (mutation === 'noSelection') delete entry.rendering;
          else entry.rendering = { version: 'native-scene-render/2' };
          const result = player(bad, 1, 'catalog-negative-' + mutation);
          assert.equal(result.exit, 1, JSON.stringify(result));
          rejected++;
        }
        const unselected = {
          ...structuredClone(fixture.manifest),
          version: 'game-project/7',
          rendering: undefined,
          builtin_components: fixture.manifest.builtin_components.filter(
            (type: string) => type !== 'render:point-light',
          ),
          scene: 'scenes/legacy.game.json',
        };
        const plain = structuredClone(fixture.scene);
        plain.id = 'scene:r15-unselected';
        plain.objects = plain.objects.filter(
          (object) =>
            !object.components.some((c) => c.type === 'render:point-light'),
        );
        // The unselected scene is otherwise valid, so catalog rejection proves the
        // explicit selection boundary rather than an unrelated point-type error.
        fixture.put(unselected.scene, plain);
        fixture.put('scripts/scene-1.json', unselected);
        assert.throws(
          () =>
            prepareNativePlayerPackage(
              fixture.root,
              { id: 'fixture:r15-point', name: 'Mixed catalog', version: '1' },
              definition.scenePath,
              '0.4.0-preview.1',
            ),
          /explicit selection in every scene/u,
        );
        return {
          sceneEntries: 3,
          bundle: 'native-player/12',
          ordinarySdkTicks: 12,
          playerEntryNegatives: rejected,
          mixedSelectedSource: 'REJECTED',
          actualSceneSwitch: 'NOT_RUN_IN_THIS_GATE',
        };
      },
    },
    {
      id: 'original-tests-and-pending-parent-targets-remain-explicit',
      run() {
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        const preserved = retainedRustAssertions();
        return {
          originalTests: preserved.originalTests,
          originalAssertions: preserved.retainedMacroAssertions,
          currentRustRegression: regression.report,
          shaderPixelQualification: 'NOT_RUN_IN_THIS_GATE',
          fullWorkload: 'NOT_RUN',
          directionalShadowCameraMaterialsCullLod: 'PENDING',
          animationController: 'UNAVAILABLE',
          acceptedR15Tasks: 2,
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    'scripts/engine/check-r15-point-light-delivery.ts',
    'scripts/engine/point-light-project-fixture.ts',
    'scripts/engine/rust-preservation.ts',
    'docs/design/R15-RENDER-DELIVERY-CONTRACT.json',
    'docs/design/R15-POINT-LIGHT-SOURCE-CONTRACT.json',
    'docs/design/R15-COMPONENT-VALUE-CONSTRAINTS.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
