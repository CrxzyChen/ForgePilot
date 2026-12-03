import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createPointLightProject } from './point-light-project-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { NATIVE_CAMERA3D_DESCRIPTOR } from '../../studio/contracts/native-camera3d-descriptor.ts';
import { componentRuntimeSupport } from '../../studio/capabilities/runtime-support.ts';
import contract from '../../docs/design/R15-CAMERA-SOURCE-CONTRACT.json' with { type: 'json' };
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-camera-delivery', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-camera-delivery/run-'),
  ),
  files: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
}
function player(pkg: unknown, ticks: number, name: string) {
  const input = raw(name + '-package', pkg),
    request = raw(name + '-request', { ticks, inputs: [] }),
    observation = join(output, name + '-observation.json');
  const run = spawnSync(
    resolve('target/debug/ai-game-player.exe'),
    [
      '--package',
      input,
      '--observe-runtime',
      observation,
      '--request',
      request,
    ],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 60_000,
      maxBuffer: 8 * 1024 * 1024,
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
await runEngineGate(
  'R15',
  'r15-render-animation/1',
  'camera-delivery',
  'SELECTED_CAMERA_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'fresh-sdk-camera-changes-static-list-reuse-player-parity-and-checkpoint-rebuild',
      async run() {
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        assert.deepEqual(NATIVE_CAMERA3D_DESCRIPTOR, contract.component);
        const fixture = createPointLightProject(output, 'camera');
        const support = componentRuntimeSupport(fixture.root)(
          'render:camera3d',
          true,
        );
        assert.equal(support.state, 'available');
        assert(
          support.limitations.some((text) =>
            text.includes('orthographicHeight'),
          ),
        );
        files.push(...fixture.files);
        fixture.scene.objects.find(
          (o) => o.id === 'fixture:camera',
        )!.components[1]!.data.projection = 'orthographic';
        fixture.put(fixture.manifest.scene, fixture.scene);
        fixture.put(
          'scripts/light.ts',
          `import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){
   if(ctx.tick===0)ctx.writeField('fixture:camera','instance:camera3d','/orthographicHeight',15);
   if(ctx.tick===1){try{ctx.writeField('fixture:camera','instance:camera3d','/orthographicHeight',0);}catch(e){if((e as {code:string}).code==='SDK_SCHEMA_INVALID'){ctx.setState({rejected:true});return;}throw e;}throw Error('constraint bypass');}
   if(ctx.tick===2)ctx.writeField('fixture:camera','instance:camera3d','/projection','perspective');
  }});`,
        );
        const session = await NativeProjectSession.open(
          fixture.root,
          resolve('target/debug/game-runtime.exe'),
          { render: true },
        );
        let restored:
          | Awaited<ReturnType<typeof NativeProjectSession.open>>
          | undefined;
        try {
          const initial = session.renderSnapshot(1, 0)!;
          assert.equal(initial.payload.cameras[0]!.orthographicHeight, 30);
          assert.equal(
            initial.payload.cameras[0]!.verticalFovRadians,
            undefined,
          );
          await session.advance([[]]);
          const checkpoint = await session.checkpoint();
          restored = await NativeProjectSession.open(
            fixture.root,
            resolve('target/debug/game-runtime.exe'),
            { render: true },
          );
          await restored.restore(checkpoint);
          assert.deepEqual(
            restored.renderSnapshot(1, 0)?.payload,
            session.renderSnapshot(1, 1)!.payload,
          );
          for (let i = 0; i < 4; i++) {
            assert.equal((await session.advance([[]])).failure, null);
            assert.equal((await restored.advance([[]])).failure, null);
            assert.deepEqual(
              await restored.checkpoint(),
              await session.checkpoint(),
            );
            assert.deepEqual(
              restored.renderSnapshot(1, i + 1)?.payload,
              session.renderSnapshot(1, i + 1)!.payload,
            );
            assert.equal(
              session.renderSnapshot(1, i + 1)!.payload.drawables,
              initial.payload.drawables,
            );
          }
          const definition = prepareNativeProjectDefinition(fixture.root),
            pkg = prepareNativePlayerPackage(
              fixture.root,
              { id: 'fixture:r15-camera', name: 'Camera', version: '1' },
              definition.scenePath,
              '0.4.0-preview.1',
            ).payload;
          const observed = player(pkg, 5, 'camera');
          assert.equal(observed.status, 'completed', JSON.stringify(observed));
          assert.deepEqual(
            observed.renderSnapshot.payload,
            session.renderSnapshot(1, 5)!.payload,
          );
          const final = session.renderSnapshot(1, 5)!;
          assert(final.payload.cameras[0]!.verticalFovRadians);
          assert.equal(final.payload.cameras[0]!.orthographicHeight, undefined);
          raw('camera-source-state', { initial, checkpoint, final, observed });
          return {
            ordinarySdkTicks: 5,
            restoreAdditionalMatchingTicks: 4,
            scalarConstraint: 'REJECTED_BEFORE_MUTATION',
            staticDrawables: 'SAME_IDENTITY',
            full512And32Qualification: 'NOT_RUN',
          };
        } finally {
          await restored?.close();
          await session.close();
        }
      },
    },
    {
      id: 'strict-camera-source-primary-and-player-schema-negatives',
      run() {
        const fixture = createPointLightProject(output, 'negatives');
        files.push(...fixture.files);
        const original = structuredClone(fixture.scene),
          camera = original.objects.find((o) => o.id === 'fixture:camera')!
            .components[1]!;
        const mutations = [
          { projection: 'panorama' },
          { orthographicHeight: 0 },
          { orthographicHeight: 1e100 },
          { near: 0 },
          { far: 0.05 },
          { fieldOfView: 180 },
          { clearColor: '#00000080' },
          { primary: false },
          { extraHandle: 1 },
        ];
        for (const mutation of mutations) {
          const bad = structuredClone(original);
          Object.assign(
            bad.objects.find((o) => o.id === 'fixture:camera')!.components[1]!
              .data,
            mutation,
          );
          fixture.put(fixture.manifest.scene, bad);
          assert.throws(
            () => prepareNativeProjectDefinition(fixture.root),
            /camera|Camera/u,
          );
        }
        const duplicate = structuredClone(original),
          extra = structuredClone(
            duplicate.objects.find((o) => o.id === 'fixture:camera')!,
          );
        extra.id = 'fixture:camera2';
        extra.order = 8;
        duplicate.objects.push(extra);
        fixture.put(fixture.manifest.scene, duplicate);
        assert.throws(
          () => prepareNativeProjectDefinition(fixture.root),
          /primary/u,
        );
        fixture.put(fixture.manifest.scene, original);
        const definition = prepareNativeProjectDefinition(fixture.root),
          pkg = prepareNativePlayerPackage(
            fixture.root,
            { id: 'fixture:r15-camera', name: 'Camera', version: '1' },
            definition.scenePath,
            '0.4.0-preview.1',
          ).payload;
        const bad = structuredClone(pkg) as unknown as {
          runtime: {
            native: {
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
        delete bad.runtime.native.program.registry.components
          .find((c) => c.type === 'render:camera3d')!
          .fields.find((f) => f.name === 'projection')!.constraints;
        const rejected = player(bad, 1, 'weak-camera-schema');
        assert.equal(rejected.exit, 1, JSON.stringify(rejected));
        assert.match(rejected.error, /camera schema/u);
        return {
          sourceNegatives: mutations.length + 1,
          independentPlayerWeakSchema: 'REJECTED',
          dormantFieldsValidated: true,
          defaultNear: camera.data.near,
        };
      },
    },
    {
      id: 'relational-camera-failure-after-committed-sdk-tick-is-terminal-in-both-hosts',
      async run() {
        const fixture = createPointLightProject(output, 'relational');
        files.push(...fixture.files);
        fixture.put(
          'scripts/light.ts',
          `import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){ctx.writeField('fixture:camera','instance:camera3d','/far',0.05);}});`,
        );
        const definition = prepareNativeProjectDefinition(fixture.root),
          pkg = prepareNativePlayerPackage(
            fixture.root,
            { id: 'fixture:r15-camera', name: 'Camera', version: '1' },
            definition.scenePath,
            '0.4.0-preview.1',
          ).payload;
        const session = await NativeProjectSession.open(
          fixture.root,
          resolve('target/debug/game-runtime.exe'),
          { render: true },
        );
        try {
          await assert.rejects(session.advance([[]]), /projection|camera/u);
          assert.equal(session.renderSnapshot(1, 1), undefined);
          await assert.rejects(session.advance([[]]), /failed session/u);
          assert.equal(session.transportResidency.childProcesses, 0);
        } finally {
          await session.close();
        }
        const rejected = player(pkg, 2, 'relational-failure');
        assert.equal(rejected.exit, 1, JSON.stringify(rejected));
        assert.match(rejected.error, /camera projection|projection/u);
        return {
          runtimeWorldTickMayHaveCommitted: true,
          selectedHost: 'TERMINAL_NO_STALE_FRAME',
          player: 'REJECTED_NO_SUCCESS_FRAME',
          worldSolverOrIoRollback: 'NOT_CLAIMED',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    'scripts/engine/check-r15-camera-delivery.ts',
    'scripts/engine/point-light-project-fixture.ts',
    'docs/design/R15-CAMERA-SOURCE-CONTRACT.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
