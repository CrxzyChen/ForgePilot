import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeObjectProjection } from '../studio/presentation/native-object-projection.ts';

const object = 'fixture:object';
const make = () => ({
  local: {
    name: '中文😀',
    parent: null as string | null,
    enabled: true,
    visible: true,
    order: -0,
  },
  effective: { enabled: true, visible: true },
  version: -0,
});
const load = (value: unknown) =>
  NativeObjectProjection.initial(
    { [object]: value },
    { [object]: [1, 0, 0, 1, 0, 0] },
    [object],
  );
for (const name of ['a', '😀'.repeat(120), '中'.repeat(120)]) {
  const source = make();
  source.local.name = name;
  const expected = structuredClone(source),
    p = load(source);
  assert.deepEqual(p.observe(object)?.metadata, expected);
  assert(Object.is(p.observe(object)?.metadata!.version, -0));
  source.local.name = 'mutated';
  source.effective.enabled = false;
  const observed = p.observe(object)!;
  observed.metadata.local.name = 'observer mutation';
  assert.deepEqual(p.observe(object)?.metadata, expected);
}
const nullPrototype = make();
Object.setPrototypeOf(nullPrototype, null);
Object.setPrototypeOf(nullPrototype.local, null);
Object.setPrototypeOf(nullPrototype.effective, null);
assert.deepEqual(
  load(nullPrototype).observe(object)?.metadata,
  structuredClone(nullPrototype),
);
const invalid: unknown[] = [];
for (const [group, field, values] of [
  ['local', 'name', ['', '😀'.repeat(121), 0, null]],
  ['local', 'parent', ['invalid', false, 0]],
  ['local', 'enabled', [null, 1, 'true']],
  ['local', 'visible', [null, 1, 'true']],
  [
    'local',
    'order',
    [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '0'],
  ],
  ['effective', 'enabled', [null, 1, 'true']],
  ['effective', 'visible', [null, 1, 'true']],
] as const)
  for (const value of values) {
    const v = make();
    (v[group] as Record<string, unknown>)[field] = value;
    invalid.push(v);
  }
for (const value of [
  -1,
  0.5,
  NaN,
  Infinity,
  Number.MAX_SAFE_INTEGER + 1,
  '0',
  null,
]) {
  const v = make();
  Object.assign(v, { version: value });
  invalid.push(v);
}
for (const group of ['root', 'local', 'effective'] as const) {
  const v = make(),
    target = group === 'root' ? v : v[group];
  Object.assign(target, { extra: 1 });
  invalid.push(v);
  const missing = make(),
    targetMissing = group === 'root' ? missing : missing[group];
  Reflect.deleteProperty(targetMissing, Object.keys(targetMissing)[0]!);
  invalid.push(missing);
  const prototype = make();
  Object.setPrototypeOf(group === 'root' ? prototype : prototype[group], {
    unexpected: true,
  });
  invalid.push(prototype);
}
for (const v of invalid) {
  assert.throws(() => load(v), { code: 'NATIVE_PROJECTION_INVALID' });
  const p = load(make()),
    before = p.observe(object),
    update = p.begin();
  assert.throws(() => update.stage([[object, v]], [], () => true, []), {
    code: 'NATIVE_PROJECTION_INVALID',
  });
  assert.deepEqual(p.observe(object), before);
}
// Input accessors are evaluated once; the stored plain data is exactly what was validated.
const reads: Record<string, number> = {};
const source = make();
for (const [group, target] of [
  ['local', source.local],
  ['effective', source.effective],
  ['root', source],
] as const) {
  for (const field of Object.keys(target)) {
    const original = Reflect.get(target, field),
      key = `${group}.${field}`;
    Object.defineProperty(target, field, {
      enumerable: true,
      configurable: true,
      get() {
        reads[key] = (reads[key] ?? 0) + 1;
        return reads[key] === 1 ? original : undefined;
      },
    });
  }
}
assert.deepEqual(load(source).observe(object)?.metadata, make());
assert(Object.values(reads).every((n) => n === 1));
assert.equal(Object.keys(load(make()).records.get(object)!).length, 8);
assert(
  Object.values(load(make()).records.get(object)!).every(
    (v) => v === null || typeof v !== 'object',
  ),
);
// Enumerable inherited fields must not affect the own-field shape check.
Object.defineProperty(Object.prototype, '__native_metadata_inherited_test__', {
  value: true,
  enumerable: true,
  configurable: true,
});
try {
  assert.deepEqual(load(make()).observe(object)?.metadata, make());
} finally {
  Reflect.deleteProperty(
    Object.prototype,
    '__native_metadata_inherited_test__',
  );
}
const surplus = make();
for (let i = 0; i < 10000; i++) Reflect.set(surplus.local, `extra${i}`, i);
assert.throws(() => load(surplus), { code: 'NATIVE_PROJECTION_INVALID' });
const base = resolve('artifacts/r10-native-metadata-copy-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const files = [
  'scripts/check-r10-native-metadata-copy.ts',
  'studio/presentation/native-object-projection.ts',
  'docs/testing/R10-NATIVE-METADATA-COPY-v1.json',
  'docs/testing/R10-NATIVE-METADATA-STORAGE-v1.json',
  'docs/testing/R10-NATIVE-METADATA-KEY-SCAN-v1.json',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      negativeCases: invalid.length,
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
  'PASS fixed-schema metadata copy, field bounds, isolation and single reads',
  output,
);
