import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createSpriteProject } from './sprite-project-fixture.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { NATIVE_SPRITE2D_DESCRIPTOR } from '../../studio/contracts/native-sprite2d-descriptor.ts';
import contract from '../../docs/design/R15-SPRITE-SOURCE-CONTRACT.json' with { type: 'json' };
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';
import { affineSpriteGeometry } from '../../studio/presentation/affine-sprite-geometry.ts';
mkdirSync('artifacts/engine-functional/r15-sprite-source', { recursive: true });
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r15-sprite-source/run-'),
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
      timeout: 60000,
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
  'sprite-delivery',
  'SELECTED_SPRITE_PARTIAL_NOT_ACCEPTED',
  [
    {
      id: 'sprite-input-corners-match-top-origin-pivot-and-full-affine',
      run() {
        const m = [-1, 0.25, 0.5, 2, 3, 4],
          size = [2, 3],
          pivot = [0.25, 0.75],
          scale = 40,
          view = [1, 0, 0, 1];
        const actual = affineSpriteGeometry(
          m,
          size,
          pivot,
          scale,
          [0, 0],
          1280,
          720,
          view,
        );
        const expected = [
          [0, 1],
          [1, 1],
          [1, 0],
          [0, 0],
        ].map(([x, y]) => {
          const lx = (x! - 0.25) * 2,
            ly = (y! - (1 - 0.75)) * 3;
          return [
            640 + (3 - lx + 0.5 * ly) * scale,
            360 - (4 + 0.25 * lx + 2 * ly) * scale,
          ];
        });
        assert.deepEqual(actual.corners, expected);
        return {
          pivot: 'TOP_ORIGIN',
          mirroredAndSheared: true,
          publicHandles: 0,
        };
      },
    },
    {
      id: 'fresh64-source-ordinary-sdk-player-parity-save-hierarchy-texture-and-static-reuse',
      async run() {
        const regression = verifiedRustRegression();
        files.push(
          regression.report,
          ...regression.runs.map((r: { log: string }) => r.log),
        );
        assert.deepEqual(NATIVE_SPRITE2D_DESCRIPTOR, contract.component);
        const fixture = createSpriteProject(output, 'source');
        files.push(...fixture.files);
        const definition = prepareNativeProjectDefinition(fixture.root);
        raw('compiled-definition', definition);
        const pkg = prepareNativePlayerPackage(
          fixture.root,
          { id: 'fixture:r15-sprites', name: 'Sprites', version: '1' },
          definition.scenePath,
          '0.4.0-preview.1',
        ).payload;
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
          assert.equal(initial.payload.drawables.length, 64);
          assert(
            initial.payload.drawables.every(
              (d) =>
                d.asset?.kind === 'image' &&
                d.atlasRegionUnits === 'pixels' &&
                d.transform2d?.matrix?.length === 6,
            ),
          );
          const snapshots = [initial];
          for (let tick = 1; tick <= 15; tick++) {
            assert.equal((await session.advance([[]])).failure, null);
            const snapshot = session.renderSnapshot(1, tick)!;
            assert(snapshot);
            snapshots.push(snapshot);
            if (tick === 3) {
              const checkpoint = await session.checkpoint();
              restored = await NativeProjectSession.open(
                fixture.root,
                resolve('target/debug/game-runtime.exe'),
                { render: true },
              );
              await restored.restore(checkpoint);
              assert.deepEqual(
                restored.renderSnapshot(1, 0)!.payload,
                snapshot.payload,
              );
            } else if (tick > 3) {
              assert.equal((await restored!.advance([[]])).failure, null);
              assert.deepEqual(
                await restored!.checkpoint(),
                await session.checkpoint(),
              );
              assert.deepEqual(
                restored!.renderSnapshot(1, tick)!.payload,
                snapshot.payload,
              );
            }
            const observed = player(pkg, tick, 'tick-' + tick);
            assert.equal(
              observed.status,
              'completed',
              JSON.stringify(observed),
            );
            assert.deepEqual(
              observed.renderSnapshot.payload,
              snapshot.payload,
              'Player/Studio DTO parity at' + tick,
            );
          }
          const d = (tick: number, id: string) =>
            snapshots[tick]!.payload.drawables.find((d) => d.objectId === id)!;
          assert.deepEqual(d(2, 'fixture:sprite-0').atlasRegion, [0, 0, 1, 1]);
          assert.deepEqual(d(3, 'fixture:sprite-0').atlasRegion, [1, 1, 1, 1]);
          assert.equal(d(4, 'fixture:sprite-1').filter, 'nearest');
          assert.deepEqual(
            d(5, 'fixture:sprite-2').tint,
            [0.501960784314, 0.501960784314, 0.501960784314, 0.501960784314],
          );
          assert.equal(d(6, 'fixture:sprite-3').visible, false);
          assert.equal(d(7, 'fixture:sprite-4'), undefined);
          assert.equal(d(8, 'fixture:sprite-5'), undefined);
          assert.equal(
            d(9, 'fixture:sprite-8').asset!.id,
            'image:r15-replacement',
          );
          assert.deepEqual(d(10, 'fixture:sprite-8'), d(9, 'fixture:sprite-8'));
          assert.notDeepEqual(
            d(11, 'fixture:sprite-7').transform2d!.matrix,
            d(10, 'fixture:sprite-7').transform2d!.matrix,
          );
          assert.notDeepEqual(
            d(12, 'fixture:sprite-7').transform2d!.matrix,
            d(11, 'fixture:sprite-7').transform2d!.matrix,
          );
          assert.equal(
            snapshots[14]!.payload.drawables,
            snapshots[13]!.payload.drawables,
          );
          assert.equal(
            snapshots[15]!.payload.drawables,
            snapshots[14]!.payload.drawables,
          );
          assert.equal(d(5, 'fixture:sprite-63'), d(0, 'fixture:sprite-63'));
          raw('actual-sdk-snapshots', snapshots);
          raw('final-checkpoint', await session.checkpoint());
          return {
            sprites: 64,
            actualSdkTicks: 15,
            independentPlayerTicks: 15,
            restoredMatchingTicks: 12,
            newSdkOperations: 0,
            fullFramePerformance: 'NOT_RUN',
            mixedSpriteDelivery: 'UNAVAILABLE',
          };
        } finally {
          await restored?.close();
          await session.close();
        }
      },
    },
    {
      id: 'strict-source-decoded-atlas-image-and-player-dynamic-schema-negatives',
      run() {
        const fixture = createSpriteProject(output, 'negatives');
        files.push(...fixture.files);
        const original = structuredClone(fixture.scene);
        const mutations = [
          { atlasRegion: '64,0,1,1' },
          { atlasRegion: '0,0,65,1' },
          { atlasRegion: '0,0,0,1' },
          { atlasRegion: '0,0,0.5,1' },
          { atlasRegion: '0,0,-1,1' },
          { texture: 'image:missing' },
          { filter: 'trilinear' },
          { size: { x: 0, y: 1 } },
          { pivot: { x: 1.5, y: 0 } },
          { tint: 'white' },
          { layer: 1000001 },
          { extraHandle: 1 },
        ];
        for (const mutation of mutations) {
          const scene = structuredClone(original);
          Object.assign(scene.objects[1]!.components[1]!.data, mutation);
          fixture.put(fixture.manifest.scene, scene);
          assert.throws(() => prepareNativeProjectDefinition(fixture.root));
        }
        const noCamera = structuredClone(original);
        noCamera.objects[0]!.components[1]!.data.primary = false;
        fixture.put(fixture.manifest.scene, noCamera);
        assert.throws(
          () => prepareNativeProjectDefinition(fixture.root),
          /camera/u,
        );
        fixture.put(fixture.manifest.scene, original);
        const definition = prepareNativeProjectDefinition(fixture.root),
          pkg = prepareNativePlayerPackage(
            fixture.root,
            {
              id: 'fixture:r15-sprite-negatives',
              name: 'Sprites',
              version: '1',
            },
            definition.scenePath,
            '0.4.0-preview.1',
          ).payload;
        const native = (
          pkg.runtime as unknown as {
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
          }
        ).native;
        for (const enumeration of [
          ['image:r15-atlas'],
          ['image:missing'],
          ['image:r15-atlas', 'image:r15-replacement', 'mesh:wrong'],
        ]) {
          const bad = structuredClone(pkg),
            n = (bad.runtime as unknown as { native: typeof native }).native;
          n.program.registry.components
            .find((c) => c.type === 'render:sprite2d')!
            .fields.find((f) => f.name === 'texture')!.constraints = {
            enum: enumeration,
          };
          const result = player(bad, 0, 'bad-enum-' + enumeration.length);
          assert.equal(result.exit, 1);
          assert.match(result.error, /sprite schema/u);
        }
        return {
          sourceNegatives: mutations.length + 1,
          independentPlayerSchemaNegatives: 3,
          decodedAtlasBounds: 'REAL_RUST_DECODER',
          qualification: 'NOT_ACCEPTED',
        };
      },
    },
    {
      id: 'post-commit-relational-or-region-failure-never-publishes-old-current-frame',
      async run() {
        const fixture = createSpriteProject(output, 'terminal');
        files.push(...fixture.files);
        fixture.put(
          'scripts/sprites.ts',
          `import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){ctx.writeField('fixture:sprite-0','instance:sprite2d','/atlasRegion','4096,0,1,1');}});`,
        );
        const session = await NativeProjectSession.open(
          fixture.root,
          resolve('target/debug/game-runtime.exe'),
          { render: true },
        );
        try {
          await assert.rejects(session.advance([[]]), /pixel|Pixel/u);
          assert.equal(session.renderSnapshot(1, 1), undefined);
          await assert.rejects(session.advance([[]]), /failed session/u);
          assert.equal(session.transportResidency.childProcesses, 0);
        } finally {
          await session.close();
        }
        const definition = prepareNativeProjectDefinition(fixture.root),
          pkg = prepareNativePlayerPackage(
            fixture.root,
            { id: 'fixture:r15-sprite-failure', name: 'Sprites', version: '1' },
            definition.scenePath,
            '0.4.0-preview.1',
          ).payload;
        const result = player(pkg, 1, 'terminal');
        assert.equal(result.exit, 1);
        assert.match(result.error, /SPRITE_INVALID/u);
        return {
          worldTickMayHaveCommitted: true,
          terminalHostAndPlayer: true,
          solverOrIoRollback: 'NOT_CLAIMED',
        };
      },
    },
  ],
  [
    ...nativeRuntimeEvidenceSources(),
    'scripts/engine/check-r15-sprite-delivery.ts',
    'scripts/engine/sprite-project-fixture.ts',
    'docs/design/R15-SPRITE-SOURCE-CONTRACT.json',
    'target/debug/game-runtime.exe',
    'target/debug/ai-game-player.exe',
  ],
  () => files,
);
