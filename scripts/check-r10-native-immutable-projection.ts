import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';

const base = resolve('artifacts/r10-native-immutable-projection-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
function freeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
const key = (i: number) => ({
  object: `fixture:o${i}`,
  component: 'instance:state',
});
const initial = freeze({
  tick: 0,
  objects: Array.from({ length: 512 }, (_, i) => key(i).object),
  components: Array.from({ length: 512 }, (_, i) => [
    key(i),
    {
      component_type: 'fixture:state',
      value: { n: i, nested: [i, -0], text: '中文😀' },
    },
  ]),
});
const clone = globalThis.structuredClone;
let copies = 0;
let projection: NativeWorldProjection;
try {
  globalThis.structuredClone = (value, options) => {
    copies++;
    return clone(value, options);
  };
  projection = new NativeWorldProjection(initial);
} finally {
  globalThis.structuredClone = clone;
}
assert.equal(copies, 0);
assert.equal(projection.copiedComponents, 0);
assert.equal(projection.reusedImmutableComponents, 512);
let sibling: NativeWorldProjection;
const descriptor = Object.getOwnPropertyDescriptor;
let inspections = 0;
try {
  Object.getOwnPropertyDescriptor = (object, name) => {
    inspections++;
    return descriptor(object, name);
  };
  sibling = new NativeWorldProjection(initial);
} finally {
  Object.getOwnPropertyDescriptor = descriptor;
}
assert.equal(inspections, 0, 'unchanged immutable values reuse the weak proof');
const read = (p: NativeWorldProjection) =>
  p.observe([key(0)]).components[0]!.component!.value as {
    n: number;
    nested: number[];
  };
read(projection).nested[0] = 999;
assert.equal(read(projection).nested[0], 0);
const receipt = (tick: number, value: unknown) => ({
  world: {
    tick,
    objects: [],
    components: [[key(0), value]],
    types: [[key(0), 'fixture:state']],
    enabled: [[key(0), true]],
  },
});
projection.apply([receipt(1, { n: 1, nested: [1, -0] })], true);
assert.equal(read(projection).n, 1);
assert.equal(read(sibling).n, 0);
assert(Object.is(read(sibling).nested[1], -0));
const shallow = Object.freeze({ n: 2, nested: [2] });
projection.apply([receipt(2, shallow)], true);
shallow.nested[0] = 999;
assert.equal(read(projection).nested[0], 2);

const accessor = Object.freeze({
  get n() {
    return 3;
  },
  nested: Object.freeze([3]),
});
const hidden = Object.freeze(
  Object.defineProperty({ n: 4, nested: [4] }, 'hidden', {
    value: { huge: 'unaccounted' },
  }),
);
const symbol = Object.freeze({
  n: 5,
  nested: Object.freeze([5]),
  [Symbol('hidden')]: Object.freeze({ unused: true }),
});
const extraArray = Object.freeze(
  Object.assign([6], { extra: Object.freeze({ unused: true }) }),
);
const inheritedArray = [7];
Object.setPrototypeOf(
  inheritedArray,
  Object.assign(Object.create(Array.prototype), { hidden: { unused: true } }),
);
Object.freeze(inheritedArray);
for (const value of [accessor, hidden, symbol, extraArray, inheritedArray]) {
  const before: number = projection.copiedComponents;
  projection.apply([receipt(projection.tick + 1, value)], true);
  assert.equal(
    projection.copiedComponents,
    before + 1,
    'non-JSON or mutable graph must copy',
  );
}
const baseline = projection.observe([key(0)]);
const before = [
  projection.copiedComponents,
  projection.reusedImmutableComponents,
];
for (const batch of [
  [
    receipt(projection.tick + 1, freeze({ broken: Number.NaN })),
    receipt(projection.tick + 2, freeze({ n: 9 })),
  ],
  [
    receipt(projection.tick + 1, freeze({ n: 9 })),
    receipt(projection.tick + 8, freeze({ n: 10 })),
  ],
]) {
  assert.throws(() => projection.apply(batch, true), {
    code: 'NATIVE_PROJECTION_INVALID',
  });
  assert.deepEqual(projection.observe([key(0)]), baseline);
  assert.deepEqual(
    [projection.copiedComponents, projection.reusedImmutableComponents],
    before,
  );
}
projection.apply(
  [receipt(projection.tick + 1, freeze({ n: 11, nested: [11] }))],
  true,
);
assert.equal(projection.reusedImmutableComponents, 513);
const project = join(output, 'project');
createNativeAccessFixture(project);
const binary = resolve('target/debug/game-runtime.exe');
const session = await NativeProjectSession.open(project, binary, {
  observe: true,
});
let work;
try {
  assert.equal(session.observationWork!.components, 0);
  assert.equal(session.observationWork!.reusedImmutableComponents, 512);
  await session.advance(Array.from({ length: 8 }, () => []));
  work = session.observationWork;
  assert.equal(work!.components, 256);
  assert.equal(work!.reusedImmutableComponents, 512);
  const checkpoint = await session.checkpoint();
  await session.restore(checkpoint);
  assert.deepEqual(await session.checkpoint(), checkpoint);
  assert.equal(session.observationWork!.components, 512);
  assert.equal(session.observationWork!.reusedImmutableComponents, 0);
} finally {
  await session.close();
}
const files = [
  'studio/presentation/native-world-projection.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/compiler/native-definition-cache.ts',
  'scripts/check-r10-native-immutable-projection.ts',
  'docs/testing/R10-NATIVE-IMMUTABLE-PROJECTION-v1.json',
  binary,
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      initialCopies: copies,
      sessionWorkAfterEightTicks: work,
      checks: [
        'deep immutable reuse',
        'mutable observations remain isolated',
        'independent projections',
        'shallow freeze/accessor/hidden/symbol/extra array/custom prototype fallback',
        'all intermediate values validated',
        'failed batch publishes no counters',
        'real native checkpoint restore',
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
console.log('PASS immutable projection reuse and isolation', output);
