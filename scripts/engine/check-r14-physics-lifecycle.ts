import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMotionFixture, motionBodyId } from './motion-fixture.ts';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { PlayerSaveStore } from '../../studio/runtime-host/player-save-store.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import type { SceneDocument } from '../../studio/contracts/scene-documents.ts';

mkdirSync('artifacts/engine-functional/r14-physics-lifecycle', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r14-physics-lifecycle/run-'),
);
const runtime = resolve('target/release/game-runtime.exe'),
  player = resolve('target/release/ai-game-player.exe');
const files: string[] = [];
const raw = (name: string, value: unknown) => {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
};
function build(index: number, name: string, lifecycle: boolean) {
  const fixture = createMotionFixture(output, name),
    dim = index ? '3d' : '2d';
  const manifest = JSON.parse(
    readFileSync(join(fixture.root, fixture.manifests[index]!), 'utf8'),
  );
  manifest.physics.version = 'native-scene-physics/2';
  manifest.physics.layers.forEach((layer: { restitution: number }) => {
    layer.restitution = 0;
  });
  const scene: SceneDocument = JSON.parse(
    readFileSync(join(fixture.root, fixture.scenes[index]!), 'utf8'),
  );
  const sourceBody = scene.objects[255]!;
  sourceBody.components.find(
    (c) => c.type === `core:transform${dim}`,
  )!.data.position = index ? { x: 0, y: 0.25, z: 0 } : { x: 0, y: 0.25 };
  const prefab = structuredClone(sourceBody);
  prefab.id = 'motion:prefab-body';
  mkdirSync(join(fixture.root, 'prefabs'), { recursive: true });
  const prefabPath = join(fixture.root, 'prefabs/body.prefab.json');
  writeFileSync(
    prefabPath,
    JSON.stringify({
      schemaVersion: '2.0.0-alpha.1',
      id: 'asset:physical',
      name: 'Physical body',
      rootObjectIds: [prefab.id],
      objects: [prefab],
    }),
  );
  manifest.prefabs = ['prefabs/body.prefab.json'];
  manifest.physics_prefabs = 'native-physics-prefabs/1';
  if (!lifecycle)
    manifest.systems[0].writable.push({
      object: 'motion:body-113',
      component: 'instance:t',
    });
  // Full256-body source remains admitted; destruction frees one slot before birth.
  writeFileSync(
    join(fixture.root, fixture.scenes[index]!),
    JSON.stringify(scene),
  );
  writeFileSync(
    join(fixture.root, 'scripts/runtime.json'),
    JSON.stringify(manifest),
  );
  const script = join(fixture.root, `scripts/motion-${dim}.ts`);
  writeFileSync(
    script,
    `import {defineSystem,type SemanticId} from '@aigame/sdk';
export const update=defineSystem({onEvent(event,ctx){if(event.type==='core:physics-contact-stay'){const pair=event.payload as {a:string;b:string;sensor:boolean};if(${lifecycle}&&((ctx.tick>=5&&(pair.a==='motion:body-255'||pair.b==='motion:body-255'))||(ctx.tick===11&&(pair.a==='motion:spawned'||pair.b==='motion:spawned'))))throw Error('ghost stay');}},onFixedUpdate(ctx){
 if(!ctx.queryPhysicsSnapshot||!ctx.destroyPhysicsObject||!ctx.instantiatePhysicsPrefab||!ctx.commandPhysics)throw Error('lifecycle SDK missing');
 const query=ctx.queryPhysicsSnapshot({dimension:'${dim}',kind:'overlap',position:${index ? '[0,0,0]' : '[0,0]'},shape:{kind:'box',halfExtents:${index ? '[100,100,100]' : '[100,100]'}},limit:256,filter:{includeSensors:true}});
 if(query.snapshotTick!==ctx.tick)throw Error('stale query');const ids=query.hits.map(h=>h.body);
 if(String('${lifecycle}')==='true'){
  if(ids.length!==(ctx.tick===5||ctx.tick===11?255:256))throw Error('body count '+ctx.tick+' '+ids.length);
  if(ids.includes('motion:body-255')!==(ctx.tick<=4))throw Error('destroy visibility');
  const alive=ctx.tick>=6&&ctx.tick<=10||ctx.tick>=12;if(ids.includes('motion:spawned')!==alive)throw Error('birth visibility');
  if(ctx.tick===4)ctx.destroyPhysicsObject('motion:body-255');
  if(ctx.tick===10)ctx.destroyPhysicsObject('motion:spawned');
  if(ctx.tick===5||ctx.tick===11){const map=ctx.instantiatePhysicsPrefab({prefab:'asset:physical',instance:'motion:spawned',translation:${index ? '[0,0,0]' : '[0,0]'}});if(map['motion:prefab-body' as SemanticId]!=='motion:spawned')throw Error('semantic remap');}
 }
 if(String('${lifecycle}')==='false')ctx.commandPhysics({dimension:'${dim}',commands:[{kind:'velocity',body:'motion:body-113',value:${index ? '[Number(ctx.readInput("motion:action")??0),0,0]' : '[Number(ctx.readInput("motion:action")??0),0]'}}]});
 ctx.setState({tick:ctx.tick,input:ctx.readInput('motion:action')??0,bodies:ids.length});
}});`,
  );
  const typed = spawnSync(
    process.execPath,
    [
      resolve('node_modules/typescript/bin/tsc'),
      '--noEmit',
      '--strict',
      '--skipLibCheck',
      '--target',
      'es2022',
      '--module',
      'commonjs',
      join(fixture.root, 'scripts/game-sdk.d.ts'),
      script,
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 30000 },
  );
  raw('types-' + name, {
    exit: typed.status,
    stdout: typed.stdout,
    stderr: typed.stderr,
  });
  assert.equal(typed.status, 0, typed.stdout + typed.stderr);
  const definition = prepareNativeProjectDefinition(fixture.root);
  assert.equal(definition.command.physics!.world.bodies.length, 256);
  assert.equal(
    definition.command.navigation?.agents.length ?? 0,
    index ? 64 : 0,
  );
  files.push(...fixture.files, prefabPath);
  return { ...fixture, scene, definition };
}
await runEngineGate(
  'R14',
  'r14-physics-navigation/1',
  'physics-lifecycle',
  'PARTIAL_IMPLEMENTATION_NOT_ACCEPTED',
  [
    {
      id: 'actual-full-world-birth-death-stay-and-complete-save',
      async run() {
        const rows = [];
        for (let index = 0; index < 2; index++) {
          const fixture = build(index, 'lifecycle-' + index, true),
            sessions: NativeProjectSession[] = [];
          const open = async () => {
            const s = await NativeProjectSession.open(fixture.root, runtime, {
              observeSdkAccess: true,
              render: false,
            });
            sessions.push(s);
            return s;
          };
          try {
            const host = await open(),
              trace = [];
            for (let tick = 0; tick < 8; tick++) {
              const r = await host.advance([[]]);
              trace.push(r);
              assert.equal(r.failure, null, JSON.stringify(r.failure));
            }
            const store = new PlayerSaveStore(
              join(output, 'slots-' + index),
              'fixture:r14-lifecycle',
            );
            await host.savePersistent(store, 'slot-0');
            const restored = await open();
            assert.equal(
              (await restored.loadPersistent(store, 'slot-0')).status,
              'loaded',
            );
            await restored.savePersistent(store, 'slot-1');
            assert.deepEqual(store.read('slot-0'), store.read('slot-1'));
            for (let tick = 8; tick < 20; tick++) {
              const a = await host.advance([[]]),
                b = await restored.advance([[]]);
              trace.push(a);
              assert.equal(a.failure, null, JSON.stringify(a.failure));
              assert.equal(b.failure, null, JSON.stringify(b.failure));
            }
            await host.savePersistent(store, 'slot-2');
            await restored.savePersistent(store, 'slot-3');
            assert.deepEqual(store.read('slot-2'), store.read('slot-3'));
            const keys = [
              ...Array.from({ length: 255 }, (_, n) => motionBodyId(n)),
              'motion:spawned',
            ]
              .sort()
              .map((object) => ({ object, component: 'instance:t' }));
            const observed = await host.observeNative(keys);
            assert.equal(observed.components.length, 256);
            assert(observed.components.every((row) => row.component !== null));
            const packagePath = join(fixture.root, 'lifecycle-package.json');
            writeFileSync(
              packagePath,
              JSON.stringify(
                prepareNativePlayerPackage(
                  fixture.root,
                  {
                    id: 'fixture:r14-lifecycle',
                    name: 'Lifecycle',
                    version: '1',
                  },
                  fixture.scenes[index]!,
                  '0.4.0-preview.1',
                ).payload,
              ),
            );
            const request = raw('player-request-' + index, {
                ticks: 20,
                inputs: [],
              }),
              observation = join(output, 'player-' + index + '.json');
            files.push(packagePath, observation);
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
              { encoding: 'utf8', windowsHide: true, timeout: 60000 },
            );
            raw('player-process-' + index, {
              exit: child.status,
              stdout: child.stdout,
              stderr: child.stderr,
            });
            assert.equal(child.status, 0, child.stdout + child.stderr);
            const actual = JSON.parse(readFileSync(observation, 'utf8'));
            assert.equal(actual.tick, 20);
            const transforms = actual.components.filter(
              ([key]: [{ component: string }]) =>
                key.component === 'instance:t',
            );
            assert.deepEqual(
              transforms,
              observed.components.map((row) => [row.key, row.component]),
            );
            rows.push({
              dimension: index ? '3d' : '2d',
              admitted: 256,
              final: 256,
              deathTicks: [4, 10],
              birthTicks: [5, 11],
              completeSaveParity: true,
              playerMatched: true,
              report: raw('lifecycle-host-' + index, {
                trace,
                observed,
                saved: store.read('slot-2'),
              }),
            });
          } finally {
            for (const s of sessions) {
              await s.close();
              assert.equal(s.transportResidency.childProcesses, 0);
            }
          }
        }
        return { rows, focusQualification: 'NOT_RUN' };
      },
    },
    {
      id: 'actual-studio-control-pause-resume-and-release-input',
      async run() {
        const rows = [];
        for (let index = 0; index < 2; index++) {
          const fixture = build(index, 'pause-' + index, false);
          const registry = new StudioCommandRegistry({
            projectRoot: fixture.root,
            kernelCliPath: resolve('target/debug/kernelctl.exe'),
            worldRuntimePath: runtime,
          });
          try {
            await registry.executeAsync('runtime.start', {
              ticks: 1,
              continuous: false,
            });
            const x = async () => {
              const trace = (
                await registry.executeAsync('runtime.read_trace', {
                  components: [
                    { object: 'motion:body-113', component: 'instance:t' },
                  ],
                })
              ).data as {
                observation: {
                  components: Array<{
                    component: { value: { position: { x: number } } };
                  }>;
                };
              };
              assert.equal(trace.observation.components.length, 1);
              const value =
                trace.observation.components[0]!.component.value.position.x;
              assert(Number.isFinite(value));
              return value;
            };
            const initialX = await x();
            registry.execute('runtime.input', {
              action: 'motion:action',
              value: 1,
              source: 'keyboard',
            });
            await registry.executeAsync('runtime.step_tick');
            const pressedX = await x();
            assert(
              pressedX > initialX,
              'Actual SDK velocity must consume the pressed input',
            );
            registry.execute('runtime.pause');
            const paused = registry.snapshot().runtime;
            assert.equal(paused.status, 'paused');
            await new Promise((resolve) => setTimeout(resolve, 30));
            assert.equal(registry.snapshot().runtime.tick, paused.tick);
            assert.equal(
              await x(),
              pressedX,
              'Paused solver must retain the physical pose',
            );
            // Actual trusted release command, not a claim that a physical window lost focus.
            registry.execute('runtime.input', {
              action: 'motion:action',
              value: 0,
              source: 'keyboard',
            });
            await registry.executeAsync('runtime.resume', {
              ticks: 1,
              continuous: false,
            });
            const resumed = registry.snapshot().runtime;
            assert.equal(resumed.tick, paused.tick + 1);
            assert.equal(resumed.status, 'paused');
            const releasedX = await x();
            assert.equal(
              releasedX,
              pressedX,
              'Actual SDK velocity must consume release=0 and stop movement',
            );
            const trace = (await registry.executeAsync('runtime.read_trace'))
              .data;
            rows.push({
              dimension: index ? '3d' : '2d',
              pausedTick: paused.tick,
              resumedTick: resumed.tick,
              report: raw('pause-host-' + index, {
                paused,
                resumed,
                trace,
                initialX,
                pressedX,
                releasedX,
              }),
              scope:
                'Actual Studio control with complete physical world; real window focus remains NOT_RUN',
            });
          } finally {
            await registry.executeAsync('runtime.stop');
            registry.dispose();
          }
        }
        return rows;
      },
    },
  ],
  [
    'scripts/engine/check-r14-physics-lifecycle.ts',
    'scripts/engine/motion-fixture.ts',
    'docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json',
    'docs/design/R14-PHYSICS-CONTENT-V2.json',
    runtime,
    player,
    'studio/workspace/studio-command-registry.ts',
    'studio/workspace/runtime-control-service.ts',
    ...nativeRuntimeEvidenceSources(),
  ],
  () => files,
);
