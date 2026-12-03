import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMotionFixture, motionBodyId } from './motion-fixture.ts';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
mkdirSync('artifacts/engine-functional/r14-navigation-follow', {
  recursive: true,
});
const output = mkdtempSync(
    resolve('artifacts/engine-functional/r14-navigation-follow/run-'),
  ),
  runtime = resolve(process.argv[2] ?? 'target/release/game-runtime.exe'),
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
  'r14-navigation-follow/1',
  'navigation-follow',
  'IMPLEMENTATION',
  [
    {
      id: 'actual64-agent-crossing-terminates-with-attributable-arrival-or-blockage-and-full-restore',
      async run() {
        const fixture = createMotionFixture(output, 'cross-follow'),
          manifest = JSON.parse(
            readFileSync(join(fixture.root, 'scripts/runtime.json'), 'utf8'),
          );
        manifest.physics.version = 'native-scene-physics/2';
        manifest.physics.layers.forEach((layer: { restitution: number }) => {
          layer.restitution = 0;
        });
        writeFileSync(
          join(fixture.root, 'scripts/runtime.json'),
          JSON.stringify(manifest),
        );
        const source = join(fixture.root, 'scripts/motion-3d.ts');
        let code = readFileSync(source, 'utf8')
          .replace(
            '[-16+3*(index%8)+1.5,.1,-16+3*Math.floor(index/8)]',
            '[12+(index%8),.1,-16+3*Math.floor(index/8)]',
          )
          .replace(
            'arrived?:number;',
            'arrived?:number;blocked?:number;terminated?:number;',
          );
        code = code.replace(
          '  state.arrived=arrived;',
          `  let blocked=0;for(let i=0;i<64;i++){
    const agent=('agent:'+i) as SemanticId,r=ctx.readNavigation(agent);
    if(r?.status==='failed'){if(r.error!=='NAV_FOLLOW_BLOCKED'||r.following!=='Stopped')throw Error('incorrect terminal '+JSON.stringify({i,r}));blocked++;}
    const body=('motion:body-'+String(i).padStart(3,'0')) as SemanticId;
    const x=Number(ctx.readField(body,'instance:t','/position/x')),y=Number(ctx.readField(body,'instance:t','/position/y')),z=Number(ctx.readField(body,'instance:t','/position/z'));
    if(![x,y,z].every(Number.isFinite))throw Error('nonfinite anchor');
    for(let wall=0;wall<16;wall++){const dx=Math.max(Math.abs(x-10)-.25,0),dz=Math.max(Math.abs(z-(-15+2*wall))-.25,0);if(dx*dx+dz*dz<.245*.245)throw Error('physical wall bypass '+JSON.stringify({i,wall,x,y,z}));}
  }
  if(ctx.tick===2999&&(arrived+blocked!==64||arrived===0||blocked===0))throw Error('unterminated crossing '+JSON.stringify({arrived,blocked}));
  state.arrived=arrived;state.blocked=blocked;state.terminated=arrived+blocked;`,
        );
        writeFileSync(source, code);
        files.push(...fixture.files);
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
          const live = await open(),
            store = new PlayerSaveStore(
              join(output, 'slots'),
              'fixture:r14-follow',
            );
          for (let tick = 0; tick < 208; tick += 8) {
            const r = await live.advance(Array.from({ length: 8 }, () => []));
            assert.equal(r.failure, null, JSON.stringify(r.failure));
            raw('before-' + tick, r);
          }
          await live.savePersistent(store, 'slot-0');
          const restored = await open();
          assert.equal(
            (await restored.loadPersistent(store, 'slot-0')).status,
            'loaded',
          );
          await restored.savePersistent(store, 'slot-1');
          assert.deepEqual(store.read('slot-0'), store.read('slot-1'));
          for (let tick = 208; tick < 3000; tick += 8) {
            const frames = Array.from(
                { length: Math.min(8, 3000 - tick) },
                () => [],
              ),
              a = await live.advance(frames),
              b = await restored.advance(frames);
            assert.equal(a.failure, null, JSON.stringify(a.failure));
            assert.equal(b.failure, null, JSON.stringify(b.failure));
            raw('batch-' + tick, a);
          }
          await live.savePersistent(store, 'slot-2');
          await restored.savePersistent(store, 'slot-3');
          assert.deepEqual(store.read('slot-2'), store.read('slot-3'));
          raw('complete-save', store.read('slot-2'));
          const keys = Array.from({ length: 256 }, (_, i) => ({
            object: motionBodyId(i),
            component: 'instance:t',
          }));
          const observed = await live.observeNative(keys),
            continued = await restored.observeNative(keys);
          assert.deepEqual(observed.components, continued.components);
          raw('sdk-observation', observed);
          const packagePath = join(fixture.root, 'follow-package.json');
          writeFileSync(
            packagePath,
            JSON.stringify(
              prepareNativePlayerPackage(
                fixture.root,
                {
                  id: 'fixture:r14-follow',
                  name: 'Navigation follow',
                  version: '1',
                },
                fixture.scenes[1]!,
                '0.4.0-preview.1',
              ).payload,
            ),
          );
          files.push(packagePath);
          const request = raw('player-request', { ticks: 3000, inputs: [] }),
            playerObservation = join(output, 'player.json');
          const child = spawnSync(
            player,
            [
              '--package',
              packagePath,
              '--observe-runtime',
              playerObservation,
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
          files.push(playerObservation);
          const result = JSON.parse(readFileSync(playerObservation, 'utf8')),
            transforms = result.components.filter(
              ([key]: [{ component: string }]) =>
                key.component === 'instance:t',
            );
          assert.deepEqual(
            transforms,
            observed.components.map((row) => [row.key, row.component]),
          );
          return {
            bodies: 256,
            characters: 32,
            agents: 64,
            physicalWalls: 16,
            originalCollisionPolicy: true,
            ticks: 3000,
            all64Terminal: true,
            actualFailuresArePerAgentNotSessionFailure: true,
            completeProgressSolverScriptWorldParity: true,
            playerTransformsMatching: true,
            originalAll64ArrivalQualification: 'NOT_ACCEPTED',
            performanceQualification: 'NOT_RUN',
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
    'scripts/engine/check-r14-navigation-follow.ts',
    'scripts/engine/motion-fixture.ts',
    'docs/design/R14-NAVIGATION-FOLLOW-CONTRACT.json',
    'docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json',
    runtime,
    player,
    ...nativeRuntimeEvidenceSources(),
  ],
  () => files,
);
