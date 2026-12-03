import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';
import { NativeRenderProjection } from '../studio/presentation/native-render-projection.ts';
import { NativeRenderEncoder, NativeRenderDecoder } from '../studio/presentation/native-render-bridge.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import type { RuntimeAssetReference } from '../studio/contracts/runtime-session-protocol.ts';

const ids = Array.from(
  { length: 512 },
  (_, i) => `fixture:actor-${String(i).padStart(3, '0')}`,
);
const all = [...ids, 'fixture:camera'];
const key = (object: string, component: string) => ({ object, component });
const transform = (x: number) => ({
  position: { x, y: 0 },
  rotation: 0,
  scale: { x: 1, y: 1 },
});
const shape = { size: { x: 1, y: 1 }, color: '#e7b85d', layer: 0 };
const components: unknown[] = ids.flatMap((id, i) => [
  [
    key(id, 'instance:transform'),
    { component_type: 'core:transform2d', value: transform(i) },
  ],
  [
    key(id, 'instance:shape'),
    { component_type: 'render:shape2d', value: shape },
  ],
]);
components.push([
  key('fixture:camera', 'instance:camera'),
  { component_type: 'render:camera2d', value: { orthographicHeight: 18 } },
]);
const scene = {
  id: 'fixture:scene',
  name: 'Render work',
  space: '2d' as const,
  objects: all.map((id, order) => ({
    id,
    name: id,
    order,
    parentId: null,
    enabled: true,
    visible: true,
  })),
};
const resources: RuntimeAssetReference[] = Array.from(
  { length: 512 },
  (_, i) => ({
    id: `fixture:resource-${511 - i}`,
    kind: 'mesh',
    sourceHash: `sha256:${'0'.repeat(64)}`,
    projectPath: `assets/${i}.obj`,
  }),
);
const world = new NativeWorldProjection({ tick: 0, objects: all, components });
const render = new NativeRenderProjection(scene, world, resources);
const encoder = new NativeRenderEncoder(),
  decoder = new NativeRenderDecoder();
const frame = () =>
  render.snapshot('session:work', 0, world.tick, world.tick)?.payload;
const initial = frame()!;
assert.equal(initial.drawables.length, 512);
assert.equal(initial.cameras.length, 1);
assert.deepEqual(render.work, {
  convertedObjects: 513,
  orderingPasses: 1,
  resourceOrderingPasses: 1,
});
decoder.apply(structuredClone(encoder.encode(initial)));
const visits = encoder.work.comparedEntries;
function update(
  objects: unknown[] = [],
  values: unknown[] = [],
  types: unknown[] = [],
) {
  render.update(
    world,
    world.apply([
      { world: { tick: world.tick + 1, objects, components: values, types } },
    ]),
  );
}
function compareFresh() {
  assert.deepEqual(
    frame(),
    render.recreate(world).snapshot('session:work', 0, world.tick, world.tick)
      ?.payload,
  );
}
for (let i = 1; i <= 32; i++) {
  const k = key(ids[0]!, 'instance:transform');
  update([], [[k, transform(i)]], [[k, 'core:transform2d']]);
  const current = frame()!;
  assert.equal(current.resources, initial.resources);
  assert.equal(current.cameras, initial.cameras);
  assert.equal(current.lights, initial.lights);
  assert.equal(current.drawables[1], initial.drawables[1]);
  const patch = encoder.encode(current)!;
  assert(patch);
  assert.equal(patch.drawables.changed.length, 1);
  assert.equal(patch.drawables.order, undefined);
  for (const section of ['cameras', 'lights', 'resources'] as const)
    assert.deepEqual(patch[section], { changed: [] });
  decoder.apply(structuredClone(patch));
  assert.deepEqual(decoder.payload, current);
  compareFresh();
}
assert.deepEqual(render.work, {
  convertedObjects: 545,
  orderingPasses: 1,
  resourceOrderingPasses: 1,
});
assert.equal(encoder.work.comparedEntries - visits, 32 * 512);
const stableWork = render.work;
update();
assert.deepEqual(render.work, stableWork);
assert.equal(encoder.encode(frame()), undefined);
const spawned = key('fixture:inserted', 'instance:shape');
update(
  [[spawned.object, true]],
  [[spawned, shape]],
  [[spawned, 'render:shape2d']],
);
assert.equal(render.work.orderingPasses, 2);
compareFresh();
decoder.apply(structuredClone(encoder.encode(frame())));
assert.deepEqual(decoder.payload, frame());
update([[spawned.object, false]], [[spawned, null]], [[spawned, null]]);
assert.equal(render.work.orderingPasses, 3);
compareFresh();
const bad = key(ids[1]!, 'instance:unsupported');
update([], [[bad, {}]], [[bad, 'render:unsupported']]);
assert.equal(frame(), undefined);
assert.equal(render.error?.code, 'NATIVE_RENDER_UNSUPPORTED');
decoder.apply(encoder.encode(frame()));
assert.equal(decoder.payload, undefined);
update([], [[bad, null]], [[bad, null]]);
compareFresh();
decoder.apply(structuredClone(encoder.encode(frame())));
assert.deepEqual(decoder.payload, frame());
assert.equal(initial.drawables[0]!.transform2d!.position[0], 0);
assert.throws(() => {
  (initial.resources as unknown as unknown[]).push({});
});

