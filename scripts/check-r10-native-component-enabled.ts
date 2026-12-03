import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';

const evidence = resolve('artifacts/r10-native-component-enabled-v1');
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, 'run-'));
const nativeBinary = resolve('target/debug/game-runtime.exe');
const playerBinary = resolve('target/debug/ai-game-player.exe');
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: output,
  name: 'Components',
  directoryName: 'project',
  preset: 'empty-2d',
  initializeGit: false,
});
const read = (p: string) =>
  JSON.parse(readFileSync(join(project.root, p), 'utf8'));
const put = (p: string, v: unknown) =>
  writeFileSync(join(project.root, p), JSON.stringify(v));
const component = (
  id: string,
  type: string,
  data: unknown,
  enabled = true,
) => ({ id, type, data, enabled });
const object = (
  id: string,
  components: unknown[],
  parentId: string | null = null,
) => ({
  id,
  name: id,
  components,
  parentId,
  enabled: true,
  visible: true,
  order: 0,
});
const scene = read('scenes/main.game.json');
scene.objects = [
  object('obj:root', [
    component(
      'instance:t',
      'core:transform2d',
      { position: { x: 3, y: 0 }, rotation: 0, scale: { x: 1, y: 1 } },
      false,
    ),
  ]),
  object(
    'obj:child',
    [
      component(
        'instance:s',
        'render:shape2d',
        {
          shape: 'rectangle',
          size: { x: 2, y: 2 },
          color: '#ff0000',
          layer: 1,
        },
        false,
      ),
    ],
    'obj:root',
  ),
  object('obj:camera', [
    component('instance:c', 'render:camera2d', {
      zoom: 1,
      primary: true,
      clearColor: '#000000',
    }),
  ]),
];
put('scenes/main.game.json', scene);
mkdirSync(join(project.root, 'prefabs'), { recursive: true });
put('prefabs/off.prefab.json', {
  schemaVersion: '2.0.0-alpha.1',
  id: 'source:prefab/off',
  name: 'Disabled component',
  rootObjectIds: ['source:root'],
  objects: [
    object('source:root', [
      component(
        'instance:t',
        'core:transform2d',
        { position: { x: 5, y: 0 }, rotation: 0, scale: { x: 1, y: 1 } },
        false,
      ),
    ]),
  ],
});
const manifest = read('scripts/runtime.json');
Object.assign(manifest, {
  version: 'game-project/5',
  prefabs: ['prefabs/off.prefab.json'],
  modules: [{ id: 'sys:module', source: 'scripts/gameplay.ts' }],
  systems: [
    {
      id: 'sys:run',
      module: 'sys:module',
      export: 'run',
      writable: [],
      object_namespace: 'obj',
    },
  ],
});
put('scripts/runtime.json', manifest);
writeFileSync(
  join(project.root, 'scripts/gameplay.ts'),
  `import {defineSystem} from '@aigame/sdk';
export const run=defineSystem({onFixedUpdate(ctx){
 if(ctx.tick===0){ctx.instantiatePrefab('source:prefab/off','obj:instance');ctx.setComponentEnabled('obj:child','instance:s',true);if(!ctx.readComponentEnabled('obj:child','instance:s'))throw Error('visibility');}
 if(ctx.tick===1){if(ctx.readComponentEnabled('obj:instance','instance:t'))throw Error('prefab flag lost');ctx.setComponentEnabled('obj:instance','instance:t',true);ctx.setComponentEnabled('obj:root','instance:t',true);}
 if(ctx.tick===2)ctx.setComponentEnabled('obj:camera','instance:c',false);
 if(ctx.tick===3)ctx.setComponentEnabled('obj:child','instance:s',false);
 if(ctx.tick>=4){ctx.setComponentEnabled('obj:child','instance:s',true);ctx.setComponentEnabled('obj:camera','instance:c',true);}
}});`,
);

