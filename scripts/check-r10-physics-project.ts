import { describeRuntimeSdk } from '../studio/capabilities/game-sdk-description.ts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { componentRuntimeSupport } from '../studio/capabilities/runtime-support.ts';
import { nativeScenePhysics, compileNativeScenePhysics } from '../studio/compiler/native-scene-physics.ts';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import { checkPhysicsMotionProject } from './r10/physics-motion-project.ts';
import { checkPhysicsCharacterProject } from './r10/physics-character-project.ts';
import { checkPhysicsPrefabProject } from './r10/physics-prefab-project.ts';
import { checkPhysicsDestroyProject } from './r10/physics-destroy-project.ts';

const mixedMode = process.argv.includes('--mixed');
const base = resolve(
  mixedMode
    ? 'artifacts/r10-mixed-physics-project-v1'
    : 'artifacts/r10-physics-project-v1',
);
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const binary = resolve('target/debug/game-runtime.exe');
const playerBinary = resolve('target/debug/ai-game-player.exe');
const files = [
  ...nativeRuntimeEvidenceSources(),
  binary,
  playerBinary,
  ...readdirSync('crates/player/src', { recursive: true })
    .filter((p) => typeof p === 'string' && /\.(rs|wgsl)$/u.test(p))
    .map((p) => join('crates/player/src', String(p))),
  'scripts/check-r10-physics-project.ts',
  'docs/testing/R10-PHYSICS-PROJECT-v1.json',
  'docs/testing/R10-PHYSICS-SDK-QUERY-v1.json',
  'docs/testing/R10-PHYSICS-SDK-MOTION-v1.json',
  'docs/testing/R10-PHYSICS-MOTION-PROJECT-v1.json',
  'docs/testing/R10-PHYSICS-CAPSULE-v1.json',
  'scripts/r10/physics-motion-project.ts',
  'scripts/r10/physics-character-project.ts',
  'scripts/r10/physics-destroy-project.ts',
  'scripts/r10/physics-prefab-project.ts',
  'docs/testing/R10-PHYSICS-PREFAB-v1.json',
  'docs/testing/R10-PHYSICS-PREFAB-PROJECT-v1.json',
  'docs/testing/R10-PHYSICS-SDK-DESTROY-v1.json',
  'docs/testing/R10-PHYSICS-SDK-DESTROY-v2.json',
  'docs/testing/R10-PHYSICS-CONFIGURED-BIRTH-v1.json',
  'docs/testing/R10-PHYSICS-SDK-CHARACTER-v1.json',
  'docs/testing/R10-PHYSICS-CHARACTER-PROJECT-v1.json',
  'docs/testing/R10-PHYSICS-CHARACTER-PROJECT-v2.json',
  'sdk/game-sdk/game-sdk.d.ts',
  'schemas/component-runtime-support.schema.json',
  'schemas/native-scene-physics.schema.json',
];
const fingerprint = () =>
  Object.fromEntries(
    files.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const evidence: unknown[] = [];
let assertions = 0;
const bad = (fn: () => unknown, code: string) => {
  assert.throws(fn, { code });
  assertions++;
};
try {
  for (const dim of ['2d', '3d'] as const) {
    const project = manager.createProject({
      parentDirectory: output,
      directoryName: dim,
      name: `Physical ${dim}`,
      preset: 'empty-2d',
      initializeGit: false,
    });
    const put = (path: string, value: unknown) =>
      writeFileSync(join(project.root, path), JSON.stringify(value));
    const axes = dim === '2d' ? ['x', 'y'] : ['x', 'y', 'z'];
    const vector = (x: number, y = x) =>
      Object.fromEntries(axes.map((axis) => [axis, axis === 'x' ? x : y]));
    const manifest = JSON.parse(
      readFileSync(join(project.root, 'scripts/runtime.json'), 'utf8'),
    );
    Object.assign(manifest, {
      version: mixedMode
        ? 'game-project/8'
        : dim === '2d'
          ? 'game-project/6'
          : 'game-project/7',
      prefabs: [],
      builtin_components: [
        `core:transform${dim}`,
        `physics:collider${dim}`,
        `physics:rigidbody${dim}`,
      ],
      modules: [{ id: 'fixture:module', source: 'scripts/physical.ts' }],
      systems: [
        {
          id: 'fixture:system',
          module: 'fixture:module',
          export: 'run',
          writable: [{ object: 'fixture:body', component: 'instance:t' }],
          object_namespace: 'fixture',
        },
      ],
      physics: {
        version: 'native-scene-physics/1',
        dimension: dim,
        gravity: axes.map(() => 0),
        capacity: 16,
        layers: [
          { name: 'solid', collidesWith: ['solid', 'sensor'] },
          { name: 'sensor', collidesWith: ['solid'] },
        ],
      },
    });
    const scene: SceneDocument = {
      schemaVersion: '2.0.0-alpha.1',
      id: 'fixture:scene',
      name: 'Physics',
      space: mixedMode ? 'mixed' : dim,
      objects: ['body', 'fixed', 'sensor'].map((name, index) => ({
        id: `fixture:${name}`,
        name,
        enabled: true,
        parentId: null,
        order: index,
        components: [
          {
            id: 'instance:t',
            type: `core:transform${dim}`,
            enabled: true,
            data: {
              position: vector(index === 0 ? 0.1 : index * 20, 0),
              rotation: dim === '2d' ? 45.7 : { x: 35, y: 90, z: 72 },
              scale: vector(index === 1 ? 2 : 1),
            },
          },
          {
            id: 'instance:c',
            type: `physics:collider${dim}`,
            enabled: true,
            data: {
              shape: index === 2 ? (dim === '2d' ? 'circle' : 'sphere') : 'box',
              isTrigger: index === 2,
              size: vector(1),
              offset: vector(0.25, 0),
              layer: index === 2 ? 'sensor' : 'solid',
            },
          },
          ...(index === 0
            ? [
                {
                  id: 'instance:r',
                  type: `physics:rigidbody${dim}`,
                  enabled: true,
                  data: {
                    bodyType: 'dynamic',
                    velocity: vector(1, 0),
                    gravityScale: 1,
                    mass: 2,
                    linearDamping: 0,
                  },
                },
              ]
            : []),
        ],
      })),
    };
    put('scripts/runtime.json', manifest);
    put('scenes/main.game.json', scene);
    writeFileSync(
      join(project.root, 'scripts/physical.ts'),
      `import {defineSystem} from '@aigame/sdk';
function denied(run:()=>void){try{run();}catch(e){if(e&&typeof e==='object'&&'code' in e&&e.code==='SDK_ENGINE_WRITE_DENIED')return;throw e;}throw Error('physical authority bypass');}
export const run=defineSystem({onFixedUpdate(ctx){
 denied(()=>ctx.writeField('fixture:body','instance:t','/position/x',100));
 denied(()=>ctx.writeField('fixture:body','instance:r','/mass',100));
 denied(()=>ctx.addTypedComponent('fixture:fixed','instance:illegal','physics:rigidbody${dim}',{}));
 if(ctx.tick===0)denied(()=>ctx.spawnTyped('fixture:illegal',{'instance:c':{component_type:'physics:collider${dim}',value:{}}}));
 const query=ctx.queryPhysicsSnapshot;
 if(!query)throw Error('missing physical SDK');
 if(!ctx.commandPhysics)throw Error('missing physical motion SDK');
 if(ctx.tick===0)ctx.commandPhysics({dimension:'${dim}',commands:[
   {kind:'velocity',body:'fixture:body',value:${JSON.stringify(axes.map((_, i) => (i === 0 ? 1 : 0)))}},
   {kind:'impulse',body:'fixture:body',value:${JSON.stringify(axes.map(() => 0))}}
 ]});
 const overlap=query({kind:'overlap',dimension:'${dim}',position:${JSON.stringify(axes.map(() => 0))},shape:{kind:'box',halfExtents:${JSON.stringify(axes.map(() => 80))}},limit:3,filter:{includeSensors:true}});
 if(overlap.snapshotTick!==ctx.tick||overlap.hits.map(h=>h.body).join()!=='fixture:body,fixture:fixed,fixture:sensor')throw Error('physical overlap');
 const ray=query({kind:'ray',dimension:'${dim}',origin:${JSON.stringify(axes.map((_, i) => (i === 0 ? -10 : 0)))},direction:${JSON.stringify(axes.map((_, i) => (i === 0 ? 1 : 0)))},distance:100,limit:3});
 if(ray.snapshotTick!==ctx.tick||!ray.hits.some(h=>h.body==='fixture:fixed')||ray.hits.some(h=>h.body==='fixture:sensor'||!Number.isFinite(h.distance)))throw Error('physical ray');
 if(ray.hits.some(h=>h.transform.component!=='instance:t'||h.transform.object!==h.body))throw Error('physical identity');
 ctx.setState({tick:ctx.tick, random:ctx.randomU32(),bodies:overlap.hits.map(h=>h.body)});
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
        join(project.root, 'scripts/game-sdk.d.ts'),
        join(project.root, 'scripts/physical.ts'),
      ],
      { encoding: 'utf8', windowsHide: true, timeout: 30_000 },
    );
    writeFileSync(
      join(output, `${dim}-types.txt`),
      `${typed.stdout ?? ''}\n${typed.stderr ?? ''}`,
    );
    assert.equal(
      typed.status,
      0,
      String(typed.error ?? `${typed.stdout}\n${typed.stderr}`),
    );
    const compiled = prepareNativeProjectDefinition(project.root);
    const bodies = compiled.command.physics!.world.bodies;
    assert.equal(bodies.length, 3);
    assert.equal(bodies[0]!.collider.mass, 2);
    assert.deepEqual(bodies[1]!.shape, {
      kind: 'box',
      half_extents: axes.map(() => 1),
    });
    assert.deepEqual(
      bodies[1]!.collider.offset,
      axes.map((_, i) => (i === 0 ? 0.5 : 0)),
    );
    assert.equal(bodies[2]!.shape.kind, 'ball');
    assert.equal(bodies[2]!.sensor, true);
    assert.equal(bodies[0]!.memberships, 2);
    assert.equal(bodies[0]!.filter, 3);
    assert.equal(bodies[2]!.memberships, 1);
    assert.equal(bodies[2]!.filter, 2);
    assert.equal(
      componentRuntimeSupport(project.root)(`physics:collider${dim}`, true)
        .scope,
      'initial-scene-physics',
    );
    if (mixedMode) {
      const sdk = describeRuntimeSdk(project.root);
      assert.equal(sdk.state, 'selection-checked');
      const character = sdk.operations.find(
        (op) => op.name === 'ctx.moveCharacter',
      )!;
      assert.equal(character.requiredPhysicsDimension, '3d');
      assert.equal(
        character.state,
        dim === '3d' ? 'available' : 'requires-capability-selection',
      );
    }
    const selected = nativeScenePhysics(manifest.physics, manifest.version)!;
    assert.deepEqual(
      compileNativeScenePhysics(
        { ...scene, objects: [...scene.objects].reverse() },
        selected,
      ),
      {
        physics: compiled.command.physics,
        engine_write_policy: compiled.command.engine_write_policy,
      },
    );
    const reordered = {
      ...manifest.physics,
      layers: [...manifest.physics.layers].reverse(),
    };
    assert.deepEqual(
      compileNativeScenePhysics(
        scene,
        nativeScenePhysics(reordered, manifest.version),
      ),
      compileNativeScenePhysics(scene, selected),
    );
    const packageValue = prepareNativePlayerPackage(
      project.root,
      { id: 'fixture:project', name: 'Physics', version: '1.0.0' },
      'scenes/main.game.json',
      'test',
    ).payload;
    assert.deepEqual(
      packageValue.runtime.native.program.physics,
      compiled.command.physics,
    );
    writeFileSync(
      join(output, `${dim}-player-payload.json`),
      JSON.stringify(packageValue),
    );
    const keys = scene.objects.map((o) => ({
      object: o.id,
      component: 'instance:t',
    }));
    const results = [];
    for (const batch of [1, 8]) {
      const session = await NativeProjectSession.open(project.root, binary, {
        observe: true,
      });
      try {
        const initial = await session.observeNative(keys);
        assert.deepEqual(session.observe(keys).components, initial.components);
        const initialX = (
          initial.components[0]!.component!.value as { position: { x: number } }
        ).position.x;
        assert.equal(initialX, Math.fround(0.1));
        for (let tick = 0; tick < 120; tick += batch) {
          const result = await session.advance(
            Array.from({ length: batch }, () => []),
          );
          assert.equal(result.failure, null, JSON.stringify(result.failure));
        }
        const last = await session.observeNative(keys);
        assert.deepEqual(session.observe(keys).components, last.components);
        const x = (
          last.components[0]!.component!.value as { position: { x: number } }
        ).position.x;
        assert(Math.abs(x - 2.1) < 0.00002, `motion ${x}`);
        await assert.rejects(session.checkpoint(), {
          code: 'SDK_PHYSICS_SAVE_UNAVAILABLE',
        });
        results.push({ pid: session.pid, batch, components: last.components });
      } finally {
        await session.close();
      }
    }
    assert.notEqual(results[0]!.pid, results[1]!.pid);
    assert.deepEqual(results[0]!.components, results[1]!.components);
    const requestPath = join(output, `${dim}-request.json`);
    const observationPath = join(output, `${dim}-player-observation.json`);
    writeFileSync(requestPath, JSON.stringify({ ticks: 120, inputs: [] }));
    const playerRun = spawnSync(
      playerBinary,
      [
        '--package',
        join(output, `${dim}-player-payload.json`),
        '--observe-runtime',
        observationPath,
        '--request',
        requestPath,
      ],
      {
        cwd: output,
        windowsHide: true,
        encoding: 'utf8',
        timeout: 45_000,
        env: {
          NODE_ENV: 'test',
          SystemRoot: process.env.SystemRoot,
          WINDIR: process.env.WINDIR,
          PATH: join(process.env.SystemRoot!, 'System32'),
        },
      },
    );
    const playerLog = `${playerRun.stdout ?? ''}\n${playerRun.stderr ?? ''}`;
    writeFileSync(join(output, `${dim}-player.txt`), playerLog);
    assert.equal(playerRun.status, 0, String(playerRun.error ?? playerLog));
    const playerObserved = JSON.parse(readFileSync(observationPath, 'utf8'));
    assert.equal(playerObserved.tick, 120);
    assert.equal(
      playerObserved.observationContract,
      'native-player-observation/2',
    );
    assert.equal(playerObserved.checkpoint, null);
    assert.equal(
      playerObserved.checkpointStatus.code,
      'SDK_PHYSICS_SAVE_UNAVAILABLE',
    );
    const playerTransforms = (
      playerObserved.components as Array<
        [{ object: string; component: string }, unknown]
      >
    ).filter(([key]) => key.component === 'instance:t');
    assert.deepEqual(
      playerTransforms,
      results[0]!.components.map((entry) => [entry.key, entry.component]),
    );
    evidence.push({
      dimension: dim,
      playerPid: playerRun.pid,
      playerLogSha256: createHash('sha256').update(playerLog).digest('hex'),
      observationSha256: createHash('sha256')
        .update(readFileSync(observationPath))
        .digest('hex'),
    });
    evidence.push({ dimension: dim, results });
    evidence.push({
      motionDelivery: await checkPhysicsMotionProject({
        root: project.root,
        dimension: dim,
        scene,
        binary,
        player: playerBinary,
        output,
      }),
    });
    const falling = structuredClone(manifest);
    evidence.push({
      prefabDelivery: await checkPhysicsPrefabProject({
        root: project.root,
        dimension: dim,
        scene,
        binary,
        player: playerBinary,
        output,
      }),
      lifecycleDelivery: await checkPhysicsDestroyProject({
        root: project.root,
        dimension: dim,
        scene,
        binary,
        player: playerBinary,
        output,
      }),
    });
    if (dim === '3d')
      evidence.push({
        capsuleDelivery: await checkPhysicsMotionProject({
          root: project.root,
          dimension: dim,
          scene,
          binary,
          player: playerBinary,
          output,
          capsule: true,
        }),
      });
    falling.physics.gravity[1] = -2;
    if (dim === '3d')
      evidence.push({
        characterDelivery: await checkPhysicsCharacterProject({
          root: project.root,
          scene,
          binary,
          player: playerBinary,
          output,
        }),
      });
    put('scripts/runtime.json', falling);
    const gravitySession = await NativeProjectSession.open(
      project.root,
      binary,
    );
    try {
      for (let tick = 0; tick < 120; tick += 8)
        assert.equal(
          (await gravitySession.advance(Array.from({ length: 8 }, () => [])))
            .failure,
          null,
        );
      const last = await gravitySession.observeNative([keys[0]!]);
      const y = (
        last.components[0]!.component!.value as { position: { y: number } }
      ).position.y;
      assert(Math.abs(y + 4) <= 0.05, `gravity ${y}`);
      evidence.push({ dimension: dim, gravityPid: gravitySession.pid, y });
    } finally {
      await gravitySession.close();
    }
    put('scripts/runtime.json', manifest);
    const fullLayers = Array.from({ length: 32 }, (_, i) => ({
      name: `layer${String(i).padStart(2, '0')}`,
      collidesWith: ['layer31'],
    }));
    const high = nativeScenePhysics(
      { ...manifest.physics, layers: fullLayers },
      manifest.version,
    )!;
    const topBitScene = structuredClone(scene);
    for (const o of topBitScene.objects)
      o.components[1]!.data.layer = 'layer31';
    const topBits = compileNativeScenePhysics(topBitScene, high)!.physics.world
      .bodies;
    assert(
      topBits.every(
        (b) => b.memberships === 0x80000000 && b.filter === 0x80000000,
      ),
    );
    const invalidScene = (
      edit: (copy: SceneDocument) => void,
      code: string,
    ) => {
      const copy = structuredClone(scene);
      edit(copy);
      bad(() => compileNativeScenePhysics(copy, selected), code);
    };
    invalidScene((s) => {
      s.objects[0]!.enabled = false;
    }, 'NATIVE_PHYSICS_OBJECT_UNSUPPORTED');
    invalidScene((s) => {
      s.objects[0]!.parentId = s.objects[1]!.id;
    }, 'NATIVE_PHYSICS_OBJECT_UNSUPPORTED');
    invalidScene((s) => {
      s.objects[0]!.components[1]!.enabled = false;
    }, 'NATIVE_PHYSICS_OBJECT_UNSUPPORTED');
    invalidScene((s) => {
      s.objects[0]!.components.splice(1, 1);
    }, 'NATIVE_PHYSICS_COMPOSITION');
    invalidScene((s) => {
      s.objects[0]!.components.push(
        structuredClone(s.objects[0]!.components[1]!),
      );
    }, 'NATIVE_PHYSICS_COMPOSITION');
    invalidScene((s) => {
      s.objects[0]!.components[1]!.data.layer = 'missing';
    }, 'NATIVE_PHYSICS_LAYERS');
    invalidScene((s) => {
      s.objects[2]!.components[1]!.data.size = vector(2, 1);
    }, 'NATIVE_PHYSICS_GEOMETRY');
    invalidScene((s) => {
      s.objects[0]!.components[2]!.data.mass = 0;
    }, 'NATIVE_PHYSICS_RANGE');
    for (const size of dim === '3d'
      ? [
          { x: 1, y: 3, z: 2 },
          { x: 1, y: 1, z: 1 },
        ]
      : [{ x: 1, y: 3 }]) {
      invalidScene((s) => {
        s.objects[0]!.components[1]!.data.shape = 'capsule';
        s.objects[0]!.components[1]!.data.size = size;
      }, 'NATIVE_PHYSICS_GEOMETRY');
    }
    invalidScene((s) => {
      s.objects[0]!.components[2]!.data.bodyType = 'static';
    }, 'NATIVE_PHYSICS_MOTION');
    bad(
      () =>
        nativeScenePhysics({ ...manifest.physics, extra: 1 }, manifest.version),
      'NATIVE_PHYSICS_FIELD_UNKNOWN',
    );
    bad(
      () =>
        nativeScenePhysics(
          { ...manifest.physics, version: 'unknown' },
          manifest.version,
        ),
      'NATIVE_PHYSICS_SELECTION',
    );
    bad(
      () => nativeScenePhysics(manifest.physics, 'game-project/3'),
      'NATIVE_PHYSICS_SELECTION',
    );
    bad(
      () =>
        nativeScenePhysics(
          {
            ...manifest.physics,
            layers: [{ name: 'a', collidesWith: ['missing'] }],
          },
          manifest.version,
        ),
      'NATIVE_PHYSICS_LAYERS',
    );
    bad(
      () => compileNativeScenePhysics(scene, { ...selected, capacity: 1 }),
      'NATIVE_PHYSICS_CAPACITY',
    );
    put('scripts/runtime.json', {
      ...manifest,
      persistence: 'native-persistence-mailbox/1',
    });
    assert.equal(
      prepareNativeProjectDefinition(project.root).command.persistence,
      'native-persistence-mailbox/1',
    );
    assert.equal(
      componentRuntimeSupport(project.root)(`physics:collider${dim}`, true)
        .state,
      'available',
    );
    const plain = { ...manifest };
    delete plain.physics;
    put('scripts/runtime.json', plain);
    bad(
      () => prepareNativeProjectDefinition(project.root),
      'NATIVE_BUILTIN_UNSUPPORTED',
    );
    plain.builtin_components = [`core:transform${dim}`];
    put('scripts/runtime.json', plain);
    assert.equal(
      prepareNativeProjectDefinition(project.root).command.physics,
      undefined,
    );
    assert.equal(
      componentRuntimeSupport(project.root)(`physics:collider${dim}`, true)
        .state,
      'unsupported',
    );
    put('scripts/runtime.json', manifest);
    manager.closeProject();
    evidence.push({
      dimension: dim,
      projectSources: Object.fromEntries(
        [
          'project.aigame.json',
          'scripts/runtime.json',
          'scripts/physical.ts',
          'scripts/game-sdk.d.ts',
          'capabilities/components.json',
          'scenes/main.game.json',
        ].map((path) => [
          join(project.root, path),
          createHash('sha256')
            .update(readFileSync(join(project.root, path)))
            .digest('hex'),
        ]),
      ),
      packagePath: join(output, `${dim}-player-payload.json`),
      packageSha256: createHash('sha256')
        .update(readFileSync(join(output, `${dim}-player-payload.json`)))
        .digest('hex'),
    });
  }
  assert.deepEqual(fingerprint(), hashes);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        hashes,
        invalidCases: assertions,
        evidence,
        scope:
          'Ordinary 2D/3D loader, guest queries, velocity/impulse, physical object destruction, 3D character idle/slide/jump/climb/steep cases, fresh native processes, package compilation and independent development Player headless execution with no Node PATH. Physical prefab birth/motion/destruction/reuse through ordinary source catalogs. No window, solver save or performance qualification.',
      },
      null,
      2,
    ),
  );
  console.log('PASS native physical project compilation', output);
} catch (error) {
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'FAIL',
        qualification: 'NOT_RUN',
        hashes,
        evidence,
        error: String(error),
      },
      null,
      2,
    ),
  );
  throw error;
}