// Object metadata can change before a later dirty object reports a rendering
// error. Published ordering must be compared with its own committed keys.
const modeled = new NativeWorldProjection({
  tick: 0,
  objects: all,
  components,
});
const metadata = (order: number, version: number) => ({
  local: { name: 'Actor', parent: null, enabled: true, visible: true, order },
  effective: { enabled: true, visible: true },
  version,
});
modeled.installObjectState(
  Object.fromEntries(all.map((id, i) => [id, metadata(i, 0)])),
  Object.fromEntries(all.map((id) => [id, [1, 0, 0, 1, 0, 0]])),
);
const modeledRender = new NativeRenderProjection(scene, modeled, resources);
const modeledFrame = () =>
  modeledRender.snapshot('session:modeled', 0, modeled.tick, modeled.tick)
    ?.payload;
const modeledUpdate = (
  entries: unknown[],
  values: unknown[] = [],
  types: unknown[] = [],
) => {
  modeledRender.update(
    modeled,
    modeled.apply([
      {
        world: {
          tick: modeled.tick + 1,
          objects: [],
          components: values,
          types,
          object_metadata: entries,
          transforms2d: [],
          transform_computations: 0,
        },
      },
    ]),
  );
};
modeledUpdate([[ids[0], metadata(700, 1)]]);
assert.equal(modeledFrame()!.drawables.at(-1)!.objectId, ids[0]);
assert.equal(modeledRender.work.orderingPasses, 2);
modeledUpdate(
  [[ids[0], metadata(0, 2)]],
  [[bad, {}]],
  [[bad, 'render:unsupported']],
);
assert.equal(modeledFrame(), undefined);
assert.equal(modeledRender.work.orderingPasses, 2);
modeledUpdate([], [[bad, null]], [[bad, null]]);
assert.equal(modeledRender.work.orderingPasses, 3);
assert.equal(modeledFrame()!.drawables[0]!.objectId, ids[0]);
assert.deepEqual(
  modeledFrame(),
  modeledRender
    .recreate(modeled)
    .snapshot('session:modeled', 0, modeled.tick, modeled.tick)?.payload,
);

const root = resolve('fixtures/r10/native-render-2d'),
  binary = resolve('target/debug/game-runtime.exe');
const direct = await NativeProjectSession.open(root, binary, { render: true });
let host: NativeSessionHost | undefined;
try {
  host = await NativeSessionHost.open(root, binary, { render: true });
  const original = direct.renderSnapshot(0, 0)!.payload;
  const saved = await direct.checkpoint();
  const hostSaved = await host.checkpoint();
  await direct.advance([[{ action: 'input:move', phase: 'value', value: 1 }]]);
  await host.advance([[{ action: 'input:move', phase: 'value', value: 1 }]]);
  assert.deepEqual(
    host.renderSnapshot(0, 1)!.payload,
    direct.renderSnapshot(0, 1)!.payload,
  );
  assert.equal(direct.renderWork.orderingPasses, 1);
  assert.equal(direct.renderWork.resourceOrderingPasses, 1);
  assert.deepEqual(host.renderWork, direct.renderWork);
  await direct.restore(saved);
  await host.restore(hostSaved);
  assert.deepEqual(direct.renderSnapshot(1, 0)!.payload, original);
  assert.deepEqual(host.renderSnapshot(1, 0)!.payload, original);
} finally {
  await Promise.all([direct.close(), host?.close()]);
}
const base = resolve('artifacts/r10-native-render-work-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const sources = [
  'docs/testing/R10-NATIVE-RENDER-WORK-v1.json',
  'scripts/check-r10-native-render-work.ts',
  'studio/presentation/native-render-projection.ts',
  'studio/presentation/native-render-bridge.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/presentation/native-world-projection.ts',
  'studio/presentation/native-object-projection.ts',
  'studio/runtime-host/native-session-host.ts',
  'studio/workspace/runtime-session-worker.ts',
  'fixtures/r10/native-render-2d/scripts/runtime.json',
  'fixtures/r10/native-render-2d/scripts/movement.ts',
  'fixtures/r10/native-render-2d/scenes/main.game.json',
  'fixtures/r10/native-render-2d/input/actions.json',
  'fixtures/r10/native-render-2d/capabilities/native-components.json',
  'target/debug/game-runtime.exe',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      correctness: 'PASS',
      qualification: 'NOT_RUN',
      fixture: { drawables: 512, cameras: 1, resources: 512, updates: 32 },
      movingWork: stableWork,
      stableOrderComparedEntries: 32 * 512,
      structuralAndRecovery: true,
      directAndWorkerRestore: true,
      sources: sources.map((path) => ({
        path,
        sha256: createHash('sha256').update(readFileSync(path)).digest('hex'),
      })),
    },
    null,
    2,
  ),
);
console.log('PASS native render work', output);