// Bad state deltas reject the whole response, including prior valid ticks.
const key = { object: 'obj:a', component: 'instance:c' };
const initial = {
  tick: 0,
  objects: ['obj:a'],
  components: [[key, { component_type: 'custom:test', value: { n: 0 } }]],
};
const good = {
  world: {
    tick: 1,
    objects: [],
    components: [[key, { n: 1 }]],
    types: [[key, 'custom:test']],
    enabled: [[key, false]],
  },
};
const malformed = [
  undefined,
  [],
  [[key, 'false']],
  [[key, null]],
  [
    [key, false],
    [key, true],
  ],
  [[{ ...key, component: 'instance:other' }, false]],
];
for (const enabled of malformed) {
  const world = new NativeWorldProjection(initial);
  assert.throws(
    () =>
      world.apply([good, { world: { ...good.world, tick: 2, enabled } }], true),
    /native world projection/,
  );
  assert.equal(world.tick, 0);
  assert.deepEqual(
    world.observe([key]).components[0]!.component,
    initial.components[0]![1],
  );
}
const session = await NativeProjectSession.open(project.root, nativeBinary, {
  render: true,
});
let restored: NativeProjectSession | undefined;
try {
  const payload = () => session.renderSnapshot(1, 0)!.payload;
  assert.equal(session.renderDiagnostic, undefined);
  assert.equal(payload().drawables.length, 0);
  assert.equal(session.objectPresentation('obj:child')!.matrix[4], 0);
  const snapshots: unknown[] = [await session.checkpoint()];
  const renders: unknown[] = [payload()];
  for (let tick = 0; tick < 6; tick++) {
    const work = session.renderWork.convertedObjects;
    assert.equal((await session.advance([[]])).failure, null);
    assert.equal(session.renderDiagnostic, undefined);
    const p = payload();
    assert.equal(
      session.objectPresentation('obj:instance')!.matrix[4],
      tick === 0 ? 0 : 5,
    );
    assert.equal(p.drawables.length, tick === 3 ? 0 : 1);
    assert.equal(p.cameras.length, tick === 2 || tick === 3 ? 0 : 1);
    if (p.drawables.length)
      assert.equal(
        p.drawables[0]!.transform2d!.position[0],
        tick === 0 ? 0 : 3,
      );
    if (tick === 5) assert.equal(session.renderWork.convertedObjects, work);
    snapshots.push(await session.checkpoint());
    renders.push(p);
  }
  restored = await NativeProjectSession.open(project.root, nativeBinary, {
    render: true,
  });
  await restored.restore(snapshots[2]);
  for (let tick = 2; tick < 6; tick++) {
    assert.equal((await restored.advance([[]])).failure, null);
    assert.deepEqual(await restored.checkpoint(), snapshots[tick + 1]);
    assert.deepEqual(restored.renderSnapshot(1, 0)!.payload, renders[tick + 1]);
  }
  const built = await new StudioGameBuildService({
    projectRoot: project.root,
    runtimeExecutablePath: playerBinary,
    engineVersion: 'test',
  }).build('development');
  for (let ticks = 0; ticks <= 6; ticks++) {
    const request = join(output, `request-${ticks}.json`),
      observed = join(output, `player-${ticks}.json`);
    writeFileSync(request, JSON.stringify({ ticks }));
    const run = spawnSync(
      playerBinary,
      [
        '--package',
        join(built.outputDirectory, 'game/player-package.json'),
        '--observe-runtime',
        observed,
        '--request',
        request,
      ],
      { encoding: 'utf8', windowsHide: true, timeout: 30000 },
    );
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const result = JSON.parse(readFileSync(observed, 'utf8'));
    assert.deepEqual(result.checkpoint, snapshots[ticks]);
    assert.deepEqual(result.renderSnapshot.payload, renders[ticks]);
  }
  const files = [
    'crates/engine-world/src/native_components.rs',
    'crates/engine-world/src/native_components/component_state.rs',
    'crates/engine-world/src/native_components/transform2d.rs',
    'crates/engine-runtime/src/native_execution/checkpoint.rs',
    'studio/presentation/native-world-projection.ts',
    'studio/compiler/native-project-loader.ts',
    'studio/presentation/native-render-projection.ts',
    'crates/player/src/native_player.rs',
    'sdk/game-sdk/game-sdk.d.ts',
    'docs/testing/R10-NATIVE-COMPONENT-ENABLED-v1.json',
    'scripts/check-r10-native-component-enabled.ts',
  ];
  const hash = (p: string) =>
    createHash('sha256').update(readFileSync(p)).digest('hex');
  const result = {
    fixtureRevision: 'native-component-enabled/1',
    result: 'passed',
    output,
    checks: [
      'disabled source state',
      'disabled Prefab component instantiation and enable',
      'shape enable/disable',
      'camera enable/disable',
      'parent Transform enable',
      'no-op cache',
      'atomic invalid delta rejection',
      'fresh native process restore',
      'seven exact Player checkpoint and render comparisons',
    ],
    invalidBatches: malformed.length,
    sourceHashes: Object.fromEntries(files.map((p) => [p, hash(p)])),
    nativeBinaryHash: hash(nativeBinary),
    playerBinaryHash: hash(playerBinary),
    qualification: 'NOT_RUN',
  };
  writeFileSync(join(output, 'result.json'), JSON.stringify(result, null, 2));
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ result: 'passed', output }));
} finally {
  await restored?.close();
  await session.close();
}
