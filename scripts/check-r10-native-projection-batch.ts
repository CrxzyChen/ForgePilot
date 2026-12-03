import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';

const key = (i: number) => ({
  object: `fixture:o${i}`,
  component: 'instance:state',
});
const projection = new NativeWorldProjection({
  tick: 0,
  objects: Array.from({ length: 512 }, (_, i) => key(i).object),
  components: Array.from({ length: 512 }, (_, i) => [
    key(i),
    {
      component_type: 'fixture:state',
      enabled: true,
      value: { updates: 0, nested: [i] },
    },
  ]),
});
const receipt = (tick: number) => ({
  world: {
    tick,
    objects: [],
    components: Array.from({ length: 256 }, (_, i) => [
      key(i),
      { updates: tick, nested: [i] },
    ]),
    types: Array.from({ length: 256 }, (_, i) => [key(i), 'fixture:state']),
    enabled: Array.from({ length: 256 }, (_, i) => [key(i), true]),
  },
});
const batch = Array.from({ length: 8 }, (_, i) => receipt(i + 1));
const clone = globalThis.structuredClone;
let copies = 0;
try {
  globalThis.structuredClone = (value, options) => {
    copies++;
    return clone(value, options);
  };
  projection.apply(batch, true);
} finally {
  globalThis.structuredClone = clone;
}
assert.equal(
  copies,
  256,
  'Only final surviving changed component values need deep copies',
);
assert.equal(projection.copiedComponents, 512 + 256);
assert.equal(projection.tick, 8);
const before = projection.observe([key(0), key(255), key(511)]);
assert.deepEqual(
  before.components.map((c) => c.component!.value),
  [
    { updates: 8, nested: [0] },
    { updates: 8, nested: [255] },
    { updates: 0, nested: [511] },
  ],
);
// Both the input receipt and returned observation must stay isolated from storage.
(batch[7]!.world.components[0]![1] as { nested: number[] }).nested[0] = 999;
(before.components[0]!.component!.value as { nested: number[] }).nested[0] =
  888;
assert.deepEqual(projection.observe([key(0)]).components[0]!.component!.value, {
  updates: 8,
  nested: [0],
});

const baseline = projection.observe([key(0), key(255)]);
for (const invalid of [Number.NaN, 'x'.repeat(65536)]) {
  const first = receipt(9),
    last = receipt(10);
  (first.world.components[0] as unknown[])[1] = { bad: invalid };
  // The final value is valid: skipping intermediate validation would accept it.
  assert.throws(() => projection.apply([first, last], true), {
    code: 'NATIVE_PROJECTION_INVALID',
  });
  assert.deepEqual(projection.observe([key(0), key(255)]), baseline);
  assert.equal(projection.copiedComponents, 768);
}
const address = { object: 'fixture:temporary', component: 'instance:state' };
projection.apply(
  [
    {
      world: {
        tick: 9,
        objects: [[address.object, true]],
        components: [[address, { n: 1 }]],
        types: [[address, 'fixture:state']],
        enabled: [[address, true]],
      },
    },
    {
      world: {
        tick: 10,
        objects: [[address.object, false]],
        components: [[address, null]],
        types: [[address, null]],
        enabled: [[address, null]],
      },
    },
  ],
  true,
);
assert.equal(
  projection.copiedComponents,
  768,
  'A value removed before publication needs no deep copy',
);
assert.equal(projection.observe([address]).components[0]!.objectExists, false);
const base = resolve('artifacts/r10-native-projection-batch-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      correctness: 'PASS',
      qualification: 'NOT_RUN',
      objects: 512,
      active: 256,
      ticks: 8,
      actualDeepCopies: copies,
      expectedDeepCopies: 256,
      checks: [
        'every intermediate value validated',
        'atomic rejection',
        'receipt and observation isolation',
        'transient spawn/destroy needs no copy',
      ],
      hashes: Object.fromEntries(
        [
          'scripts/check-r10-native-projection-batch.ts',
          'studio/presentation/native-world-projection.ts',
        ].map((path) => [
          path,
          createHash('sha256').update(readFileSync(path)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log(
  'PASS projection batch: 8x256 updates use256 copies; all ticks validated, atomic failure, input/output isolation and transient removal',
  output,
);
