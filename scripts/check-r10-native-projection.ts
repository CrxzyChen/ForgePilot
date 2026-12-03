import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';

const key = (i: number) => ({
  object: `fixture:o${i}`,
  component: 'instance:c',
});
const initial = {
  tick: 0,
  objects: Array.from({ length: 512 }, (_, i) => key(i).object),
  components: Array.from({ length: 512 }, (_, i) => [
    key(i),
    { component_type: 'fixture:counter', value: { n: i } },
  ]),
};
const projection = new NativeWorldProjection(initial);
function delta(tick: number, i = 0, value: unknown = { n: tick }) {
  return {
    world: {
      tick,
      objects: [] as Array<[string, boolean]>,
      components: [[key(i), value]],
      types: [[key(i), value === null ? null : 'fixture:counter']],
    },
  };
}
const first = delta(1);
projection.apply([first]);
assert.equal(projection.copiedComponents, 513);
first.world.components[0]![1] = { n: 999 };
assert.deepEqual(projection.observe([key(0)]).components[0]!.component!.value, {
  n: 1,
});
projection.apply([
  { world: { tick: 2, objects: [], components: [], types: [] } },
]);
assert.equal(projection.copiedComponents, 513);
const baseline = projection.observe([key(0), key(511)]);
const badCases = [
  { ...delta(3), world: { ...delta(3).world, tick: 9 } },
  { ...delta(3), world: { ...delta(3).world, types: [] } },
  {
    ...delta(3),
    world: {
      ...delta(3).world,
      components: [...delta(3).world.components, ...delta(3).world.components],
    },
  },
  {
    ...delta(3),
    world: { ...delta(3).world, objects: [[key(511).object, false]] },
  },
  delta(3, 999),
  delta(3, 0, { broken: Number.NaN }),
];
for (const invalid of badCases) {
  assert.throws(() => projection.apply([invalid]), {
    code: 'NATIVE_PROJECTION_INVALID',
  });
  assert.deepEqual(projection.observe([key(0), key(511)]), baseline);
}
assert.throws(() => projection.apply([delta(3), delta(9)]), {
  code: 'NATIVE_PROJECTION_INVALID',
});
assert.deepEqual(projection.observe([key(0), key(511)]), baseline);
assert.equal(projection.copiedComponents, 513);
const spawn = delta(3, 999);
spawn.world.objects = [[key(999).object, true]];
const destroy = delta(4, 999, null);
destroy.world.objects = [[key(999).object, false]];
projection.apply([spawn, destroy]);
assert.equal(projection.observe([key(999)]).components[0]!.objectExists, false);
const observed = projection.observe([key(0)]);
(observed.components[0]!.component!.value as { n: number }).n = 100;
assert.deepEqual(projection.observe([key(0)]).components[0]!.component!.value, {
  n: 1,
});
assert.throws(() => projection.observe(Array(257).fill(key(0))), {
  code: 'NATIVE_PROJECTION_INVALID',
});
assert.throws(() => projection.observe(Array(1)), {
  code: 'NATIVE_PROJECTION_INVALID',
});
const large = new NativeWorldProjection({
  tick: 0,
  objects: [key(0).object],
  components: [
    [
      key(0),
      { component_type: 'fixture:counter', value: { text: 'x'.repeat(8000) } },
    ],
  ],
});
assert.equal(large.observe(Array(21).fill(key(0))).components.length, 21);
assert.throws(() => large.observe(Array(22).fill(key(0))), {
  code: 'NATIVE_PROJECTION_INVALID',
});

const root = resolve('fixtures/r10/native-project');
const host = resolve(
  `target/debug/game-runtime${process.platform === 'win32' ? '.exe' : ''}`,
);
const actor = { object: 'fixture:actor', component: 'instance:position' };
const session = await NativeProjectSession.open(root, host, { observe: true });
try {
  assert.equal(session.observe([actor]).tick, 0);
  await session.advance([
    [{ action: 'input:move', phase: 'value', value: 2 }],
    [],
    [],
    [],
  ]);
  const saved = await session.checkpoint();
  const before = session.observe([actor]);
  assert.deepEqual(before.components[0]!.component!.value, { x: 8 });
  await assert.rejects(
    session.restore({
      ...(saved as Record<string, unknown>),
      execution_revision: '0'.repeat(64),
    }),
    { code: 'SDK_REVISION_CONFLICT' },
  );
  assert.deepEqual(session.observe([actor]), before);
  await session.advance([[], []]);
  await session.restore(saved);
  const after = session.observe([actor]);
  assert.notEqual(after.session, before.session);
  assert.equal(after.tick, 4);
  assert.deepEqual(after.components, before.components);
  await session.advance([[], []]);
  const snapshot = (await session.checkpoint()) as {
    components: Array<[unknown, unknown]>;
  };
  assert.deepEqual(
    session.observe([actor]).components[0]!.component,
    snapshot.components[0]![1],
  );
} finally {
  await session.close();
}
assert.throws(() => session.observe([actor]), {
  code: 'NATIVE_LIFECYCLE_CLOSED',
});
const headless = await NativeProjectSession.open(root, host);
try {
  assert.throws(() => headless.observe([actor]), {
    code: 'NATIVE_OBSERVATION_DISABLED',
  });
} finally {
  await headless.close();
}

const failureRoot = mkdtempSync(
  resolve('artifacts/r10-native-projection-failure-'),
);
cpSync(root, failureRoot, { recursive: true });
const manifestPath = join(failureRoot, 'scripts/runtime.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.systems[0].object_namespace = 'fixture';
writeFileSync(manifestPath, JSON.stringify(manifest));
writeFileSync(
  join(failureRoot, 'scripts/movement.ts'),
  `export const movement = {onFixedUpdate(ctx) {
  ctx.writeField('fixture:actor','instance:position','/x',ctx.tick+1);
  if(ctx.tick===0){
    ctx.spawnTyped('fixture:created',{'instance:position':{component_type:'fixture:position',value:{x:10}}});
    ctx.spawnTyped('fixture:empty-created',{});
  }
  if(ctx.tick===1)ctx.destroy('fixture:created');
  if(ctx.tick===2)ctx.destroy('fixture:empty-created');
  if(ctx.tick===2)throw Error('failed Tick');
}};`,
);
const failing = await NativeProjectSession.open(failureRoot, host, {
  observe: true,
});
try {
  const created = { object: 'fixture:created', component: 'instance:position' };
  const empty = {
    object: 'fixture:empty-created',
    component: 'instance:position',
  };
  await failing.advance([[]]);
  assert.deepEqual(failing.observe([created]).components[0]!.component!.value, {
    x: 10,
  });
  assert.equal(failing.observe([empty]).components[0]!.objectExists, true);
  const receipt = await failing.advance([[], []]);
  assert.ok(receipt.failure);
  assert.equal(failing.observe([actor]).tick, 2);
  assert.equal(failing.observe([actor]).failed, true);
  assert.equal(failing.observe([created]).components[0]!.objectExists, false);
  assert.equal(failing.observe([empty]).components[0]!.objectExists, true);
  assert.deepEqual(failing.observe([actor]).components[0]!.component!.value, {
    x: 2,
  });
  const snapshot = (await failing.checkpoint()) as {
    components: Array<[unknown, unknown]>;
  };
  assert.deepEqual(
    failing.observe([actor]).components[0]!.component,
    snapshot.components[0]![1],
  );
} finally {
  await failing.close();
}
console.log(
  'PASS native projection: incremental copies, atomic rejection, structure, bounds, isolation, actual session advance/restore/failure/close; headless observation disabled',
);
