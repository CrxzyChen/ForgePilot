import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeObjectProjection } from '../studio/presentation/native-object-projection.ts';
import { type NativeObjectRecord } from '../studio/contracts/session-data.ts';

function fixture(count: number, hierarchy: boolean) {
  const objects = Array.from({ length: count }, (_, i) => `fixture:o${i}`);
  const metadata: Record<string, NativeObjectRecord> = Object.fromEntries(
    objects.map((id, i) => [
      id,
      {
        local: {
          name: `中文😀 ${i}`,
          parent: hierarchy && i ? objects[i - 1]! : null,
          enabled: true,
          visible: true,
          order: i,
        },
        effective: { enabled: true, visible: true },
        version: 0,
      },
    ]),
  );
  const matrices = Object.fromEntries(
    objects.map((id, i) => [id, [1, 0, 0, 1, i, -0]]),
  );
  return { objects, metadata, matrices };
}
function previous(f: ReturnType<typeof fixture>) {
  const p = new NativeObjectProjection(),
    update = p.begin(),
    members = new Set(f.objects);
  update.stage(
    Object.entries(f.metadata),
    Object.entries(f.matrices),
    (id) => members.has(id),
    members,
  );
  update.publish();
  return p;
}
let cases = 0;
for (const count of [0, 1, 8, 512])
  for (const hierarchy of [false, true]) {
    const f = fixture(count, hierarchy);
    const p = NativeObjectProjection.initial(f.metadata, f.matrices, f.objects),
      expected = previous(f);
    assert.deepEqual(p.records, expected.records);
    assert.deepEqual(p.matrices, expected.matrices);
    assert.deepEqual(p.children, expected.children);
    assert.equal(p.copiedRecords, count);
    assert.equal(p.copiedMatrices, count);
    if (count) {
      const id = f.objects[0]!;
      f.metadata[id]!.local.name = 'changed';
      f.matrices[id]![0] = 999;
      const seen = p.observe(id)!;
      seen.metadata.local.name = 'changed again';
      seen.matrix[0] = 888;
      assert.deepEqual(p.observe(id), expected.observe(id));
      const update = p.begin(),
        reference = expected.begin();
      const next = p.observe(id)!.metadata;
      next.local.name = 'updated';
      next.version++;
      for (const u of [update, reference]) {
        u.stage([[id, next]], [], (key) => f.objects.includes(key), []);
        u.publish();
      }
      assert.deepEqual(p.records, expected.records);
      assert.deepEqual(p.children, expected.children);
    }
    cases++;
  }
const negatives: Array<(f: ReturnType<typeof fixture>) => void> = [
  (f) => {
    delete f.metadata['fixture:o0'];
  },
  (f) => {
    delete f.matrices['fixture:o0'];
  },
  (f) => {
    f.metadata['fixture:extra'] = f.metadata['fixture:o0']!;
  },
  (f) => {
    f.matrices['fixture:extra'] = [1, 0, 0, 1, 0, 0];
  },
  (f) => {
    f.metadata['fixture:o0']!.local.parent = 'fixture:missing';
  },
  (f) => {
    f.metadata['fixture:o0']!.local.parent = 'fixture:o1';
  },
  (f) => {
    f.metadata['fixture:o0']!.local.parent = 'fixture:o0';
  },
  (f) => {
    f.metadata['fixture:o0']!.effective.visible = false;
  },
  (f) => {
    f.metadata['fixture:o0']!.local.enabled = false;
  },
  (f) => {
    f.metadata['fixture:o0']!.local.name = '😀'.repeat(121);
  },
  (f) => {
    f.metadata['fixture:o0']!.version = -1;
  },
  (f) => {
    f.matrices['fixture:o0']![0] = NaN;
  },
  (f) => {
    f.matrices['fixture:o0']!.pop();
  },
  (f) => {
    Object.defineProperty(f.metadata, 'fixture:o0', { enumerable: false });
    f.metadata['fixture:extra'] = f.metadata['fixture:o0']!;
  },
  (f) => {
    Object.defineProperty(f.matrices, 'fixture:o0', { enumerable: false });
    f.matrices['fixture:extra'] = f.matrices['fixture:o0']!;
  },
];
for (const mutate of negatives) {
  const f = fixture(8, true);
  mutate(f);
  assert.throws(() => previous(f), { code: 'NATIVE_PROJECTION_INVALID' });
  assert.throws(
    () => NativeObjectProjection.initial(f.metadata, f.matrices, f.objects),
    { code: 'NATIVE_PROJECTION_INVALID' },
  );
}
const f = fixture(8, true);
for (const node of Object.values(f.metadata)) {
  node.effective.enabled = false;
  node.effective.visible = false;
}
f.metadata['fixture:o0']!.local.enabled = false;
assert.deepEqual(
  NativeObjectProjection.initial(f.metadata, f.matrices, f.objects).records,
  previous(f).records,
);
const tooLarge = fixture(65_537, false);
assert.throws(() => previous(tooLarge), { code: 'NATIVE_PROJECTION_INVALID' });
assert.throws(
  () =>
    NativeObjectProjection.initial(
      tooLarge.metadata,
      tooLarge.matrices,
      tooLarge.objects,
    ),
  { code: 'NATIVE_PROJECTION_INVALID' },
);
const base = resolve('artifacts/r10-native-object-init-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const sources = [
  'studio/presentation/native-object-projection.ts',
  'scripts/check-r10-native-object-initialization.ts',
  'docs/testing/R10-NATIVE-OBJECT-INITIALIZATION-v1.json',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      cases,
      negativeCases: negatives.length,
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
console.log(
  'PASS direct object initialization, staged parity and rejection',
  output,
);
