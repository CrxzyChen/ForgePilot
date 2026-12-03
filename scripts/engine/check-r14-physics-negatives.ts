import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createMotionFixture, motionBodyId } from './motion-fixture.ts';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import type { SceneDocument } from '../../studio/contracts/scene-documents.ts';

mkdirSync('artifacts/engine-functional/r14-physics-negatives', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r14-physics-negatives/run-'),
);
// Explicit binary selection permits current-source functional checks without
// treating a historical Release executable as evidence for today's source.
const runtime = resolve(process.argv[2] ?? 'target/release/game-runtime.exe');
const files: string[] = [];
const raw = (name: string, value: unknown) => {
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
  files.push(path);
  return path;
};
function fixtureFor(index: number, name: string) {
  const fixture = createMotionFixture(output, name);
  const manifestPath = join(fixture.root, fixture.manifests[index]!);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.physics.version = 'native-scene-physics/2';
  manifest.physics.layers.forEach((layer: { restitution: number }) => {
    layer.restitution = 0;
  });
  manifest.systems[0].writable = Array.from({ length: 256 }, (_, n) => ({
    object: motionBodyId(n),
    component: 'instance:t',
  }));
  writeFileSync(manifestPath, JSON.stringify(manifest));
  const scenePath = join(fixture.root, fixture.scenes[index]!);
  const scene: SceneDocument = JSON.parse(readFileSync(scenePath, 'utf8'));
  // Query behavior variant: exactly one sensor, full body/controller/agent scale.
  for (const [n, object] of scene.objects.entries()) {
    const collider = object.components.find(
      (c) => c.type === `physics:collider${index ? '3d' : '2d'}`,
    )!;
    collider.data.isTrigger = n === 255;
    collider.data.layer = n === 255 ? 'trigger' : 'solid';
  }
  writeFileSync(scenePath, JSON.stringify(scene));
  files.push(...fixture.files);
  return { ...fixture, manifestPath, manifest, scenePath, scene };
}
await runEngineGate(
  'R14',
  'r14-physics-navigation/1',
  'physics-negatives',
  'PARTIAL_IMPLEMENTATION_NOT_ACCEPTED',
  [
    {
      id: 'full-scale-ray-ball-box-layer-sensor-and-exclude',
      async run() {
        const rows = [];
        for (let index = 0; index < 2; index++) {
          const f = fixtureFor(index, 'queries-' + index);
          const dim = index ? '3d' : '2d';
          const zero = index ? '[0,0,0]' : '[0,0]';
          const half = index ? '[100,100,100]' : '[100,100]';
          const script = join(f.root, `scripts/motion-${dim}.ts`);
          writeFileSync(
            script,
            `import { defineSystem, type GamePhysicsQuery } from '@aigame/sdk';
export const update=defineSystem({ onFixedUpdate(ctx) {
 if(!ctx.queryPhysicsSnapshot)throw Error('query missing');
 const base:GamePhysicsQuery={dimension:'${dim}',kind:'overlap',position:${zero},shape:{kind:'box',halfExtents:${half}},limit:256};
 const run=(request:GamePhysicsQuery)=>{const out=ctx.queryPhysicsSnapshot!(request);if(out.snapshotTick!==ctx.tick)throw Error('snapshot');for(const hit of out.hits){if(hit.transform.object!==hit.body||hit.transform.component!=='instance:t'||Object.keys(hit).sort().join(',')!=='body,transform')throw Error('semantic hit');}return out.hits.map(hit=>hit.body).sort();};
 const all=run({...base,filter:{includeSensors:true}});if(all.length!==256||new Set(all).size!==256)throw Error('full query');
 const plain=run(base), empty=run({...base,filter:{}});if(plain.length!==255||plain.includes('motion:body-255')||JSON.stringify(plain)!==JSON.stringify(empty))throw Error('default sensor filter');
 const sensor=run({...base,filter:{memberships:1,mask:2,includeSensors:true}});if(sensor.length!==1||sensor[0]!=='motion:body-255')throw Error('layer filter');
 const excluded=run({...base,filter:{exclude:'motion:body-113',includeSensors:true}});if(excluded.length!==255||excluded.includes('motion:body-113'))throw Error('exclude');
 const ball=run({...base,shape:{kind:'ball',radius:100},filter:{includeSensors:true}});if(JSON.stringify(ball)!==JSON.stringify(all))throw Error('ball overlap');
 const limited=run({...base,position:${index ? '[0,-.1,0]' : '[0,-.1]'},shape:{kind:'box',halfExtents:${index ? '[.01,.01,.01]' : '[.01,.01]'}},limit:1,filter:{includeSensors:true}});if(limited.length!==1||limited[0]!=='motion:body-112')throw Error('bounded floor query');
 const ray=ctx.queryPhysicsSnapshot({dimension:'${dim}',kind:'ray',origin:${index ? '[0,5,0]' : '[0,5]'},direction:${index ? '[0,-1,0]' : '[0,-1]'},distance:20,limit:256});if(ray.hits.length<1||ray.snapshotTick!==ctx.tick||ray.hits.some(h=>!Number.isFinite(h.distance)||h.distance<0||h.distance>20||h.point.length!==${index ? 3 : 2}||h.normal.length!==${index ? 3 : 2}))throw Error('ray');
 ctx.setState({all:all.length,plain:plain.length,sensors:sensor.length,ball:ball.length,excluded:excluded.length,ray:ray.hits.length});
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
              join(f.root, 'scripts/game-sdk.d.ts'),
              script,
            ],
            { encoding: 'utf8', windowsHide: true, timeout: 30000 },
          );
          raw('query-types-' + index, {
            exit: typed.status,
            stdout: typed.stdout,
            stderr: typed.stderr,
          });
          assert.equal(typed.status, 0, typed.stdout + typed.stderr);
          const admitted = prepareNativeProjectDefinition(
            f.root,
            f.manifests[index]!,
          );
          assert.equal(admitted.command.physics!.world.bodies.length, 256);
          assert.equal(
            admitted.command.navigation?.agents.length ?? 0,
            index ? 64 : 0,
          );
          const session = await NativeProjectSession.open(f.root, runtime, {
            manifestPath: f.manifests[index]!,
            observeSdkAccess: true,
            render: false,
          });
          try {
            const reply = await session.advance([[]]);
            raw('query-host-' + index, reply);
            assert.equal(reply.failure, null, JSON.stringify(reply.failure));
            assert.equal(reply.backend_work!.physics!.query_requests, 8);
            rows.push({ dimension: dim, bodies: 256, queries: 8 });
          } finally {
            await session.close();
          }
        }
        return rows;
      },
    },
    {
      id: 'compiler-rejects-illegal-shapes-layers-and-motion',
      run() {
        const rows = [];
        for (let index = 0; index < 2; index++) {
          const f = fixtureFor(index, 'admission-' + index);
          const dim = index ? '3d' : '2d';
          const source = readFileSync(f.scenePath);
          const mutations: Array<[string, (scene: SceneDocument) => void]> = [
            [
              'unsupported-shape',
              (scene) => {
                scene.objects[113]!.components.find(
                  (c) => c.type === `physics:collider${dim}`,
                )!.data.shape = 'mesh';
              },
            ],
            [
              'zero-size',
              (scene) => {
                (
                  scene.objects[113]!.components.find(
                    (c) => c.type === `physics:collider${dim}`,
                  )!.data.size as { x: number }
                ).x = 0;
              },
            ],
            [
              'unknown-layer',
              (scene) => {
                scene.objects[113]!.components.find(
                  (c) => c.type === `physics:collider${dim}`,
                )!.data.layer = 'unknown';
              },
            ],
            [
              'unsupported-motion',
              (scene) => {
                scene.objects[113]!.components.find(
                  (c) => c.type === `physics:rigidbody${dim}`,
                )!.data.bodyType = 'unknown';
              },
            ],
          ];
          for (const [name, mutate] of mutations) {
            const scene = JSON.parse(source.toString()) as SceneDocument;
            mutate(scene);
            writeFileSync(f.scenePath, JSON.stringify(scene));
            let error: unknown;
            try {
              prepareNativeProjectDefinition(f.root, f.manifests[index]!);
            } catch (e) {
              error = e;
            }
            raw(`compiler-${index}-${name}`, {
              scene,
              error:
                error instanceof Error
                  ? {
                      message: error.message,
                      code: (error as { code?: string }).code,
                    }
                  : error,
            });
            assert(error instanceof Error, name);
            rows.push({ dimension: dim, name, rejected: true });
          }
          writeFileSync(f.scenePath, source);
          assert.equal(
            prepareNativeProjectDefinition(f.root, f.manifests[index]!).command
              .physics!.world.bodies.length,
            256,
          );
        }
        return rows;
      },
    },
    {
      id: 'actual-guest-permission-budget-conflict-and-failure-atomicity',
      async run() {
        const rows = [];
        for (let index = 0; index < 2; index++) {
          const f = fixtureFor(index, 'commands-' + index);
          const dim = index ? '3d' : '2d';
          const v = index ? '[1,0,0]' : '[1,0]';
          const command = `ctx.commandPhysics!({dimension:'${dim}',commands:[{kind:'velocity',body:'motion:body-113',value:${v}}]});`;
          const variants: Array<[string, string, string]> = [
            ['denied', command, 'SDK_WRITE_DENIED'],
            [
              'wrong-motion',
              `ctx.commandPhysics!({dimension:'${dim}',commands:[{kind:'velocity',body:'motion:body-112',value:${v}}]});`,
              'PHYSICS_MOTION_INVALID',
            ],
            [
              'unknown-body',
              `ctx.commandPhysics!({dimension:'${dim}',commands:[{kind:'velocity',body:'motion:absent',value:${v}}]});`,
              'PHYSICS_BODY_UNKNOWN',
            ],
            [
              'invalid-vector',
              `ctx.commandPhysics!({dimension:'${dim}',commands:[{kind:'velocity',body:'motion:body-113',value:[1001,0${index ? ',0' : ''}]}]});`,
              'SDK_PHYSICS_COMMAND_INVALID',
            ],
            [
              'nonfinite-vector',
              `ctx.commandPhysics!({dimension:'${dim}',commands:[{kind:'velocity',body:'motion:body-113',value:[NaN,0${index ? ',0' : ''}]}]});`,
              'SDK_NUMBER_INVALID',
            ],
            [
              'query-invalid',
              `ctx.queryPhysicsSnapshot!({dimension:'${dim}',kind:'ray',origin:${index ? '[0,0,0]' : '[0,0]'},direction:${index ? '[1,0,0]' : '[1,0]'},distance:-1,limit:1});`,
              'SDK_PHYSICS_QUERY_INVALID',
            ],
            [
              'budget',
              `for(let n=0;n<257;n++){${command}}`,
              'SDK_PHYSICS_COMMAND_LIMIT',
            ],
            [
              'query-hit-overflow',
              `ctx.queryPhysicsSnapshot!({dimension:'${dim}',kind:'overlap',position:${index ? '[0,0,0]' : '[0,0]'},shape:{kind:'box',halfExtents:${index ? '[100,100,100]' : '[100,100]'}},limit:1,filter:{includeSensors:true}});`,
              'PHYSICS_QUERY_HIT_LIMIT',
            ],
            [
              'guest-throw',
              `${command}throw Error('intent must not apply');`,
              'intent must not apply',
            ],
            ...(index
              ? ([
                  [
                    'shared-budget',
                    `for(let n=0;n<256;n++){${command}}ctx.moveCharacter!({body:'motion:body-064',translation:[.1,0,0]});`,
                    'SDK_PHYSICS_COMMAND_LIMIT',
                  ],
                  [
                    'character-conflict',
                    `ctx.moveCharacter!({body:'motion:body-064',translation:[.1,0,0]});ctx.commandPhysics!({dimension:'3d',commands:[{kind:'velocity',body:'motion:body-064',value:[1,0,0]}]});`,
                    'SDK_PHYSICS_COMMAND_CONFLICT',
                  ],
                ] as Array<[string, string, string]>)
              : []),
          ];
          for (const [name, code, expected] of variants) {
            const manifest = structuredClone(f.manifest);
            if (name === 'denied') manifest.systems[0].writable = [];
            writeFileSync(f.manifestPath, JSON.stringify(manifest));
            writeFileSync(
              join(f.root, `scripts/motion-${dim}.ts`),
              `import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){${code}}});`,
            );
            const session = await NativeProjectSession.open(f.root, runtime, {
              manifestPath: f.manifests[index]!,
              observeSdkAccess: true,
              render: false,
            });
            const keys = Array.from({ length: 256 }, (_, n) => ({
              object: motionBodyId(n),
              component: 'instance:t',
            }));
            try {
              const before = await session.observeNative(keys);
              const reply = await session.advance([[]]);
              raw(`guest-${index}-${name}`, { reply, before });
              assert.equal(
                reply.failure?.code,
                'SDK_SYSTEM_FAILED',
                JSON.stringify(reply.failure),
              );
              assert(
                reply.failure!.detail.includes(expected),
                JSON.stringify(reply.failure),
              );
              assert.equal(reply.failure!.source, `scripts/motion-${dim}.ts`);
              assert.equal(reply.failure!.system, 'motion:system');
              assert.equal(reply.next_tick, 0);
              assert.equal(reply.ticks.length, 0);
              assert.equal(reply.backend_work!.physics!.steps, 0);
              assert.equal(reply.backend_work!.physics!.commands_applied, 0);
              assert.deepEqual(
                await session.observeNative(keys),
                { ...before, failed: true },
                'Guest failure must preserve all256 bound transforms',
              );
              await assert.rejects(session.advance([[]]), {
                code: 'NATIVE_LIFECYCLE_FAILED',
              });
              rows.push({
                dimension: dim,
                name,
                code: expected,
                solverSteps: 0,
                applied: 0,
                allTransformsUnchanged: true,
              });
            } finally {
              await session.close();
            }
          }
        }
        return rows;
      },
    },
  ],
  [
    'scripts/engine/check-r14-physics-negatives.ts',
    'scripts/engine/motion-fixture.ts',
    'docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json',
    'docs/design/R14-PHYSICS-CONTENT-V2.json',
    runtime,
    ...nativeRuntimeEvidenceSources(),
  ],
  () => files,
);
