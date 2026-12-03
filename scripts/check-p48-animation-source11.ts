import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { migrateAnimationSourceTo11 } from '../studio/animation/animation-migrate.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { animationSkinPalette, skinAnimationPositions } from '../studio/animation/animation-skinning.ts';
import { sampleAnimationClip } from '../studio/animation/animation-sampler.ts';
import { animationIdentity } from '../studio/engine-math/animation-math.ts';
import { animationQueries } from '../studio/commands/domains/animation-queries.ts';
import type { AnimationVector3 } from '../studio/contracts/animation-bindings.ts';

const text = readFileSync(
  'tests/fixtures/animation/deformation-strip.animation.json',
  'utf8',
);
const old = parseAnimationSource(text);
const migrated = migrateAnimationSourceTo11(text);
assert.equal(migrated.schemaVersion, '1.1.0');
assert.ok(migrated.skins.every((skin) => skin.bindingMode === 'rest-pose'));
assert.deepEqual(
  migrateAnimationSourceTo11(JSON.stringify(migrated)),
  migrated,
);
assert.equal(parseAnimationSource(text).schemaVersion, '1.0.0');
for (let tick = 0; tick <= 120; tick++) {
  const a = sampleAnimationClip(old, old.clips[0].id, tick, 60);
  const b = sampleAnimationClip(migrated, migrated.clips[0].id, tick, 60);
  assert.deepEqual(a, b);
  assert.deepEqual(
    animationSkinPalette(
      old,
      old.skins[0].id,
      new Map(a.poses.map((entry) => [entry.id, entry.pose])),
    ),
    animationSkinPalette(
      migrated,
      migrated.skins[0].id,
      new Map(b.poses.map((entry) => [entry.id, entry.pose])),
    ),
  );
}
const inverse = animationIdentity();
inverse[12] = -1;
const direct = {
  schemaVersion: '1.1.0',
  animationId: 'animation:direct',
  ticksPerSecond: 60,
  nodes: [],
  clips: [],
  skeletons: [
    {
      id: 'skeleton:test',
      bones: [
        {
          id: 'bone:root',
          parentId: null,
          pose: {
            translation: [2, 0, 0],
            rotation: [0, 0, 0, 1],
            scale: [1, 1, 1],
          },
        },
      ],
    },
  ],
  skins: [
    {
      id: 'skin:test',
      bindingMode: 'mesh-to-joint',
      skeletonId: 'skeleton:test',
      meshResourceId: 'model:test',
      meshPartId: 'part:test',
      bindMatrix: animationIdentity(),
      bindings: [{ boneId: 'bone:root', inverseBindMatrix: inverse }],
      vertices: [
        {
          vertexId: 'vertex:test',
          influences: [{ boneId: 'bone:root', weight: 1 }],
        },
      ],
    },
  ],
};
const source = parseAnimationSource(JSON.stringify(direct));
const vertices = new Map<string, AnimationVector3>([
  ['vertex:test', [3, 0, 0]],
]);
assert.deepEqual(
  skinAnimationPositions(source, 'skin:test', vertices).get('vertex:test'),
  [4, 0, 0],
);
const poses = new Map([
  [
    'bone:root',
    {
      ...source.skeletons[0].bones[0].pose,
      translation: [5, 0, 0] as AnimationVector3,
    },
  ],
]);
assert.deepEqual(
  skinAnimationPositions(source, 'skin:test', vertices, poses).get(
    'vertex:test',
  ),
  [7, 0, 0],
);
// Mesh output-space transform is inverted once, never postmultiplied into glTF inverse binds.
const offset = structuredClone(direct);
offset.skins[0].bindMatrix[12] = 10;
assert.deepEqual(
  skinAnimationPositions(
    parseAnimationSource(JSON.stringify(offset)),
    'skin:test',
    vertices,
  ).get('vertex:test'),
  [-6, 0, 0],
);
assert.deepEqual(parseAnimationSource(JSON.stringify(source)), source);
assert.throws(() =>
  parseAnimationSource(JSON.stringify({ ...direct, schemaVersion: '1.0.0' })),
);
assert.throws(() =>
  parseAnimationSource(JSON.stringify({ ...direct, schemaVersion: '2.0.0' })),
);
const missing = structuredClone(direct) as { skins: Record<string, unknown>[] };
delete missing.skins[0].bindingMode;
assert.throws(() => parseAnimationSource(JSON.stringify(missing)));
const rest = structuredClone(direct);
rest.skins[0].bindingMode = 'rest-pose';
assert.throws(() => parseAnimationSource(JSON.stringify(rest)));
const discovery = animationQueries.execute(
  'animation.describe',
  {},
  {
    read: () => {
      throw new Error('No IO');
    },
  },
) as { sourceSchemas: Record<string, unknown> };
assert.deepEqual(Object.keys(discovery.sourceSchemas), [
  '1.0.0',
  '1.1.0',
  '1.2.0',
  '1.3.0',
]);
for (const schemaVersion of ['1.2.0', '1.3.0'])
  assert.throws(
    () =>
      migrateAnimationSourceTo11(
        JSON.stringify({
          ...migrated,
          schemaVersion,
          ...(schemaVersion === '1.3.0' ? { meshes: [] } : {}),
        }),
      ),
    /DOWNGRADE/,
  );
console.log(
  'PASS animation 1.1: explicit migration, 121 unchanged pose samples, direct GLB binding CPU deformation, output space, reopen, version/mode rejection and discovery.',
);
