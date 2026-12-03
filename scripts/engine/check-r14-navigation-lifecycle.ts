import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMotionFixture, motionBodyId } from './motion-fixture.ts';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';

mkdirSync('artifacts/engine-functional/r14-navigation-lifecycle', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r14-navigation-lifecycle/run-'),
);
const runtime = resolve(process.argv[2] ?? 'target/release/game-runtime.exe'),
  player = resolve(process.argv[3] ?? 'target/release/ai-game-player.exe'),
  files: string[] = [];
function raw(name: string, value: unknown) {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
}
await runEngineGate(
  'R14',
  'r14-navigation-scenarios/1',
  'navigation-lifecycle',
  'IMPLEMENTATION',
  [
    {
      id: 'actual-full-scale-navigation-source-change-rejects-obsolete-save',
      async run() {
        const fixture = createMotionFixture(output, 'source-change');
        files.push(...fixture.files);
        const keys = Array.from({ length: 256 }, (_, i) => ({
          object: motionBodyId(i),
          component: 'instance:t',
        }));
        const original = await NativeProjectSession.open(
          fixture.root,
          runtime,
          { render: false, observeSdkAccess: true },
        );
        let fresh: NativeProjectSession | undefined;
        try {
          const result = await original.advance([[]]);
          assert.equal(result.failure, null, JSON.stringify(result.failure));
          const store = new PlayerSaveStore(
            join(output, 'revision-slots'),
            'fixture:r14-source-change',
          );
          await original.savePersistent(store, 'slot-0');
          const source = join(fixture.root, 'navigation/main.json'),
            value = JSON.parse(readFileSync(source, 'utf8'));
          value.config.slope_degrees = 44;
          writeFileSync(source, JSON.stringify(value));
          fresh = await NativeProjectSession.open(fixture.root, runtime, {
            render: false,
            observeSdkAccess: true,
          });
          const before = await fresh.observeNative(keys);
          await assert.rejects(fresh.loadPersistent(store, 'slot-0'), {
            code: 'NATIVE_SAVE_REVISION_CONFLICT',
          });
          const after = await fresh.observeNative(keys);
          assert.deepEqual(after.components, before.components);
          const advanced = await fresh.advance([[]]);
          assert.equal(
            advanced.failure,
            null,
            JSON.stringify(advanced.failure),
          );
          await fresh.savePersistent(store, 'slot-1');
          assert.notDeepEqual(store.read('slot-0'), store.read('slot-1'));
          raw('source-change', {
            before,
            after,
            rejection: 'NATIVE_SAVE_REVISION_CONFLICT',
            freshStillUsable: true,
            old: store.read('slot-0'),
            current: store.read('slot-1'),
          });
          return {
            bodies: 256,
            agents: 64,
            changed: 'authoritative navigation config45 ->44',
            staleSaveRejected: true,
            rejectionAtomic: true,
            qualification: 'NOT_RUN',
          };
        } finally {
          for (const s of [original, fresh])
            if (s) {
              await s.close();
              assert.equal(s.transportResidency.childProcesses, 0);
            }
        }
      },
    },
    {
      id: 'actual-64-agent-cancel-retarget-and-complete-solver-save',
      async run() {
        const fixture = createMotionFixture(output, 'lifecycle');
        const manifest = JSON.parse(
          readFileSync(join(fixture.root, 'scripts/runtime.json'), 'utf8'),
        );
        manifest.physics.version = 'native-scene-physics/2';
        manifest.physics.layers.forEach((l: { restitution: number }) => {
          l.restitution = 0;
        });
        writeFileSync(
          join(fixture.root, 'scripts/runtime.json'),
          JSON.stringify(manifest),
        );
        const source = join(fixture.root, 'scripts/motion-3d.ts');
        let code = readFileSync(source, 'utf8');
        code = code.replace(
          '  state.arrived=arrived;',
          `  if(!ctx.cancelNavigation)throw Error('selected cancel SDK absent');
      if(ctx.tick===200){if(arrived!==64)throw Error('initial arrival '+arrived);for(let i=0;i<64;i++)ctx.cancelNavigation(('agent:'+i) as SemanticId);}
      if(ctx.tick===201)for(let i=0;i<64;i++){const r=ctx.readNavigation(('agent:'+i) as SemanticId);if(r?.status!=='cancelled'||r.following!=='Stopped'||r.destinationVersion!==1)throw Error('cancel receipt '+JSON.stringify({i,r}));}
      if(ctx.tick===202)for(let i=0;i<64;i++)ctx.navigate({agent:('agent:'+i) as SemanticId,target:[-16+3*(i%8)+.75,.1,-16+3*Math.floor(i/8)]});
      if(ctx.tick>=203)for(let i=0;i<64;i++){const r=ctx.readNavigation(('agent:'+i) as SemanticId);if(r?.destinationVersion!==2||r.meshRevision!==4||r.status==='cancelled')throw Error('old result overwrote retarget '+JSON.stringify({i,r}));}
      if(ctx.tick===299&&arrived!==64)throw Error('retarget arrival '+arrived);
      state.arrived=arrived;`,
        );
        writeFileSync(source, code);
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
            source,
          ],
          { encoding: 'utf8', windowsHide: true, timeout: 30000 },
        );
        raw('typecheck', {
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
        try {
          const original = await open(),
            trace = [];
          for (let tick = 0; tick < 125; tick++) {
            const r = await original.advance([[]]);
            trace.push(r);
            assert.equal(r.failure, null, JSON.stringify(r.failure));
          }
          const store = new PlayerSaveStore(
            join(output, 'slots'),
            'fixture:r14-navigation-lifecycle',
          );
          await original.savePersistent(store, 'slot-0');
          const restored = await open();
          assert.equal(
            (await restored.loadPersistent(store, 'slot-0')).status,
            'loaded',
          );
          await restored.savePersistent(store, 'slot-1');
          assert.deepEqual(store.read('slot-0'), store.read('slot-1'));
          for (let tick = 125; tick < 300; tick++) {
            const a = await original.advance([[]]),
              b = await restored.advance([[]]);
            trace.push(a);
            assert.equal(a.failure, null, JSON.stringify(a.failure));
            assert.equal(b.failure, null, JSON.stringify(b.failure));
          }
          await original.savePersistent(store, 'slot-2');
          await restored.savePersistent(store, 'slot-3');
          assert.deepEqual(store.read('slot-2'), store.read('slot-3'));
          const keys = Array.from({ length: 256 }, (_, i) => ({
            object: motionBodyId(i),
            component: 'instance:t',
          }));
          const a = await original.observeNative(keys),
            b = await restored.observeNative(keys);
          assert.deepEqual(a.components, b.components);
          assert.equal(a.components.length, 256);
          raw('sdk', {
            trace,
            observation: a,
            saved: store.read('slot-2'),
            completeSaveContinuationEqual: true,
          });
          const packagePath = join(fixture.root, 'lifecycle-package.json');
          writeFileSync(
            packagePath,
            JSON.stringify(
              prepareNativePlayerPackage(
                fixture.root,
                {
                  id: 'fixture:r14-navigation-lifecycle',
                  name: 'Navigation lifecycle',
                  version: '1',
                },
                fixture.scenes[1]!,
                '0.4.0-preview.1',
              ).payload,
            ),
          );
          files.push(packagePath);
          const request = raw('player-request', { ticks: 300, inputs: [] }),
            observationPath = join(output, 'player.json');
          const child = spawnSync(
            player,
            [
              '--package',
              packagePath,
              '--observe-runtime',
              observationPath,
              '--request',
              request,
            ],
            {
              encoding: 'utf8',
              windowsHide: true,
              timeout: 120000,
              maxBuffer: 8 * 1024 * 1024,
            },
          );
          raw('player-process', {
            exit: child.status,
            error: child.error?.message,
            stdout: child.stdout,
            stderr: child.stderr,
          });
          assert.equal(child.status, 0, child.stdout + child.stderr);
          files.push(observationPath);
          const observed = JSON.parse(readFileSync(observationPath, 'utf8'));
          const transforms = observed.components.filter(
            ([key]: [{ component: string }]) => key.component === 'instance:t',
          );
          assert.deepEqual(
            transforms,
            a.components.map((row) => [row.key, row.component]),
          );
          return {
            bodies: 256,
            characters: 32,
            agents: 64,
            physicalObstacles: 16,
            ticks: 300,
            cancelledAgents: 64,
            retargetedAgents: 64,
            retargetDestinationVersion: 2,
            obstacleRevision: 4,
            completeSolverSaveParity: true,
            playerTransformsMatching: true,
            qualification: 'NOT_RUN',
          };
        } finally {
          for (const s of sessions) {
            await s.close();
            assert.equal(s.transportResidency.childProcesses, 0);
          }
        }
      },
    },
  ],
  [
    'scripts/engine/check-r14-navigation-lifecycle.ts',
    'scripts/engine/motion-fixture.ts',
    'docs/design/R14-NAVIGATION-SCENARIOS.json',
    'docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json',
    runtime,
    player,
    ...nativeRuntimeEvidenceSources(),
  ],
  () => files,
);
