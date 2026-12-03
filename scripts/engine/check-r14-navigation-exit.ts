import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMotionFixture, motionBodyId } from './motion-fixture.ts';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';

mkdirSync('artifacts/engine-functional/r14-navigation-exit', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r14-navigation-exit/run-'),
);
const runtime = resolve('target/release/game-runtime.exe');
const player = resolve('target/release/ai-game-player.exe');
const files: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
}
await runEngineGate(
  'R14',
  'r14-navigation-scenarios/1',
  'navigation-exit',
  'PARTIAL_IMPLEMENTATION_NOT_ACCEPTED',
  [
    {
      id: 'actual-removed-agent-complete-restore-and-world-exit',
      async run() {
        const fixture = createMotionFixture(output, 'exit');
        const manifestPath = join(fixture.root, 'scripts/runtime.json');
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
        manifest.physics.version = 'native-scene-physics/2';
        manifest.physics.layers.forEach((layer: { restitution: number }) => {
          layer.restitution = 0;
        });
        writeFileSync(manifestPath, JSON.stringify(manifest));
        const script = join(fixture.root, 'scripts/motion-3d.ts');
        writeFileSync(
          script,
          readFileSync(script, 'utf8').replace(
            '  state.arrived=arrived;',
            `
    if(!ctx.destroyPhysicsObject)throw Error('destroy SDK absent');
    if(ctx.tick===4)ctx.destroyPhysicsObject('motion:body-000');
    if(ctx.tick>=5){const r=ctx.readNavigation('agent:0');if(r?.status!=='cancelled'||r.following!=='Stopped'||r.error!==null)throw Error('ghost agent '+JSON.stringify(r));}
    if(ctx.tick===239&&arrived!==63)throw Error('remaining agents '+arrived);
    state.arrived=arrived;`,
          ),
        );
        const typed = spawnSync(
          process.execPath,
          [
            resolve('node_modules/typescript/bin/tsc'),
            '--strict',
            '--noEmit',
            '--target',
            'ES2022',
            '--module',
            'commonjs',
            '--skipLibCheck',
            join(fixture.root, 'scripts/game-sdk.d.ts'),
            script,
          ],
          { encoding: 'utf8', windowsHide: true, timeout: 30000 },
        );
        raw('types', {
          exit: typed.status,
          stdout: typed.stdout,
          stderr: typed.stderr,
        });
        assert.equal(typed.status, 0, typed.stdout + typed.stderr);
        files.push(...fixture.files);
        const sessions: NativeProjectSession[] = [];
        const open = async () => {
          const s = await NativeProjectSession.open(fixture.root, runtime, {
            render: false,
            observeSdkAccess: true,
          });
          sessions.push(s);
          return s;
        };
        const keys = Array.from({ length: 256 }, (_, i) => ({
          object: motionBodyId(i),
          component: 'instance:t',
        }));
        try {
          const original = await open();
          const initial = await original.observeNative(keys);
          for (let tick = 0; tick < 5; tick++) {
            const r = await original.advance([[]]);
            raw('initial-' + tick, r);
            assert.equal(r.failure, null, JSON.stringify(r.failure));
          }
          const store = new PlayerSaveStore(
            join(output, 'slots'),
            'fixture:r14-navigation-exit',
          );
          await original.savePersistent(store, 'slot-0');
          const restored = await open();
          assert.equal(
            (await restored.loadPersistent(store, 'slot-0')).status,
            'loaded',
          );
          for (let tick = 5; tick < 240; tick += 8) {
            const frames = Array.from(
              { length: Math.min(8, 240 - tick) },
              () => [],
            );
            const a = await original.advance(frames),
              b = await restored.advance(frames);
            raw('batch-' + tick, a);
            assert.equal(a.failure, null, JSON.stringify(a.failure));
            assert.equal(b.failure, null, JSON.stringify(b.failure));
          }
          await original.savePersistent(store, 'slot-1');
          await restored.savePersistent(store, 'slot-2');
          assert.deepEqual(store.read('slot-1'), store.read('slot-2'));
          raw('complete-save', store.read('slot-1'));
          const observed = await original.observeNative(keys);
          assert.equal(
            observed.components.filter((row) => row.component !== null).length,
            255,
          );
          assert.equal(
            observed.components.find(
              (row) => row.key.object === motionBodyId(0),
            )!.component,
            null,
          );
          assert.deepEqual(
            (await restored.observeNative(keys)).components,
            observed.components,
          );
          const packagePath = join(fixture.root, 'exit-package.json');
          writeFileSync(
            packagePath,
            JSON.stringify(
              prepareNativePlayerPackage(
                fixture.root,
                {
                  id: 'fixture:r14-exit',
                  name: 'Navigation exit',
                  version: '1',
                },
                fixture.scenes[1]!,
                '0.4.0-preview.1',
              ).payload,
            ),
          );
          files.push(packagePath);
          const request = raw('request', { ticks: 240, inputs: [] }),
            observation = join(output, 'player.json');
          const child = spawnSync(
            player,
            [
              '--package',
              packagePath,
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
          raw('player-process', {
            exit: child.status,
            error: child.error?.message,
            stdout: child.stdout,
            stderr: child.stderr,
          });
          assert.equal(child.error, undefined);
          assert.equal(child.status, 0, child.stdout + child.stderr);
          files.push(observation);
          const result = JSON.parse(readFileSync(observation, 'utf8'));
          assert.deepEqual(
            result.components.filter(
              ([key]: [{ component: string }]) =>
                key.component === 'instance:t',
            ),
            observed.components
              .filter((row) => row.component !== null)
              .map((row) => [row.key, row.component]),
          );
          for (const session of [original, restored]) {
            await session.close();
            assert.equal(session.transportResidency.childProcesses, 0);
            assert.equal(session.transportResidency.queuedRequests, 0);
            await assert.rejects(session.advance([[]]), {
              code: 'NATIVE_LIFECYCLE_CLOSED',
            });
          }
          const fresh = await open();
          assert.equal(fresh.tick, 0);
          assert.deepEqual(
            (await fresh.observeNative(keys)).components,
            initial.components,
          );
          return {
            sourceBodies: 256,
            remainingBodies: 255,
            agents: 64,
            removedAgent: 'agent:0',
            removedTask: 'cancelled/Stopped',
            remainingArrived: 63,
            completeRestoreParity: true,
            playerMatching: true,
            closedRequestsRejected: true,
            freshWorldHasNoOldNavigationResults: true,
            scope:
              'Actual SDK body removal, selected complete restore, host world exit and cold replacement; no implicit scene streaming',
          };
        } finally {
          for (const session of sessions) {
            await session.close();
            assert.equal(session.transportResidency.childProcesses, 0);
          }
        }
      },
    },
    {
      id: 'actual-full-save-rejects-within-range-future-navigation-progress-tick',
      async run() {
        const fixture = createMotionFixture(output, 'future-tick');
        files.push(...fixture.files);
        const session = await NativeProjectSession.open(fixture.root, runtime, {
          render: false,
        });
        try {
          assert.equal((await session.advance([[]])).failure, null);
          const store = new PlayerSaveStore(
            join(output, 'future-slots'),
            'fixture:r14-future',
          );
          await session.savePersistent(store, 'slot-0');
          const saved = store.read('slot-0');
          assert.equal(saved.status, 'loaded');
          const data = structuredClone(saved.data) as {
            checkpoint: { base64: string };
          };
          const bytes = Buffer.from(data.checkpoint.base64, 'base64');
          assert.equal(bytes.subarray(0, 8).toString(), 'AIGEXEC2');
          const length = bytes.readUInt32LE(8),
            metadata = JSON.parse(bytes.subarray(48, 48 + length).toString());
          const worldText: string = metadata.navigation.world;
          const changed = worldText.replace(/"last_tick":0/u, '"last_tick":1');
          assert.notEqual(changed, worldText);
          const payload = changed.slice(
            changed.indexOf('"payload":') + 10,
            changed.lastIndexOf(',"digest":'),
          );
          const digest = createHash('sha256').update(payload).digest('hex');
          metadata.navigation.world = changed.replace(
            /"digest":"[a-f0-9]{64}"/u,
            '"digest":"' + digest + '"',
          );
          // Keep Rust's canonical numeric spelling and field order in every
          // untouched metadata byte; JS reserialization can change 0.0 to 0.
          const originalMetadata = bytes.subarray(48, 48 + length).toString();
          const forgedMetadata = originalMetadata.replace(
            JSON.stringify(worldText),
            JSON.stringify(metadata.navigation.world),
          );
          assert.notEqual(forgedMetadata, originalMetadata);
          const text = Buffer.from(forgedMetadata),
            header = Buffer.from(bytes.subarray(0, 48)),
            solver = bytes.subarray(48 + length);
          header.writeUInt32LE(text.length, 8);
          const hash = createHash('sha256')
            .update('native-physics-execution-save/2')
            .update(header.subarray(8, 16))
            .update(text)
            .update(solver)
            .digest();
          hash.copy(header, 16);
          data.checkpoint.base64 = Buffer.concat([
            header,
            text,
            solver,
          ]).toString('base64');
          store.write('slot-forged', saved.dataVersion, data);
          const before = await session.observeNative([
            { object: motionBodyId(0), component: 'instance:t' },
          ]);
          await assert.rejects(session.loadPersistent(store, 'slot-forged'), {
            code: 'SDK_NAVIGATION_SAVE_INVALID',
          });
          assert.deepEqual(
            (
              await session.observeNative([
                { object: motionBodyId(0), component: 'instance:t' },
              ])
            ).components,
            before.components,
          );
          await session.savePersistent(store, 'slot-1');
          assert.deepEqual(store.read('slot-0'), store.read('slot-1'));
          assert.equal((await session.advance([[]])).failure, null);
          raw('future-rejection', {
            tick: 1,
            forgedProgressTick: 1,
            rejected: 'SDK_NAVIGATION_SAVE_INVALID',
            checkpointUnchanged: true,
            continuationUsable: true,
          });
          return {
            agents: 64,
            bodies: 256,
            progressTick: 1,
            solverTick: 1,
            safeIntegerRange: true,
            rejected: 'SDK_NAVIGATION_SAVE_INVALID',
            checkpointUnchanged: true,
            sessionUsable: true,
          };
        } finally {
          await session.close();
          assert.equal(session.transportResidency.childProcesses, 0);
        }
      },
    },
  ],
  [
    'scripts/engine/check-r14-navigation-exit.ts',
    'scripts/engine/motion-fixture.ts',
    'docs/design/R14-NAVIGATION-SCENARIOS.json',
    'docs/design/R14-NAVIGATION-FOLLOW-CONTRACT.json',
    runtime,
    player,
    ...nativeRuntimeEvidenceSources(),
  ],
  () => files,
);
