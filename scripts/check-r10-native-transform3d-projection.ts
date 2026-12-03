import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';

const paths = [
  'scripts/check-r10-native-transform3d-projection.ts',
  'studio/presentation/native-world-projection.ts',
  'studio/presentation/native-transform3d-projection.ts',
  'studio/presentation/native-object-projection.ts',
  'docs/testing/R10-NATIVE-TRANSFORM3D-PROJECTION-v1.json',
];
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const hashes = Object.fromEntries(paths.map((p) => [p, hash(p)]));
const ids = ['fixture:root', 'fixture:child', 'fixture:leaf', 'fixture:static'];
const affine = (z: number) => [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, z];
const metadata = Object.fromEntries(
  ids.map((id, i) => [
    id,
    {
      local: {
        name: id,
        parent: i === 1 ? ids[0] : i === 2 ? ids[1] : null,
        enabled: true,
        visible: true,
        order: i,
      },
      effective: { enabled: true, visible: true },
      version: 0,
    },
  ]),
);
const matrices2d = Object.fromEntries(
  ids.map((id) => [id, [1, 0, 0, 1, 0, 0]]),
);
const matrices3d = Object.fromEntries(ids.map((id, i) => [id, affine(i)]));
function initial(spatial = true) {
  const world = new NativeWorldProjection({
    tick: 0,
    objects: ids,
    components: [],
  });
  world.installObjectState(
    metadata,
    matrices2d,
    spatial ? matrices3d : undefined,
  );
  return world;
}
function delta(tick: number, transforms: unknown[] = []) {
  return {
    world: {
      tick,
      objects: [] as unknown[],
      components: [] as unknown[],
      types: [] as unknown[],
      object_metadata: [] as unknown[],
      transforms2d: [] as unknown[],
      transform_computations: 0,
      transforms3d: transforms,
      transform3d_computations: transforms.length,
    },
  };
}
const world = initial();
const updates = ids.slice(0, 3).map((id, i) => [id, affine(i + 20)]);
const changed = world.apply([delta(1, updates)]);
assert.deepEqual(changed.objectStates, ids.slice(0, 3));
assert.equal(world.presentationCopies.matrices3d, 7);
assert.deepEqual(world.objectPresentation(ids[3]!)!.matrix3d, affine(3));
const read = world.objectPresentation(ids[2]!)!;
read.matrix3d![11] = 999;
assert.deepEqual(world.objectPresentation(ids[2]!)!.matrix3d, affine(22));
world.apply([delta(2)]);
assert.equal(world.presentationCopies.matrices3d, 7);
const before = ids.map((id) => world.objectPresentation(id));
const copies = world.presentationCopies;
const sparse: number[] = [];
sparse.length = 12; // Deliberately malformed sparse matrix.
const negatives: unknown[][] = [
  [[ids[0], affine(0).slice(1)]],
  [[ids[0], sparse]],
  [[ids[0], [NaN, ...affine(0).slice(1)]]],
  [
    [ids[0], affine(0)],
    [ids[0], affine(1)],
  ],
  [['fixture:missing', affine(0)]],
  [[ids[0], null]],
];
for (const invalid of negatives) {
  const staged = delta(3, [[ids[0], affine(90)]]);
  const key = { object: ids[0], component: 'instance:counter' };
  staged.world.components = [[key, { n: 1 }]];
  staged.world.types = [[key, 'fixture:counter']];
  const renamed = structuredClone(metadata[ids[0]!]!);
  renamed.local.name = 'changed';
  renamed.version++;
  staged.world.object_metadata = [[ids[0], renamed]];
  assert.throws(() => world.apply([staged, delta(4, invalid)]), {
    code: 'NATIVE_PROJECTION_INVALID',
  });
  assert.deepEqual(
    ids.map((id) => world.objectPresentation(id)),
    before,
  );
  assert.deepEqual(world.presentationCopies, copies);
  assert.equal(world.tick, 2);
  assert.equal(world.observe([key]).components[0]!.component, null);
}
assert.throws(() => initial(false).apply([delta(1)]), {
  code: 'NATIVE_PROJECTION_INVALID',
});
const missing = new NativeWorldProjection({
  tick: 0,
  objects: ids,
  components: [],
});
assert.throws(() => missing.installObjectState(metadata, matrices2d, {}), {
  code: 'NATIVE_PROJECTION_INVALID',
});
assert.equal(missing.hasObjectState, false);
missing.installObjectState(metadata, matrices2d, matrices3d);
const remove = delta(3, [[ids[2], null]]);
remove.world.objects = [[ids[2], false]];
remove.world.object_metadata = [[ids[2], null]];
remove.world.transforms2d = [[ids[2], null]];
world.apply([remove]);
assert.equal(world.objectPresentation(ids[2]!), null);
assert(!world.hasObject(ids[2]!));
for (const path of paths) assert.equal(hash(path), hashes[path]);
const base = resolve('artifacts/r10-native-transform3d-projection-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      hashes,
      hashesVerified: true,
      negativeCases: negatives.length,
      copiesBeforeDelete: copies,
      assertions: [
        'incremental dirty IDs',
        'static/no-op reuse',
        'observation isolation',
        'late batch rejection atomicity',
        'wrong model rejection',
        'initial publication atomicity',
        'deleted matrix removal',
      ],
    },
    null,
    2,
  ),
);
console.log('PASS 3D observation projection', output);
