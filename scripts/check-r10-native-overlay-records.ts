import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';
const keys = Array.from({ length: 512 }, (_, i) => ({
  object: `fixture:object-${i}`,
  component: `instance:state-${i}`,
}));
const initial = () => ({
  tick: 0,
  objects: keys.map((k) => k.object),
  components: keys.map((k) => [
    k,
    { component_type: 'fixture:state', enabled: true, value: { updates: 0 } },
  ]),
});
const receipt = (
  tick: number,
  components: unknown[],
  objects: unknown[] = [],
) => ({
  world: { tick, component_format: 'component-records/1', components, objects },
});
const row = (
  i: number,
  value: unknown,
  type: string | null = 'fixture:state',
  enabled: boolean | null = true,
) => [keys[i]!.object, keys[i]!.component, type, enabled, value];
const runs = [];
for (const transfer of [false, true]) {
  const p = new NativeWorldProjection(initial());
  const apply = (rs: unknown[]) =>
    transfer ? p.applyTransferredRecords(rs) : p.applyRecords(rs);
  const batch = Array.from({ length: 8 }, (_, i) =>
    receipt(
      i + 1,
      keys
        .slice(0, 256)
        .map((_, k) => row(k, { updates: i + 1, nested: [-0, '中文😀'] })),
    ),
  );
  apply(batch);
  assert.equal(p.stagedComponents, 256);
  assert.equal(p.tick, 8);
  assert.equal(p.copiedComponents, transfer ? 512 : 768);
  assert.equal(p.transferredComponents, transfer ? 256 : 0);
  const observeAll = () => ({
    tick: p.tick,
    components: [
      ...p.observe(keys.slice(0, 256)).components,
      ...p.observe(keys.slice(256)).components,
    ],
  });
  const before = observeAll();
  for (let i = 0; i < 512; i++)
    assert.equal(
      (before.components[i]!.component!.value as { updates: number }).updates,
      i < 256 ? 8 : 0,
    );
  assert(
    Object.is(
      (before.components[0]!.component!.value as { nested: unknown[] })
        .nested[0],
      -0,
    ),
  );
  if (!transfer) {
    (batch[7]!.world.components[0] as unknown[])[4] = { updates: 999 };
    assert.deepEqual(observeAll(), before);
  }
  for (let badTick = 0; badTick < 8; badTick++) {
    const rs = Array.from({ length: 8 }, (_, i) =>
      receipt(9 + i, [row(0, { updates: i === badTick ? NaN : i + 9 })]),
    );
    assert.throws(() => apply(rs), { code: 'NATIVE_PROJECTION_INVALID' });
    assert.deepEqual(observeAll(), before);
    assert.equal(p.stagedComponents, 256);
  }
  apply([
    receipt(9, [row(0, null, null, null)]),
    receipt(10, [row(0, { updates: 10 }, 'fixture:replacement', false)]),
  ]);
  assert.equal(p.stagedComponents, 257);
  const value = p.observe([keys[0]!]).components[0]!.component!;
  assert.equal(value.component_type, 'fixture:replacement');
  assert.equal(value.enabled, false);
  (value.value as { updates: number }).updates = 999;
  assert.equal(
    (
      p.observe([keys[0]!]).components[0]!.component!.value as {
        updates: number;
      }
    ).updates,
    10,
  );
  apply([receipt(11, [row(0, null, null, null)], [[keys[0]!.object, false]])]);
  assert.equal(p.hasObject(keys[0]!.object), false);
  assert.equal(p.stagedComponents, 257);
  runs.push({ transfer, staged: p.stagedComponents, tick: p.tick });
}
// Repeated overwrites must subtract the previous staged charge before mutation.
// Otherwise a later insertion could evade the 64MiB world budget.
const largeKeys = Array.from({ length: 1130 }, (_, i) => ({
  object: `budget:object-${i}`,
  component: `budget:component-${i}`,
}));
const large = new NativeWorldProjection({
  tick: 0,
  objects: largeKeys.map((k) => k.object),
  components: [],
});
const largeRow = (i: number) => [
  largeKeys[i]!.object,
  largeKeys[i]!.component,
  'budget:state',
  true,
  { payload: 'x'.repeat(10000) },
];
large.applyTransferredRecords(
  Array.from({ length: 8 }, (_, i) =>
    receipt(
      i + 1,
      Array.from({ length: 1110 }, (_, k) => largeRow(k)),
    ),
  ),
);
assert.equal(large.stagedComponents, 1110);
assert.equal(large.tick, 8);
assert.throws(
  () =>
    large.applyTransferredRecords([
      receipt(
        9,
        Array.from({ length: 20 }, (_, k) => largeRow(k + 1110)),
      ),
    ]),
  { code: 'NATIVE_PROJECTION_INVALID' },
);
assert.equal(large.tick, 8);
assert.equal(large.stagedComponents, 1110);
assert.equal(large.observe([largeKeys[1110]!]).components[0]!.component, null);
const base = resolve('artifacts/r10-native-overlay-records-v1');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const files = [
  'studio/presentation/native-world-projection.ts',
  'scripts/check-r10-native-overlay-records.ts',
  'docs/testing/R10-NATIVE-OVERLAY-RECORDS-v1.json',
];
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      runs,
      hashes: Object.fromEntries(
        files.map((f) => [
          f,
          createHash('sha256').update(readFileSync(f)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log('PASS overlay reuse and atomic rejection', out);
