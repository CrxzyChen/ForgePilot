import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';

type Key = { object: string; component: string };
type Initial = {
  tick: number;
  objects: string[];
  components: Array<
    [Key, { component_type: string; enabled?: boolean; value: unknown }]
  >;
};
function freeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
function fixture(size: number): Initial {
  const objects = Array.from(
    { length: size },
    (_, i) => `fixture:o${size - i}`,
  );
  return {
    tick: 7,
    objects,
    components: objects.flatMap((object, i) =>
      [0, 1].map(
        (n) =>
          [
            { object, component: `instance:c${n}` },
            {
              component_type: 'fixture:state',
              ...(i % 3 === 0 ? { enabled: false } : {}),
              value: { n: i, nested: [null, -0, '中文😀'], flag: n === 0 },
            },
          ] as Initial['components'][number],
      ),
    ),
  };
}
function incremental(initial: Initial) {
  const p = new NativeWorldProjection({
    tick: initial.tick - 1,
    objects: [],
    components: [],
  });
  p.apply(
    [
      {
        world: {
          tick: initial.tick,
          objects: initial.objects.map((id) => [id, true]),
          components: initial.components.map(([key, value]) => [
            key,
            value.value,
          ]),
          types: initial.components.map(([key, value]) => [
            key,
            value.component_type,
          ]),
          enabled: initial.components.map(([key, value]) => [
            key,
            value.enabled ?? true,
          ]),
        },
      },
    ],
    true,
  );
  return p;
}
const cases = [];
for (const size of [0, 1, 8, 256])
  for (const immutable of [false, true]) {
    const initial = fixture(size);
    if (immutable) freeze(initial);
    const direct = new NativeWorldProjection(initial);
    const delta = incremental(initial);
    assert.deepEqual(direct.objectIds(), delta.objectIds());
    for (const id of initial.objects)
      assert.deepEqual(direct.componentTypes(id), delta.componentTypes(id));
    const keys = initial.components.map(([key]) => key);
    for (let i = 0; i < keys.length; i += 256)
      assert.deepEqual(
        direct.observe(keys.slice(i, i + 256)),
        delta.observe(keys.slice(i, i + 256)),
      );
    assert.equal(direct.copiedComponents, delta.copiedComponents);
    assert.equal(
      direct.reusedImmutableComponents,
      delta.reusedImmutableComponents,
    );
    if (keys.length) {
      const first = keys[0]!;
      const update = [
        {
          world: {
            tick: 8,
            objects: [],
            components: [[first, { n: 999 }]],
            types: [[first, 'fixture:state']],
            enabled: [[first, true]],
          },
        },
      ];
      direct.apply(update, true);
      delta.apply(update, true);
      assert.deepEqual(direct.observe([first]), delta.observe([first]));
      (update[0]!.world.components[0]![1] as { n: number }).n = -1;
      const observation = direct.observe([first]);
      (observation.components[0]!.component!.value as { n: number }).n = -2;
      assert.deepEqual(
        direct.observe([first]).components[0]!.component!.value,
        { n: 999 },
      );
    }
    cases.push({
      size,
      immutable,
      copied: direct.copiedComponents,
      reused: direct.reusedImmutableComponents,
    });
  }
const invalid: unknown[] = [];
const bad = (change: (v: Initial) => void) => {
  const v = fixture(2);
  change(v);
  invalid.push(v);
};
bad((v) => {
  v.objects.push(v.objects[0]!);
});
bad((v) => {
  v.components.push(v.components[0]!);
});
bad((v) => {
  v.components[0]![0].object = 'fixture:missing';
});
bad((v) => {
  v.components[0]![0].component = 'invalid';
});
bad((v) => {
  v.components[0]![1].component_type = 'invalid';
});
bad((v) => {
  (v.components[0]![1] as { enabled: unknown }).enabled = null;
});
bad((v) => {
  v.components[0]![1].value = null;
});
bad((v) => {
  v.components[0]![1].value = undefined;
});
bad((v) => {
  v.components[0]![1].value = { n: Number.NaN };
});
bad((v) => {
  v.components[0]![1].value = { n: Number.MAX_SAFE_INTEGER + 1 };
});
bad((v) => {
  v.components[0]![1].value = { text: 'x'.repeat(65536) };
});
bad((v) => {
  v.components[0]![1].value = { nodes: Array(4096).fill(null) };
});
bad((v) => {
  let value: unknown = 0;
  for (let i = 0; i < 33; i++) value = { child: value };
  v.components[0]![1].value = value;
});
bad((v) => {
  v.components[0]!.push('extra' as never);
});
bad((v) => {
  v.objects = Array(65537).fill('fixture:o');
});
bad((v) => {
  v.components = Array(65537).fill(v.components[0]);
});
for (const tick of [-1, 0.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])
  bad((v) => {
    v.tick = tick;
  });
const oversized = fixture(700);
for (const [, component] of oversized.components)
  component.value = { text: 'x'.repeat(8000) };
invalid.push(oversized);
const clone = globalThis.structuredClone;
let copies = 0;
try {
  globalThis.structuredClone = (value, options) => {
    copies++;
    return clone(value, options);
  };
  for (const initial of invalid)
    assert.throws(() => new NativeWorldProjection(initial as Initial), {
      code: 'NATIVE_PROJECTION_INVALID',
    });
} finally {
  globalThis.structuredClone = clone;
}
assert.equal(
  copies,
  0,
  'late invalid rows and world budget reject before component copies',
);
for (const tick of [0, Number.MAX_SAFE_INTEGER])
  assert.equal(
    new NativeWorldProjection({ tick, objects: [], components: [] }).tick,
    tick,
  );
const validBoundary = fixture(1);
let valueReads = 0;
const captured = fixture(1);
Object.defineProperty(captured.components[0]![1], 'value', {
  get: () => {
    valueReads++;
    return valueReads === 1 ? { n: 1 } : { n: Number.NaN };
  },
});
const capturedProjection = new NativeWorldProjection(captured);
assert.equal(
  valueReads,
  1,
  'validate and retain the same captured component value',
);
assert.deepEqual(
  capturedProjection.observe([captured.components[0]![0]]).components[0]!
    .component!.value,
  { n: 1 },
);
validBoundary.components[0]![1].value = { nodes: Array(4094).fill(null) };
new NativeWorldProjection(validBoundary);
let depth: unknown = 0;
for (let i = 0; i < 32; i++) depth = { child: depth };
validBoundary.components[0]![1].value = depth;
new NativeWorldProjection(validBoundary);
const base = resolve('artifacts/r10-native-projection-init-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const files = [
  'studio/presentation/native-world-projection.ts',
  'scripts/check-r10-native-projection-initialization.ts',
  'docs/testing/R10-NATIVE-PROJECTION-INITIALIZATION-v1.json',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      cases,
      invalidCases: invalid.length,
      invalidCopies: copies,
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
console.log(
  'PASS direct projection initialization equivalence and bounds',
  output,
);
