import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';
import { NativeRenderProjection } from '../studio/presentation/native-render-projection.ts';
import { runtimeGameProjection } from '../studio/electron/renderer/runtime-game-projection.ts';

const root = resolve('fixtures/r10/native-render-2d');
const definition = prepareNativeProjectDefinition(root);
const world = new NativeWorldProjection({
  tick: 0,
  objects: definition.command.objects,
  components: definition.command.components,
});
const render = new NativeRenderProjection(definition.scene, world);
const frame = () =>
  render.snapshot('session:fixture', 1, world.tick, world.tick)!;
assert.equal(render.convertedObjects, 3);
assert.equal(frame().payload.drawables.length, 2);
assert.notEqual(
  frame().payload.drawables[0]!.id,
  frame().payload.drawables[1]!.id,
);
const staticPart = frame().payload.drawables.find(
  (d) => d.objectId === 'fixture:static',
);
const camera = frame().payload.cameras[0];
assert.throws(() => {
  (staticPart!.transform2d!.position as unknown as number[])[0] = 100;
});
const key = { object: 'fixture:actor', component: 'instance:transform' };
const changed = {
  position: { x: 1, y: 0 },
  rotation: 0,
  scale: { x: 1, y: 1 },
};
const change = (
  tick: number,
  objects: unknown[] = [],
  components: unknown[] = [],
  types: unknown[] = [],
) => ({ world: { tick, objects, components, types } });
render.update(
  world,
  world.apply([change(1, [], [[key, changed]], [[key, 'core:transform2d']])]),
);
assert.equal(render.convertedObjects, 4);
assert.equal(
  frame().payload.drawables.find((d) => d.objectId === 'fixture:static'),
  staticPart,
);
assert.equal(frame().payload.cameras[0], camera);
assert.deepEqual(
  frame().payload.drawables.find((d) => d.objectId === 'fixture:actor')!
    .transform2d!.position,
  [1, 0],
);
const payload = frame().payload;
const stats = { object: 'fixture:actor', component: 'instance:stats' };
render.update(
  world,
  world.apply([change(2, [], [[stats, { n: 1 }]], [[stats, 'fixture:stats']])]),
);
render.update(world, world.apply([change(3)]));
assert.equal(render.convertedObjects, 4);
assert.equal(frame().payload, payload);
const shape = { object: 'fixture:spawned', component: 'instance:shape' };
render.update(
  world,
  world.apply([
    change(
      4,
      [[shape.object, true]],
      [[shape, { size: { x: 1, y: 1 }, color: '#ffffff', layer: 0 }]],
      [[shape, 'render:shape2d']],
    ),
  ]),
);
assert.equal(frame().payload.drawables.length, 3);
render.update(
  world,
  world.apply([
    change(5, [[shape.object, false]], [[shape, null]], [[shape, null]]),
  ]),
);
assert.equal(frame().payload.drawables.length, 2);
const unsupported = {
  object: 'fixture:actor',
  component: 'instance:unsupported',
};
render.update(
  world,
  world.apply([
    change(
      6,
      [],
      [[unsupported, { a: 1 }]],
      [[unsupported, 'render:unsupported']],
    ),
  ]),
);
assert.equal(frame(), undefined);
assert.equal(render.error?.code, 'NATIVE_RENDER_UNSUPPORTED');
const beforeRetry = render.convertedObjects;
render.update(world, world.apply([change(7)]));
assert.equal(render.convertedObjects, beforeRetry);
assert.equal(
  runtimeGameProjection({ backend: 'game-runtime' }, { payload } as never),
  undefined,
);
render.update(
  world,
  world.apply([change(8, [], [[unsupported, null]], [[unsupported, null]])]),
);
assert.equal(frame().tick, 8);
assert.equal(frame().payload.drawables.length, 2);

const session = await NativeProjectSession.open(
  root,
  resolve('target/debug/game-runtime.exe'),
  { render: true },
);
try {
  const initial = session.renderSnapshot(2, 0)!;
  await session.advance([[]]);
  assert.equal(session.renderWork.convertedObjects, 3);
  const saved = await session.checkpoint();
  await session.advance([[{ action: 'input:move', phase: 'value', value: 1 }]]);
  const moved = session.renderSnapshot(2, 1)!;
  assert.equal(moved.tick, 2);
  assert.deepEqual(
    moved.payload.drawables.find((d) => d.objectId === 'fixture:actor')!
      .transform2d!.position,
    [1, 0],
  );
  assert.equal(session.renderWork.convertedObjects, 4);
  await session.restore(saved);
  const restored = session.renderSnapshot(3, 0)!;
  assert.notEqual(restored.sessionId, initial.sessionId);
  assert.deepEqual(restored.payload, initial.payload);
  mkdirSync('artifacts/r10-native-render-v1', { recursive: true });
  writeFileSync(
    'artifacts/r10-native-render-v1/frames.json',
    JSON.stringify({ initial, moved, restored }, null, 2),
  );
} finally {
  await session.close();
}
console.log(
  'PASS native render: same-ID isolation, immutable cache, only dirty conversion, no idle/gameplay-only work, spawn/destroy, rejection/recovery, actual native movement and restore',
);
