import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';

type Row = [string, string, string | null, boolean | null, unknown];
const key = { object: 'fixture:object', component: 'instance:state' };
const initial = {
  tick: 0,
  objects: [key.object],
  components: [[key, { component_type: 'fixture:state', value: { n: 0 } }]],
};
const tick = (
  n: number,
  rows: Row[],
  objects: Array<[string, boolean]> = [],
) => ({
  world: {
    tick: n,
    component_format: 'component-records/1',
    components: rows,
    objects,
  },
});
function expand(t: ReturnType<typeof tick>) {
  const { component_format: _format, components, ...world } = t.world;
  return {
    world: {
      ...world,
      components: components.map(([object, component, , , value]) => [
        { object, component },
        value,
      ]),
      types: components.map(([object, component, type]) => [
        { object, component },
        type,
      ]),
      enabled: components.map(([object, component, , enabled]) => [
        { object, component },
        enabled,
      ]),
    },
  };
}
const compact = new NativeWorldProjection(initial),
  legacy = new NativeWorldProjection(initial);
const rows = [
  tick(1, [
    [
      key.object,
      key.component,
      'fixture:state',
      false,
      { n: -0, text: '中文😀' },
    ],
  ]),
  tick(
    2,
    [['fixture:new', 'instance:state', 'fixture:state', true, { n: 2 }]],
    [['fixture:new', true]],
  ),
  tick(
    3,
    [['fixture:new', 'instance:state', null, null, null]],
    [['fixture:new', false]],
  ),
  tick(4, []),
];
compact.applyRecords(rows);
legacy.apply(rows.map(expand), true);
assert.deepEqual(
  compact.observe([
    key,
    { object: 'fixture:new', component: 'instance:state' },
  ]),
  legacy.observe([key, { object: 'fixture:new', component: 'instance:state' }]),
);
assert.equal(compact.copiedComponents, legacy.copiedComponents);
const observed = compact.observe([key]).components[0]!.component!;
assert.equal(observed.enabled, false);
assert(Object.is((observed.value as { n: number }).n, -0));
(observed.value as { n: number }).n = 999;
(rows[0]!.world.components[0]![4] as { n: number }).n = 888;
assert(
  Object.is(
    (compact.observe([key]).components[0]!.component!.value as { n: number }).n,
    -0,
  ),
);
const good = () =>
  tick(5, [[key.object, key.component, 'fixture:state', true, { n: 5 }]]);
const bad: unknown[] = [];
for (const row of [
  [key.object, key.component, 'fixture:state', { n: 5 }],
  [key.object, key.component, 'fixture:state', true, { n: 5 }, 'extra'],
  [key.object, key.component, null, true, { n: 5 }],
  [key.object, key.component, null, false, null],
  [key.object, key.component, 'fixture:state', null, null],
  [key.object, key.component, 'fixture:state', null, { n: 5 }],
  ['invalid', key.component, 'fixture:state', true, { n: 5 }],
  [key.object, key.component, 'fixture:state', true, { n: Number.NaN }],
])
  bad.push({ world: { ...good().world, components: [row] } });
bad.push({ world: { ...good().world, component_format: 'unknown' } });
bad.push({ world: { ...good().world, types: [] } });
bad.push({ world: { ...good().world, enabled: [] } });
bad.push(expand(good()));
bad.push({
  world: {
    ...good().world,
    components: [good().world.components[0], good().world.components[0]],
  },
});
const before = compact.observe([key]),
  count = compact.copiedComponents;
for (const invalid of bad) {
  assert.throws(() => compact.applyRecords([invalid]), {
    code: 'NATIVE_PROJECTION_INVALID',
  });
  assert.deepEqual(compact.observe([key]), before);
  assert.equal(compact.copiedComponents, count);
}
assert.throws(
  () => compact.applyRecords([bad[7], tick(6, good().world.components)]),
  { code: 'NATIVE_PROJECTION_INVALID' },
);
assert.deepEqual(compact.observe([key]), before);
assert.throws(() => legacy.apply([good()], true), {
  code: 'NATIVE_PROJECTION_INVALID',
});

const base = resolve('artifacts/r10-native-component-records-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const project = join(output, 'project');
createNativeAccessFixture(project);
const binary = resolve('target/debug/game-runtime.exe');
const session = await NativeProjectSession.open(project, binary, {
  observe: true,
});
let wireBytes = 0;
try {
  const receipt = await session.advance(Array.from({ length: 8 }, () => []));
  assert.equal(receipt.protocol, 'native-session/6');
  assert.equal(receipt.failure, null);
  for (const t of receipt.ticks as Array<ReturnType<typeof tick>>) {
    assert.equal(t.world.component_format, 'component-records/1');
    assert.equal(t.world.components.length, 256);
    assert(
      !Object.hasOwn(t.world, 'types') && !Object.hasOwn(t.world, 'enabled'),
    );
    for (const row of t.world.components) {
      assert.equal(row.length, 5);
      assert.equal(row[2], 'fixture:state');
      assert.equal(row[3], true);
      assert.equal((row[4] as { updates: number }).updates, t.world.tick);
    }
  }
  wireBytes = Buffer.byteLength(JSON.stringify(receipt));
  const saved = await session.checkpoint();
  await session.restore(saved);
  assert.deepEqual(await session.checkpoint(), saved);
} finally {
  await session.close();
}
const files = [
  'studio/runtime-host/native-project-session.ts',
  'studio/presentation/native-world-projection.ts',
  'studio/runtime-host/adapters/native-runtime-client.ts',
  'crates/engine-runtime/src/native_session.rs',
  'crates/engine-runtime/src/native_session/wire.rs',
  'scripts/check-r10-native-component-records.ts',
  'docs/testing/R10-NATIVE-COMPONENT-RECORDS-v1.json',
  binary,
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      invalidCases: bad.length,
      representativeReceiptBytes: wireBytes,
      checks: [
        'complete rows',
        'legacy projection equivalence',
        'disabled/negative-zero/Unicode',
        'spawn/remove/empty',
        'atomic malformed and mixed rejection',
        'input/output isolation',
        'real 512/256 eight ticks and restore',
      ],
      hashes: Object.fromEntries(
        files.map((p) => [
          p,
          createHash('sha256').update(readFileSync(p)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log('PASS compact native component records', output);
