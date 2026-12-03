import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  copyFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { prepareNativeProjectDefinition, prepareNativeSessionDefinition } from '../studio/compiler/native-project-loader.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { compileNativeNavigation, nativeNavigationSelection } from '../studio/compiler/native-navigation.ts';
import { describeRuntimeSdk } from '../studio/capabilities/game-sdk-description.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';
import { checkNavigationHostSave } from './r10/navigation-host-save.ts';

const dynamic = process.argv.includes('--obstacles');
const playerMode = process.argv.includes('--player');
const saveMode = process.argv.includes('--save');
assert(
  !saveMode || (dynamic && !playerMode),
  '--save requires --obstacles without --player',
);
assert(
  !playerMode || dynamic,
  '--player requires --obstacles for the frozen Player fixture',
);
const base = resolve(
  saveMode
    ? 'artifacts/r10-navigation-host-save-v1'
    : playerMode
      ? 'artifacts/r10-navigation-player-v1'
      : dynamic
        ? 'artifacts/r10-navigation-obstacle-project-v1'
        : 'artifacts/r10-navigation-project-v1',
);
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const binary = resolve('target/debug/game-runtime.exe');
const playerBinary = resolve('target/debug/ai-game-player.exe');
const files = [
  ...new Set([
    ...nativeRuntimeEvidenceSources(),
    binary,
    ...['crates/navigation', 'third-party/recastnavigation-rs'].flatMap((dir) =>
      readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => join(e.parentPath, e.name)),
    ),
    'studio/compiler/native-navigation.ts',
    'schemas/native-navigation-source.schema.json',
    'schemas/game-sdk-description.schema.json',
    'studio/capabilities/game-sdk-description.ts',
    'studio/capabilities/runtime-support.ts',
    'sdk/game-sdk/game-sdk.d.ts',
    'scripts/check-r10-navigation-project.ts',
    'docs/testing/R10-NATIVE-NAVIGATION-PROJECT-v1.json',
    'docs/testing/R10-NAVIGATION-OBSTACLE-SDK-v1.json',
    'docs/testing/R10-NAVIGATION-HOST-SAVE-v1.json',
    'docs/testing/R10-NAVIGATION-PHYSICS-SAVE-v1.json',
    'scripts/r10/navigation-host-save.ts',
    ...(playerMode
      ? [
          playerBinary,
          'studio/workspace/player-build-service.ts',
          'docs/testing/R10-NAVIGATION-PLAYER-v1.json',
          ...readdirSync('crates/player/src', { recursive: true })
            .filter((p) => /\.(rs|wgsl)$/u.test(String(p)))
            .map((p) => join('crates/player/src', String(p))),
        ]
      : []),
  ]),
];
const hash = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');
const fingerprint = () => Object.fromEntries(files.map((f) => [f, hash(f)]));
const hashes = fingerprint();
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const runs: unknown[] = [];
let failure: string | null = null;
try {
  for (const mixed of [false, true]) {
    const project = manager.createProject({
      parentDirectory: output,
      directoryName: mixed ? 'mixed' : '3d',
      name: 'Navigation fixture',
      preset: mixed ? 'empty' : 'empty-3d',
      initializeGit: false,
    });
    const root = project.root;
    const put = (path: string, value: unknown) =>
      writeFileSync(join(root, path), JSON.stringify(value));
    const manifest = JSON.parse(
      readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
    );
    Object.assign(manifest, {
      ...(saveMode ? { persistence: 'native-persistence-mailbox/2' } : {}),
      version: mixed ? 'game-project/8' : 'game-project/7',
      builtin_components: [
        'core:transform3d',
        'physics:collider3d',
        'physics:rigidbody3d',
      ],
      prefabs: [],
      physics: {
        version: 'native-scene-physics/1',
        dimension: '3d',
        gravity: [0, 0, 0],
        capacity: 3,
        layers: [{ name: 'solid', collidesWith: ['solid'] }],
      },
      navigation: {
        version: 'native-scene-navigation/1',
        source: 'navigation/main.json',
      },
      modules: [{ id: 'fixture:module', source: 'scripts/navigation.ts' }],
      systems: [
        {
          id: 'fixture:system',
          module: 'fixture:module',
          export: 'run',
          writable: [{ object: 'fixture:body', component: 'instance:t' }],
          object_namespace: 'fixture',
        },
      ],
    });
    const objects = [
      ['body', [0, 0.76, 0], [0.5, 1.5, 0.5]],
      ['floor', [0, -0.1, 0], [20, 0.2, 20]],
      ['wall', [1.5, 1, 0], [1, 2, 2]],
    ] as const;
    const vector = (v: readonly number[]) => ({ x: v[0], y: v[1], z: v[2] });
    const scene = {
      schemaVersion: '2.0.0-alpha.1',
      id: 'fixture:scene',
      name: 'Navigation',
      space: mixed ? 'mixed' : '3d',
      objects: objects.map(([name, p, size], i) => ({
        id: `fixture:${name}`,
        name,
        parentId: null,
        enabled: true,
        order: i,
        components: [
          {
            id: 'instance:t',
            type: 'core:transform3d',
            enabled: true,
            data: {
              position: vector(p),
              rotation: vector([0, 0, 0]),
              scale: vector([1, 1, 1]),
            },
          },
          {
            id: 'instance:c',
            type: 'physics:collider3d',
            enabled: true,
            data: {
              shape: i === 0 ? 'capsule' : 'box',
              isTrigger: false,
              size: vector(size),
              offset: vector([0, 0, 0]),
              layer: 'solid',
            },
          },
          ...(i === 0
            ? [
                {
                  id: 'instance:r',
                  type: 'physics:rigidbody3d',
                  enabled: true,
                  data: {
                    bodyType: 'kinematic',
                    velocity: vector([0, 0, 0]),
                    gravityScale: 0,
                    mass: 1,
                    linearDamping: 0,
                  },
                },
              ]
            : []),
        ],
      })),
    };
    const vertices: number[][] = [],
      triangles: number[][] = [];
    for (let z = 0; z <= 8; z++)
      for (let x = 0; x <= 8; x++) vertices.push([x - 4, 0, z - 4]);
    for (let z = 0; z < 8; z++)
      for (let x = 0; x < 8; x++) {
        if (!dynamic && x === 5 && z >= 3 && z < 5) continue;
        const a = z * 9 + x;
        triangles.push([a, a + 9, a + 1], [a + 1, a + 9, a + 10]);
      }
    const source = {
      version: 'native-navigation/1',
      id: 'navigation:room',
      ...(dynamic ? { obstacle_writers: ['fixture:system'] } : {}),
      geometry: { vertices, triangles },
      config: {
        radius: 0.3,
        height: 1.8,
        cell_size: 0.15,
        cell_height: 0.1,
        climb: 0.2,
        slope_degrees: 45,
      },
      agents: [
        {
          id: 'agent:player',
          body: 'fixture:body',
          anchor_offset: [0, -0.66, 0],
          speed: 2,
          arrival_distance: 0.15,
        },
      ],
    };
    mkdirSync(join(root, 'navigation'));
    put('navigation/main.json', source);
    put('scripts/runtime.json', manifest);
    put('scenes/main.game.json', scene);
    const script = `import {defineSystem} from '@aigame/sdk';
export const run=defineSystem({onFixedUpdate(ctx){
 const go=ctx.navigate, cancel=ctx.cancelNavigation, read=ctx.readNavigation;
 if(!go||!cancel||!read)throw Error('navigation SDK missing');
 const agent='agent:player';
 ${
   dynamic
     ? `
 const update=ctx.updateNavigationObstacles, mesh=ctx.readNavigationMesh;
 if(!update||!mesh)throw Error('obstacle SDK missing');
 if(ctx.tick===10||ctx.tick===12){
   const before=mesh();
   update({expectedRevision:before.revision,changes:[{op:'upsert',obstacle:{id:'obstacle:wall',min:[1,0,-1],max:[2,2,1]}}]});
   if(mesh().revision!==before.revision)throw Error('premature obstacle commit');
 }
 if(ctx.tick===11||ctx.tick===13){if(mesh().revision!==2||read(agent)?.destinationVersion!==1)throw Error('replan identity');}
 if(ctx.tick===201){update({expectedRevision:mesh().revision,changes:[{op:'remove',id:'obstacle:wall'}]});if(!ctx.destroyPhysicsObject)throw Error('destruction missing');ctx.destroyPhysicsObject('fixture:wall');}
 `
     : ''
 }
 if(ctx.tick===0)go({agent,target:[3,.1,0]});
 if(ctx.tick===200 && read(agent)?.following!=='Arrived')throw Error('detour not arrived');
 if(ctx.tick===201)cancel(agent);
 if(ctx.tick===202){if(read(agent)?.status!=='cancelled')throw Error('not cancelled');go({agent,target:[-2,.1,0]});}
 if(ctx.tick===500){if(read(agent)?.following!=='Arrived'||Math.abs((ctx.readField('fixture:body','instance:t','/position/x') as number)+2)>.15)throw Error('return not arrived');}
}});`;
    writeFileSync(join(root, 'scripts/navigation.ts'), script);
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
        join(root, 'scripts/game-sdk.d.ts'),
        join(root, 'scripts/navigation.ts'),
      ],
      { encoding: 'utf8', windowsHide: true, timeout: 30000 },
    );
    writeFileSync(
      join(output, `${mixed}-types.log`),
      `${typed.stdout}\n${typed.stderr}`,
    );
    assert.equal(typed.status, 0, typed.stdout + typed.stderr);
    const compiled = prepareNativeProjectDefinition(root);
    assert.deepEqual(compiled.command.navigation, source);
    const cached = prepareNativeSessionDefinition(root);
    assert.equal(prepareNativeSessionDefinition(root), cached);
    for (const changed of [
      { ...source, config: { ...source.config, climb: 0.15 } },
      { ...source, id: 'navigation:changed' },
      { ...source, agents: [{ ...source.agents[0], speed: 1.5 }] },
      {
        ...source,
        geometry: {
          ...source.geometry,
          vertices: source.geometry.vertices.map(([x, y, z]) => [
            x,
            y + 0.01,
            z,
          ]),
        },
      },
    ]) {
      put('navigation/main.json', changed);
      const updated = prepareNativeSessionDefinition(root);
      assert.notEqual(updated, cached);
      assert.notEqual(
        updated.command.project_revision,
        cached.command.project_revision,
      );
      assert.deepEqual(updated.command.navigation, changed);
    }
    put('navigation/main.json', source);
    const ops = describeRuntimeSdk(root).operations.filter((op) =>
      ['ctx.navigate', 'ctx.cancelNavigation', 'ctx.readNavigation'].includes(
        op.name,
      ),
    );
    assert.equal(ops.length, 3);
    assert(ops.every((op) => op.state === 'available'));
    const results = [];
    for (const batch of [1, 8, 8]) {
      const session = await NativeProjectSession.open(root, binary, {
        observe: true,
      });
      try {
        for (let t = 0; t < 501; t += batch) {
          const receipt = await session.advance(
            Array.from({ length: Math.min(batch, 501 - t) }, () => []),
          );
          assert.equal(receipt.failure, null, JSON.stringify(receipt.failure));
        }
        const observation = await session.observeNative([
          { object: 'fixture:body', component: 'instance:t' },
        ]);
        results.push({
          pid: session.pid,
          batch,
          components: observation.components,
        });
      } finally {
        await session.close();
      }
    }
    assert.deepEqual(results[0]!.components, results[1]!.components);
    assert.deepEqual(results[1]!.components, results[2]!.components);
    const players = [];
    if (saveMode) {
      const payload = prepareNativePlayerPackage(
        root,
        {
          id: 'fixture:navigation-save',
          name: 'Navigation save',
          version: '1.0.0',
        },
        'scenes/main.game.json',
        'test',
      ).payload;
      writeFileSync(
        join(output, `${mixed ? 'mixed' : '3d'}-navigation-save-player.json`),
        JSON.stringify(payload),
      );
    }
    if (playerMode) {
      const { payload } = prepareNativePlayerPackage(
        root,
        { id: 'fixture:project', name: 'Navigation', version: '1.0.0' },
        'scenes/main.game.json',
        'test',
      );
      assert.deepEqual(payload.runtime.native.program.navigation, source);
      const standalone = join(output, mixed ? 'player-mixed' : 'player-3d');
      mkdirSync(standalone);
      const executable = join(standalone, 'player.exe');
      copyFileSync(playerBinary, executable);
      const packagePath = join(standalone, 'game.json');
      const requestPath = join(standalone, 'request.json');
      writeFileSync(packagePath, JSON.stringify(payload));
      writeFileSync(requestPath, JSON.stringify({ ticks: 501, inputs: [] }));
      for (let repeat = 0; repeat < 3; repeat++) {
        const observationPath = join(standalone, `observation-${repeat}.json`);
        const child = spawnSync(
          executable,
          [
            '--package',
            packagePath,
            '--observe-runtime',
            observationPath,
            '--request',
            requestPath,
          ],
          {
            cwd: standalone,
            windowsHide: true,
            encoding: 'utf8',
            timeout: 45000,
            env: {
              NODE_ENV: 'test',
              SystemRoot: process.env.SystemRoot,
              WINDIR: process.env.WINDIR,
              PATH: join(process.env.SystemRoot!, 'System32'),
            },
          },
        );
        const logPath = join(standalone, `player-${repeat}.log`);
        writeFileSync(logPath, `${child.stdout ?? ''}\n${child.stderr ?? ''}`);
        assert.equal(
          child.status,
          0,
          String(child.error ?? readFileSync(logPath, 'utf8')),
        );
        const observed = JSON.parse(readFileSync(observationPath, 'utf8'));
        assert.equal(observed.tick, 501);
        assert.equal(
          observed.observationContract,
          'native-player-observation/2',
        );
        assert.equal(observed.checkpoint, null);
        assert.deepEqual(observed.checkpointStatus, {
          state: 'unavailable',
          code: 'SDK_PHYSICS_SAVE_UNAVAILABLE',
        });
        const body = observed.components.filter(
          ([key]: [{ object: string; component: string }]) =>
            key.object === 'fixture:body' && key.component === 'instance:t',
        );
        assert.deepEqual(
          body,
          results[0]!.components.map((r) => [r.key, r.component]),
        );
        players.push({
          pid: child.pid,
          observationPath,
          observationHash: hash(observationPath),
          logHash: hash(logPath),
          payloadHash: hash(packagePath),
          executableHash: hash(executable),
        });
      }
      assert.equal(new Set(players.map((p) => p.pid)).size, 3);
    }
    const checkBad = (value: unknown) =>
      assert.throws(() =>
        compileNativeNavigation(value, compiled.command.physics, [
          'fixture:system',
        ]),
      );
    checkBad({ ...source, extra: 1 });
    checkBad({
      ...source,
      geometry: { ...source.geometry, triangles: [[999, 1, 2]] },
    });
    checkBad({
      ...source,
      geometry: { ...source.geometry, triangles: [[0, 0, 0]] },
    });
    checkBad({ ...source, agents: [source.agents[0], source.agents[0]] });
    checkBad({
      ...source,
      agents: [
        source.agents[0],
        { ...source.agents[0], id: 'agent:duplicate-body' },
      ],
    });
    checkBad({ ...source, config: { ...source.config, climb: 100 } });
    checkBad({
      ...source,
      agents: [{ ...source.agents[0], body: 'fixture:missing' }],
    });
    const offsetPhysics = structuredClone(compiled.command.physics!);
    offsetPhysics.world.bodies.find(
      (body) => body.id === 'fixture:body',
    )!.collider.offset[0] = 0.1;
    assert.throws(() =>
      compileNativeNavigation(source, offsetPhysics, ['fixture:system']),
    );
    checkBad({ ...source, obstacle_writers: ['fixture:missing'] });
    checkBad({
      ...source,
      obstacle_writers: ['fixture:system', 'fixture:system'],
    });
    checkBad({
      ...source,
      agents: [{ ...source.agents[0], body: 'fixture:floor' }],
    });
    checkBad({ ...source, config: { ...source.config, radius: 0.2 } });
    assert.throws(() =>
      nativeNavigationSelection(
        { ...manifest.navigation, source: '../outside.json' },
        manifest.version,
        manifest.physics,
      ),
    );
    assert.throws(() =>
      nativeNavigationSelection(
        manifest.navigation,
        'game-project/6',
        manifest.physics,
      ),
    );
    assert.throws(() =>
      nativeNavigationSelection(manifest.navigation, manifest.version, {
        ...manifest.physics,
        dimension: '2d',
      }),
    );
    put('scripts/runtime.json', {
      ...manifest,
      navigation: { ...manifest.navigation, source: 'navigation/missing.json' },
    });
    assert.throws(() => prepareNativeProjectDefinition(root));
    const without = { ...manifest };
    delete without.navigation;
    put('scripts/runtime.json', without);
    assert(
      describeRuntimeSdk(root)
        .operations.filter((op) => op.name === 'ctx.navigate')
        .every((op) => op.state === 'requires-capability-selection'),
    );
    assert.equal(
      prepareNativeProjectDefinition(root).command.navigation,
      undefined,
    );
    put('scripts/runtime.json', manifest);
    runs.push({
      ...(saveMode
        ? {
            saves: await checkNavigationHostSave(
              root,
              binary,
              output,
              mixed ? 'mixed' : '3d',
            ),
          }
        : {}),
      mixed,
      root,
      revision: compiled.command.project_revision,
      results,
      players,
      sourceHash: hash(join(root, 'navigation/main.json')),
    });
    manager.closeProject();
  }
  assert.deepEqual(fingerprint(), hashes);
} catch (error) {
  failure = String(error);
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: failure ? 'FAIL' : 'PASS',
      qualification: 'NOT_RUN',
      dynamicObstacles: dynamic,
      independentPlayer: playerMode,
      navigationSave: saveMode,
      hashes,
      runs,
      failure,
      scope:
        'Normal project loader, typed TS, selected discovery and six fresh native sessions. --obstacles covers deferred obstacle edits; --player adds headless Player; --save adds direct/Worker complete navigation-physics save continuation. No rendered window, full delivery or performance acceptance.',
    },
    null,
    2,
  ),
);
console.log(`${failure ? 'FAIL' : 'PASS'} navigation project ${output}`);
if (failure) throw Error(failure);
