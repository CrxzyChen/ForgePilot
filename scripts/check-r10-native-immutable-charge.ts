import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { chargePreparedNativeComponentValue as charge, chargeNativeComponentValue as publicCharge, nativeComponentChargeWork as work } from '../studio/resource-validation/native-component-value.ts';

const freeze = (value: unknown): unknown => {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
};
const values = Array.from({ length: 512 }, (_, i) =>
  freeze({
    value: i,
    updates: 0,
    sample: { x: 1, y: 2, z: 3 },
    label: '中文🙂',
    enabled: true,
  }),
);
const first = values.map((v) => charge(v));
const baseline = work();
for (let pass = 0; pass < 8; pass++)
  assert.deepEqual(
    values.map((v) => charge(v)),
    first,
  );
const repeated = work();
assert.equal(repeated.valueNodeVisits, baseline.valueNodeVisits);
assert.equal(repeated.immutableHits - baseline.immutableHits, 4096);
const publicBefore = work();
assert.deepEqual(
  values.map((v) => publicCharge(v)),
  first,
);
assert.equal(work().immutableHits, publicBefore.immutableHits);
assert.equal(
  work().valueNodeVisits - publicBefore.valueNodeVisits,
  baseline.valueNodeVisits,
);
const fresh = freeze({
  value: 0,
  updates: 0,
  sample: { x: 1, y: 2, z: 3 },
  label: '中文🙂',
  enabled: true,
});
assert.equal(charge(fresh), first[0]);
assert.ok(work().valueNodeVisits > repeated.valueNodeVisits);

function uncached(value: unknown, owned = false) {
  const validate = owned ? (v: unknown) => publicCharge(v, true) : charge;
  const before = work();
  validate(value);
  const middle = work();
  validate(value);
  const after = work();
  assert.equal(after.immutableHits, before.immutableHits);
  assert.ok(middle.valueNodeVisits > before.valueNodeVisits);
  assert.ok(after.valueNodeVisits > middle.valueNodeVisits);
}
uncached({ a: 1 });
uncached(Object.freeze({ nested: { a: 1 } }));
uncached(values[0], true);
const mutable = { a: 1 };
publicCharge(mutable, true);
mutable.a = Infinity;
assert.throws(() => publicCharge(mutable, true), {
  code: 'NATIVE_PROJECTION_INVALID',
});
let getterCalls = 0;
const accessor = Object.freeze({
  get a() {
    getterCalls++;
    return 1;
  },
});
uncached(accessor);
assert.equal(getterCalls, 2);
uncached(
  Object.freeze(Object.defineProperty({ a: 1 }, 'hidden', { value: { a: 2 } })),
);
uncached(Object.freeze({ a: 1, [Symbol('hidden')]: { a: 2 } }));
const unusual = [1] as number[] & { extra?: number };
unusual.extra = 2;
uncached(Object.freeze(unusual));
const validArray = freeze([1, { a: 'value' }]);
const arrayCharge = charge(validArray);
const arrayBefore = work();
assert.equal(charge(validArray), arrayCharge);
assert.equal(work().immutableHits, arrayBefore.immutableHits + 1);

let deep: unknown = 1;
for (let i = 0; i < 34; i++) deep = { a: deep };
for (const value of [
  freeze({ a: Infinity }),
  freeze({ a: NaN }),
  freeze({ a: Number.MAX_SAFE_INTEGER + 1 }),
  freeze({ a: 'x'.repeat(12000) }),
  freeze(deep),
  freeze(Array.from({ length: 4097 }, () => null)),
]) {
  const before = work();
  for (let i = 0; i < 2; i++)
    assert.throws(() => charge(value), { code: 'NATIVE_PROJECTION_INVALID' });
  assert.equal(work().immutableHits, before.immutableHits);
}
// Existing key snapshot/getter behavior must remain intact for public input.
const changing: Record<string, unknown> = {};
Object.defineProperty(changing, 'a', {
  enumerable: true,
  get() {
    delete changing.b;
    return 1;
  },
});
changing.b = 2;
assert.throws(() => charge(changing), { code: 'NATIVE_PROJECTION_INVALID' });
const sources = [
  'scripts/check-r10-native-immutable-charge.ts',
  'docs/testing/R10-NATIVE-IMMUTABLE-CHARGE-v1.json',
  'studio/resource-validation/native-component-value.ts',
  'studio/resource-validation/native-immutable-data.ts',
  'studio/presentation/native-world-projection.ts',
];
const base = resolve('artifacts/r10-native-immutable-charge-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const project = join(output, 'project');
createNativeAccessFixture(project);
const binary = resolve('target/debug/game-runtime.exe');
const open = () =>
  NativeProjectSession.open(project, binary, {
    observe: true,
    componentObservation: 'presentation-components/1',
  });
const cold = await open();
await cold.close();
const beforeReopen = work();
const warm = await open();
assert.equal(warm.tick, 0);
await warm.close();
const afterReopen = work();
assert.equal(afterReopen.immutableHits - beforeReopen.immutableHits, 512);
assert.equal(afterReopen.valueNodeVisits - beforeReopen.valueNodeVisits, 0);
sources.push(
  binary,
  'studio/runtime-host/native-project-session.ts',
  'studio/compiler/native-project-loader.ts',
  'studio/compiler/native-definition-cache.ts',
  'scripts/r10/native-access-fixture.ts',
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      baseline,
      repeated,
      warmNodeVisits: repeated.valueNodeVisits - baseline.valueNodeVisits,
      warmCacheHits: repeated.immutableHits - baseline.immutableHits,
      beforeReopen,
      afterReopen,
      hashes: Object.fromEntries(
        sources.map((p) => [
          p,
          createHash('sha256').update(readFileSync(p)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log('PASS immutable component charge:', output);
