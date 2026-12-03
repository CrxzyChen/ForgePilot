import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { prepareNativeProject } from '../studio/compiler/native-project-loader.ts';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';

type Matrix = [number, number, number, number, number, number];
type Open = {
  session: string;
  revision: string;
  tick: number;
  transforms2d: Record<string, Matrix>;
};
type Tick = {
  world: {
    transforms2d: Array<[string, Matrix | null]>;
    transform_computations: number;
  };
};
type Receipt = { failure: unknown; ticks: Tick[] };
const evidence = resolve('artifacts/r10-native-transform2d-v1');
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: output,
  name: 'Transforms',
  directoryName: 'project',
  preset: 'empty-2d',
  initializeGit: false,
});
const put = (p: string, v: unknown) =>
  writeFileSync(join(project.root, p), JSON.stringify(v));
const scene = JSON.parse(
  readFileSync(join(project.root, 'scenes/main.game.json'), 'utf8'),
);
scene.objects = ['root', 'child', 'static'].map((name, i) => ({
  id: `world:${name}`,
  name,
  enabled: true,
  visible: true,
  parentId: i === 1 ? 'world:root' : null,
  order: i,
  components: [
    {
      id: 'instance:t',
      type: 'core:transform2d',
      enabled: true,
      data: {
        position: { x: i === 0 ? 3 : i === 1 ? 2 : 100, y: 0 },
        rotation: i === 1 ? 45 : 0,
        scale: { x: i === 0 ? 2 : 1, y: 1 },
      },
    },
  ],
}));
put('scenes/main.game.json', scene);
const manifest = JSON.parse(
  readFileSync(join(project.root, 'scripts/runtime.json'), 'utf8'),
);
Object.assign(manifest, {
  version: 'game-project/5',
  prefabs: [],
  modules: [{ id: 'sys:module', source: 'scripts/gameplay.ts' }],
  systems: [
    {
      id: 'sys:run',
      module: 'sys:module',
      export: 'run',
      writable: [],
      object_namespace: 'world',
    },
  ],
});
put('scripts/runtime.json', manifest);
writeFileSync(
  join(project.root, 'scripts/gameplay.ts'),
  `import {defineSystem} from '@aigame/sdk';export const run=defineSystem({onFixedUpdate(ctx){if(ctx.tick<2)ctx.writeField('world:root','instance:t','/position/x',10);else if(ctx.tick===2)ctx.writeObjectState!('world:child',{...ctx.readObject!('world:child').local,parent:'world:static'});}});`,
);
const program = prepareNativeProject(project.root);
const binary = resolve('target/debug/game-runtime.exe');
const client = new NativeRuntimeClient({
  projectRoot: project.root,
  executable: binary,
});
const fresh = new NativeRuntimeClient({
  projectRoot: project.root,
  executable: binary,
});
const step = (
  c: NativeRuntimeClient,
  o: Open,
  sequence: number,
  tick: number,
  ticks: number,
) =>
  c.request<Receipt>({
    op: 'advance',
    request: {
      protocol: 'native-session/6',
      session: o.session,
      revision: o.revision,
      sequence,
      expected_tick: tick,
      ticks,
      inputs: Array.from({ length: ticks }, () => []),
    },
  });
const checkpoint = (c: NativeRuntimeClient, o: Open) =>
  c.request({ op: 'checkpoint', session: o.session, revision: o.revision });
const near = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);
try {
  const opened = await client.request<Open>(program);
  const matrix = opened.transforms2d['world:child']!;
  near(matrix[4], 7);
  near(matrix[0] * matrix[2] + matrix[1] * matrix[3], -1.5);
  const first = await step(client, opened, 0, 0, 1);
  assert.equal(first.failure, null);
  assert.equal(first.ticks[0]!.world.transform_computations, 2);
  assert.deepEqual(
    first.ticks[0]!.world.transforms2d.map(([id]) => id),
    ['world:child', 'world:root'],
  );
  const saved = await checkpoint(client, opened);
  assert.ok(
    saved !== null && typeof saved === 'object' && !('transforms2d' in saved),
    'derived matrices must not become checkpoint authority',
  );
  const restored = await fresh.request<Open>({
    op: 'restore',
    object_state_model: true,
    project_revision: program.project_revision,
    input_actions: program.input_actions,
    registry: program.registry,
    modules: program.modules,
    systems: program.systems,
    checkpoint: saved,
  });
  near(restored.transforms2d['world:child']![4], 14);
  assert.deepEqual(
    restored.transforms2d['world:static'],
    opened.transforms2d['world:static'],
  );
  const a = await step(client, opened, 1, 1, 3),
    b = await step(fresh, restored, 0, 1, 3);
  assert.equal(a.failure, null);
  assert.equal(b.failure, null);
  assert.deepEqual(a.ticks, b.ticks);
  assert.deepEqual(
    a.ticks.map((t) => t.world.transform_computations),
    [0, 1, 0],
  );
  assert.deepEqual(a.ticks[0]!.world.transforms2d, []);
  assert.deepEqual(a.ticks[2]!.world.transforms2d, []);
  near(a.ticks[1]!.world.transforms2d[0]![1]![4], 102);
  assert.deepEqual(
    await checkpoint(client, opened),
    await checkpoint(fresh, restored),
  );
  const paths = [
    'crates/engine-world/src/native_components/transform2d.rs',
    'crates/engine-world/src/native_components.rs',
    'crates/engine-runtime/src/native_execution.rs',
    'crates/engine-runtime/src/bin/game-runtime.rs',
    'scripts/check-r10-native-transform2d.ts',
  ];
  const result = {
    fixtureRevision: 'native-transform2d/1',
    result: 'passed',
    opened,
    first,
    restored,
    continued: a,
    sourceHashes: Object.fromEntries(
      paths.map((p) => [
        p,
        createHash('sha256').update(readFileSync(p)).digest('hex'),
      ]),
    ),
    binaryHash: createHash('sha256').update(readFileSync(binary)).digest('hex'),
    qualification: 'NOT_RUN',
    presentation: 'NOT_IMPLEMENTED',
    output,
  };
  writeFileSync(join(output, 'result.json'), JSON.stringify(result, null, 2));
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
  console.log(
    JSON.stringify({
      result: result.result,
      computations: [2, 0, 1, 0],
      output,
    }),
  );
} finally {
  await client.dispose();
  await fresh.dispose();
}
