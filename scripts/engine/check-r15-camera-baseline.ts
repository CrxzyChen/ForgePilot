import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { createPointLightProject } from './point-light-project-fixture.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-camera-baseline', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r15-camera-baseline/run-'),
);
const dependencies = buildSync({
  entryPoints: ['studio/compiler/native-project-loader.ts'],
  bundle: true,
  platform: 'node',
  packages: 'external',
  write: false,
  metafile: true,
  logLevel: 'silent',
});
const files: string[] = [];
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'camera-before',
  'BASELINE',
  [
    {
      id: 'fresh-selected-source-orthographic-fields-real-compiler-host-support-before-implementation',
      async run() {
        const fixture = createPointLightProject(output);
        files.push(...fixture.files);
        const camera = fixture.scene.objects.find(
          (o) => o.id === 'fixture:camera',
        )!.components[1]!;
        Object.assign(camera.data, {
          projection: 'orthographic',
          orthographicHeight: 30,
        });
        fixture.put(fixture.manifest.scene, fixture.scene);
        const definition = prepareNativeProjectDefinition(fixture.root);
        const registry = definition.command.registry as {
          components: Array<{ type: string; fields: Array<{ name: string }> }>;
        };
        assert.equal(
          registry.components
            .find((c) => c.type === 'render:camera3d')!
            .fields.some((f) => f.name === 'projection'),
          false,
        );
        let rejection = '',
          ignoredProjection: unknown;
        try {
          const session = await NativeProjectSession.open(
            fixture.root,
            resolve('target/debug/game-runtime.exe'),
            { render: true },
          );
          try {
            const camera = session.renderSnapshot(1, 0)!.payload.cameras[0]!;
            assert.equal(camera.orthographicHeight, undefined);
            assert(camera.verticalFovRadians);
            ignoredProjection = camera;
          } finally {
            await session.close();
          }
        } catch (error) {
          rejection = String(error);
        }
        assert(rejection || ignoredProjection);
        const path = join(output, 'actual-observation.json');
        writeFileSync(
          path,
          JSON.stringify({
            status: 'UNAVAILABLE_BEFORE_IMPLEMENTATION',
            compiler: 'ADMITS_UNDECLARED_FIELDS',
            rejection,
            ignoredProjection,
            sourceObjects: 7,
          }) + '\n',
        );
        files.push(path);
        return {
          compiler: 'ADMITS_UNDECLARED_FIELDS',
          rejection,
          ignoredProjection,
          actualGpuCameraQualification: 'NOT_RUN',
          parentBaseline: 'UNCHANGED',
        };
      },
    },
  ],
  [
    ...Object.keys(dependencies.metafile!.inputs),
    'studio/runtime-host/native-project-session.ts',
    'studio/presentation/native-render3d.ts',
    'scripts/engine/check-r15-camera-baseline.ts',
    'scripts/engine/point-light-project-fixture.ts',
    'docs/design/R15-CAMERA-SOURCE-CONTRACT.json',
    'target/debug/game-runtime.exe',
  ],
  () => files,
);
