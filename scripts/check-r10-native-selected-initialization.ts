import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';

const objects = Array.from({ length: 512 }, (_, i) => `fixture:object-${i}`);
const components = objects.map(
  (object) =>
    [
      { object, component: 'instance:custom' },
      { component_type: 'fixture:state', value: { n: 1 } },
    ] as const,
);
const selected = ['core:transform2d', 'render:shape2d', 'render:unknown'].map(
  (type, i) =>
    [
      { object: objects[i]!, component: 'instance:presentation' },
      { component_type: type, value: { n: 2 } },
    ] as const,
);
const initial = { tick: 0, objects, components: [...components, ...selected] };
const full = new NativeWorldProjection(initial);
const presentation = new NativeWorldProjection(initial, undefined, true);
const restored = NativeWorldProjection.fromTransferredCheckpoint(
  structuredClone(initial),
  true,
);
assert.deepEqual(full.initializationWork, {
  validatedComponents: 515,
  createdComponentRecords: 515,
});
for (const world of [presentation, restored]) {
  assert.deepEqual(world.initializationWork, {
    validatedComponents: 515,
    createdComponentRecords: 3,
  });
  assert.deepEqual(world.objectIds(), objects);
  assert.equal(world.residency.residentComponents, 3);
  assert.deepEqual(
    world.observe(selected.map(([key]) => key)),
    full.observe(selected.map(([key]) => key)),
  );
}
assert.equal(full.copiedComponents, 515);
assert.equal(presentation.copiedComponents, 3);
assert.equal(restored.copiedComponents, 0);
assert.equal(restored.transferredComponents, 3);
const value = presentation.observe([selected[0]![0]]).components[0]!.component!
  .value as { n: number };
value.n = 100;
assert.deepEqual(
  presentation.observe([selected[0]![0]]).components[0]!.component!.value,
  { n: 2 },
);
assert.equal(
  presentation.componentTypes(objects[2]!)[0]!.type,
  'render:unknown',
);
const invalid = [
  { ...initial, components: [...initial.components, components[0]] },
  {
    ...initial,
    components: [
      ...initial.components,
      [
        { object: objects[0], component: 'instance:bad' },
        { component_type: 'invalid', value: 1 },
      ],
    ],
  },
  {
    ...initial,
    components: [
      ...initial.components,
      [
        { object: 'fixture:missing', component: 'instance:bad' },
        { component_type: 'fixture:state', value: 1 },
      ],
    ],
  },
  {
    ...initial,
    components: [
      ...initial.components,
      [
        { object: objects[0], component: 'instance:bad' },
        { component_type: 'fixture:state', value: { n: Infinity } },
      ],
    ],
  },
  {
    ...initial,
    components: [
      ...initial.components,
      ...Array.from({ length: 1500 }, (_, i) => [
        { object: objects[0], component: `instance:large-${i}` },
        { component_type: 'fixture:state', value: { text: 'x'.repeat(8000) } },
      ]),
    ],
  },
];
const clone = globalThis.structuredClone;
let copies = 0;
try {
  globalThis.structuredClone = ((...args: Parameters<typeof clone>) => {
    copies++;
    return clone(...args);
  }) as typeof clone;
  for (const state of invalid)
    assert.throws(() => new NativeWorldProjection(state, undefined, true), {
      code: 'NATIVE_PROJECTION_INVALID',
    });
  assert.equal(copies, 0);
} finally {
  globalThis.structuredClone = clone;
}
const base = resolve('artifacts/r10-native-selected-initialization-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const sources = [
  'docs/testing/R10-NATIVE-SELECTED-INITIALIZATION-v1.json',
  'scripts/check-r10-native-selected-initialization.ts',
  'studio/presentation/native-world-projection.ts',
  'studio/resource-validation/native-component-value.ts',
  'studio/resource-validation/native-immutable-data.ts',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      full: full.initializationWork,
      presentation: presentation.initializationWork,
      rejectedBeforeCopies: invalid.length,
      hashes: Object.fromEntries(
        sources.map((path) => [
          path,
          createHash('sha256').update(readFileSync(path)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log('PASS native selected initialization:', output);
