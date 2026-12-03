import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { planImportDuplicate } from '../studio/model/model-import-duplicate.ts';
const hash = (value: Uint8Array | string) =>
  createHash('sha256').update(value).digest('hex');
const base = `models/imports/${hash('import:original')}`;
const binary = Buffer.from('verified-by-caller-source-fixture');
const mapping = Buffer.from(
  JSON.stringify({
    importId: 'import:original',
    entries: [{ id: 'part:stable' }],
  }),
);
const overlays = Buffer.from(
  JSON.stringify({
    importId: 'import:original',
    operations: [{ kind: 'node.rename', id: 'part:stable', value: 'Edited' }],
  }),
);
const descriptor = Buffer.from(
  JSON.stringify({
    kind: 'imported-mesh',
    importId: 'import:original',
    modelId: 'model:original',
    resourceId: 'asset:original',
    mappingPath: `${base}/identities.json`,
    overridesPath: `${base}/overrides.json`,
    mappingHash: hash(mapping),
    overridesHash: hash(overlays),
    sources: [
      {
        path: 'fixture.glb',
        projectPath: `${base}/source/fixture.glb`,
        sha256: hash(binary),
        bytes: binary.length,
      },
    ],
    license: 'CC0-1.0',
  }),
);
const files = new Map([
  [`${base}/model.import.json`, descriptor],
  [`${base}/identities.json`, mapping],
  [`${base}/overrides.json`, overlays],
  [`${base}/source/fixture.glb`, binary],
]);
const before = [...files].map(([path, bytes]) => [
  path,
  bytes.toString('base64'),
]);
const input = {
  sourceImportId: 'import:original',
  expectedDescriptorHash: hash(descriptor),
  importId: 'import:copy',
  modelId: 'model:copy',
  resourceId: 'asset:copy',
};
const read = (path: string) => {
  const bytes = files.get(path);
  assert.ok(bytes);
  return bytes;
};
const plan = planImportDuplicate(input, read);
assert.deepEqual(plan, planImportDuplicate(input, read));
assert.deepEqual(
  [...files].map(([path, bytes]) => [path, bytes.toString('base64')]),
  before,
);
const copied = JSON.parse(
  Buffer.from(
    plan.after.find((state) => state.path === plan.data.descriptorPath)!
      .content!,
    'base64',
  ).toString('utf8'),
);
assert.equal(copied.importId, input.importId);
assert.equal(copied.resourceId, input.resourceId);
assert.equal(copied.license, 'CC0-1.0');
assert.equal(copied.origin.descriptorHash, hash(descriptor));
assert.ok(
  copied.sources[0].projectPath.startsWith(
    `models/imports/${hash(input.importId)}/`,
  ),
);
assert.equal(plan.before.filter((state) => state.content === null).length, 4);
assert.throws(
  () =>
    planImportDuplicate(
      { ...input, expectedDescriptorHash: '0'.repeat(64) },
      read,
    ),
  /changed/,
);
assert.throws(
  () => planImportDuplicate({ ...input, importId: input.sourceImportId }, read),
  /distinct/,
);
assert.throws(
  () => planImportDuplicate({ ...input, resourceId: 'asset:original' }, read),
  /distinct/,
);
// File-plan unit boundary: bytes are stand-ins already validated by the caller,
// not proof of image decoding or a complete imported-copy workflow.
const oldImage = Buffer.from('caller-verified-old-image');
const newImage = Buffer.from('caller-verified-new-image');
const oldPath = `${base}/textures/${hash(oldImage)}.png`;
const newPath = `${base}/textures/${hash(newImage)}.png`;
const textureEntries = [
  {
    resourceId: 'asset:paint',
    projectPath: oldPath,
    sha256: hash(oldImage),
    bytes: oldImage.length,
  },
  {
    resourceId: 'asset:paint-alias',
    projectPath: oldPath,
    sha256: hash(oldImage),
    bytes: oldImage.length,
  },
  {
    resourceId: 'asset:paint',
    projectPath: newPath,
    sha256: hash(newImage),
    bytes: newImage.length,
  },
];
const versionedOperations = textureEntries.map((image, index) => ({
  kind: 'material.texture',
  id: `material:slot-${index}`,
  value: { resourceId: image.resourceId, sha256: image.sha256 },
}));
const versionedOverlay = Buffer.from(
  JSON.stringify({
    ...JSON.parse(overlays.toString()),
    images: textureEntries,
    operations: versionedOperations,
  }),
);
const versionedDescriptor = Buffer.from(
  JSON.stringify({
    ...JSON.parse(descriptor.toString()),
    overridesHash: hash(versionedOverlay),
  }),
);
const versionedFiles = new Map(files);
versionedFiles.set(`${base}/model.import.json`, versionedDescriptor);
versionedFiles.set(`${base}/overrides.json`, versionedOverlay);
versionedFiles.set(oldPath, oldImage);
versionedFiles.set(newPath, newImage);
const versionedBefore = [...versionedFiles].map(([path, bytes]) => [
  path,
  bytes.toString('base64'),
]);
const versionedPlan = planImportDuplicate(
  { ...input, expectedDescriptorHash: hash(versionedDescriptor) },
  (path) => {
    const bytes = versionedFiles.get(path);
    assert(bytes);
    return bytes;
  },
);
const destinationBase = `models/imports/${hash(input.importId)}`;
const copiedState = (path: string) => {
  const state = versionedPlan.after.find((item) => item.path === path);
  assert(state?.content);
  return Buffer.from(state.content, 'base64');
};
const versionedCopy = JSON.parse(
  copiedState(`${destinationBase}/overrides.json`).toString(),
);
assert.deepEqual(versionedCopy.operations, versionedOperations);
assert.equal(versionedCopy.images.length, 3);
assert.equal(
  versionedCopy.images[0].projectPath,
  versionedCopy.images[1].projectPath,
);
assert.notEqual(
  versionedCopy.images[0].projectPath,
  versionedCopy.images[2].projectPath,
);
for (let index = 0; index < textureEntries.length; index++) {
  assert.equal(
    versionedCopy.images[index].resourceId,
    textureEntries[index].resourceId,
  );
  assert.equal(
    versionedCopy.images[index].sha256,
    textureEntries[index].sha256,
  );
  assert(
    versionedCopy.images[index].projectPath.startsWith(
      `${destinationBase}/textures/`,
    ),
  );
  assert.deepEqual(
    copiedState(versionedCopy.images[index].projectPath),
    index === 2 ? newImage : oldImage,
  );
}
assert.equal(
  versionedPlan.after.filter((state) =>
    state.path.startsWith(`${destinationBase}/textures/`),
  ).length,
  2,
  'Aliases produce one owned file per snapshot, not duplicate writes.',
);
assert.equal(
  versionedPlan.before.filter((state) => state.content === null).length,
  6,
);
assert.deepEqual(
  [...versionedFiles].map(([path, bytes]) => [path, bytes.toString('base64')]),
  versionedBefore,
);
let oldReads = 0;
assert.throws(
  () =>
    planImportDuplicate(
      { ...input, expectedDescriptorHash: hash(versionedDescriptor) },
      (path) => {
        const bytes = versionedFiles.get(path);
        assert(bytes);
        if (path === oldPath && ++oldReads > 1) return newImage;
        return bytes;
      },
    ),
  /changed during copy|snapshot integrity/i,
  'A source changing between alias reads must not yield a mixed copy.',
);
console.log(
  'PASS import copy file planner: independent metadata/owned paths, deterministic source guards, immutable alias/version snapshots, deduplicated writes, no source mutation and identity rejection. Not a complete copy workflow.',
);
