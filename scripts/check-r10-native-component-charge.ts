import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';

const parent = resolve('artifacts/r10-native-component-charge-v1');
mkdirSync(parent, { recursive: true });
const output = mkdtempSync(join(parent, 'run-'));
const files = [
  'scripts/check-r10-native-component-charge.ts',
  'docs/testing/R10-NATIVE-COMPONENT-CHARGE-v1.json',
  'studio/presentation/native-world-projection.ts',
  'studio/resource-validation/native-component-value.ts',
  'studio/resource-validation/native-immutable-data.ts',
];
const hashes = () =>
  Object.fromEntries(
    files.map((path) => [
      path,
      createHash('sha256').update(readFileSync(path)).digest('hex'),
    ]),
  );
const before = hashes();
const records: Record<string, unknown>[] = [];
const key = (i: number) => ({
  object: `fixture:o${i}`,
  component: 'instance:state',
});
const value = (i: number, tick: number) => ({
  updates: tick,
  sample: { x: i, y: 2, z: 3 },
  label: '中文🙂',
  enabled: true,
});
const checkpoint = (values: unknown[]) => ({
  tick: 0,
  objects: values.map((_, i) => key(i).object),
  components: values.map((v, i) => [
    key(i),
    { component_type: 'fixture:state', enabled: true, value: v },
  ]),
});
const receipt = (tick: number) => ({
  world: {
    tick,
    component_format: 'component-records/1',
    objects: [],
    components: Array.from({ length: 256 }, (_, i) => [
      key(i).object,
      key(i).component,
      'fixture:state',
      true,
      value(i, tick),
    ]),
  },
});
function instrument<T>(values: unknown[], run: () => T) {
  const tracked = new WeakSet<object>();
  function visit(v: unknown) {
    if (v && typeof v === 'object') {
      tracked.add(v);
      for (const child of Object.values(v)) visit(child);
    }
  }
  values.forEach(visit);
  const original = Object.keys;
  let arrays = 0;
  try {
    Object.keys = ((v: object) => {
      if (tracked.has(v)) arrays++;
      return original(v);
    }) as typeof Object.keys;
    return { value: run(), arrays };
  } finally {
    Object.keys = original;
  }
}
function main() {
  const publicValues = Array.from({ length: 512 }, (_, i) => value(i, 0));
  const ownedValues = structuredClone(publicValues);
  const publicInit = instrument(publicValues, () =>
    NativeWorldProjection.fromCheckpoint(checkpoint(publicValues)),
  );
  const ownedInit = instrument(ownedValues, () =>
    NativeWorldProjection.fromTransferredCheckpoint(checkpoint(ownedValues)),
  );
  const publicBatch = Array.from({ length: 8 }, (_, i) => receipt(i + 1));
  const ownedBatch = structuredClone(publicBatch);
  const publicApply = instrument(publicBatch, () =>
    publicInit.value.applyRecords(publicBatch, false),
  );
  const ownedApply = instrument(ownedBatch, () =>
    ownedInit.value.applyTransferredRecords(ownedBatch, false),
  );
  records.push({
    publicInit: publicInit.arrays,
    ownedInit: ownedInit.arrays,
    publicApply: publicApply.arrays,
    ownedApply: ownedApply.arrays,
  });
  const requests = Array.from({ length: 128 }, (_, i) => key(i));
  for (let start = 0; start < 512; start += 128) {
    const page = Array.from({ length: 128 }, (_, i) => key(start + i));
    assert.deepEqual(
      ownedInit.value.observe(page),
      publicInit.value.observe(page),
    );
  }
  const observed = ownedInit.value.observe([key(0)]);
  (
    observed.components[0]!.component!.value as { sample: { x: number } }
  ).sample.x = 999;
  assert.equal(
    (
      ownedInit.value.observe([key(0)]).components[0]!.component!.value as {
        sample: { x: number };
      }
    ).sample.x,
    0,
  );
  const baseline = ownedInit.value.observe(requests);
  const count = ownedInit.value.transferredComponents;
  const bad = receipt(10);
  (bad.world.components[255]! as unknown[])[4] = { value: Number.NaN };
  assert.throws(
    () => ownedInit.value.applyTransferredRecords([receipt(9), bad], false),
    { code: 'NATIVE_PROJECTION_INVALID' },
  );
  assert.deepEqual(ownedInit.value.observe(requests), baseline);
  assert.equal(ownedInit.value.transferredComponents, count);
  function nested(depth: number): unknown {
    let v: unknown = true;
    for (let i = 0; i < depth; i++) v = { child: v };
    return v;
  }
  const cases: [string, unknown, boolean][] = [
    ['safe number', Number.MAX_SAFE_INTEGER, true],
    ['unsafe number', Number.MAX_SAFE_INTEGER + 1, false],
    ['nan', NaN, false],
    ['infinity', Infinity, false],
    ['depth32', nested(32), true],
    ['depth33', nested(33), false],
    ['nodes4096', Array(4095).fill(true), true],
    ['nodes4097', Array(4096).fill(true), false],
    ['bytes65534', 'x'.repeat(10922), true],
    ['bytes65540', 'x'.repeat(10923), false],
    ['utf8 within', '中'.repeat(3640), true],
    ['utf8 exceeds', '中'.repeat(3641), false],
    [
      'own proto',
      JSON.parse('{"__proto__":{"data":3},"constructor":"ordinary"}'),
      true,
    ],
    ['date rejected', new Date(0), false],
  ];
  for (const [name, v, expected] of cases) {
    const outcomes = [false, true].map((owned) => {
      try {
        const snapshot = checkpoint([structuredClone(v)]);
        const projection = owned
          ? NativeWorldProjection.fromTransferredCheckpoint(snapshot)
          : NativeWorldProjection.fromCheckpoint(snapshot);
        return { accepted: true, observed: projection.observe([key(0)]) };
      } catch (error) {
        assert.equal(
          (error as { code: string }).code,
          'NATIVE_PROJECTION_INVALID',
        );
        return { accepted: false };
      }
    });
    assert.equal(outcomes[0]!.accepted, expected, name);
    assert.deepEqual(outcomes[1], outcomes[0], name);
    records.push({ case: name, accepted: expected });
  }
  for (const owned of [false, true]) {
    const snapshot = checkpoint(Array(17).fill('x'.repeat(10922)));
    const projection = owned
      ? NativeWorldProjection.fromTransferredCheckpoint(snapshot)
      : NativeWorldProjection.fromCheckpoint(snapshot);
    assert.equal(
      projection.observe(Array.from({ length: 16 }, (_, i) => key(i)))
        .components.length,
      16,
    );
    assert.throws(
      () => projection.observe(Array.from({ length: 17 }, (_, i) => key(i))),
      { code: 'NATIVE_PROJECTION_INVALID' },
    );
  }
  Object.defineProperty(Object.prototype, 'r10ChargeInherited', {
    value: Number.NaN,
    enumerable: true,
    configurable: true,
  });
  try {
    const owned = NativeWorldProjection.fromTransferredCheckpoint(
      checkpoint([{ a: 1 }]),
    );
    assert.deepEqual(owned.observe([key(0)]).components[0]!.component!.value, {
      a: 1,
    });
  } finally {
    Reflect.deleteProperty(Object.prototype, 'r10ChargeInherited');
  }
  const callerValue: Record<string, unknown> = {};
  Object.defineProperty(callerValue, 'first', {
    enumerable: true,
    get() {
      Reflect.deleteProperty(callerValue, 'later');
      return 1;
    },
  });
  callerValue.later = 2;
  assert.throws(
    () => NativeWorldProjection.fromCheckpoint(checkpoint([callerValue])),
    { code: 'NATIVE_PROJECTION_INVALID' },
    'Public key snapshots must still validate a field removed by a getter',
  );
  assert.equal(publicInit.arrays, 1024);
  assert.equal(publicApply.arrays, 4096);
  assert.equal(
    ownedInit.arrays,
    0,
    'Owned initialization must not materialize value key arrays',
  );
  assert.equal(
    ownedApply.arrays,
    0,
    'Owned ticks must not materialize value key arrays',
  );
}
try {
  main();
  assert.deepEqual(hashes(), before);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        records,
        hashes: before,
        hashesVerified: true,
      },
      null,
      2,
    ),
  );
  console.log('PASS native component charge:', output);
} catch (error) {
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'FAIL',
        qualification: 'NOT_RUN',
        records,
        error: String(error),
        hashes: before,
      },
      null,
      2,
    ),
  );
  console.error(output);
  throw error;
}
