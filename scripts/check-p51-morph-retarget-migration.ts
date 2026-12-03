import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  unlinkSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { previewAnimationMorphMigration } from '../studio/animation/animation-morph-migration.ts';
import { scanAnimationReferences } from '../studio/animation/animation-reference-scan.ts';
import { readAnimationMorphRetargetResource, sampleAnimationMorphRetargetResource } from '../studio/animation/animation-morph-retarget-resource.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p51-morph-retarget-migration-')),
  root = join(output, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).includes('.aigame'),
});
const read = (path: string) => {
  const source = readFileSync(join(root, path), 'utf8');
  return {
    path,
    source,
    hash: createHash('sha256').update(source).digest('hex'),
  };
};
const scan = (ids: readonly string[]) => scanAnimationReferences(root, ids);
const scenePath = 'scenes/main.game.json';
const scene = JSON.parse(read(scenePath).source),
  mesh = scene.objects[0].components[1].data;
const receiver = JSON.parse(read(mesh.morph.morphPath).source);
scene.objects[1].components[1].data.morph.weights = {
  [receiver.targets[0].id]: -0.4,
};
writeFileSync(join(root, scenePath), JSON.stringify(scene, null, 2));
type Proposal = { id: string; proposalHash: string };
const evidence = [];
for (const role of ['donor', 'receiver']) {
  const reference =
    role === 'donor'
      ? mesh.morph.retarget
      : {
          ...mesh.morph,
          sourcePath: mesh.animation.sourcePath,
          skinId: mesh.animation.skinId,
          modelPath: mesh.morph.retarget.modelPath,
        };
  const old = JSON.parse(read(reference.morphPath).source),
    replacement = structuredClone(old);
  const oldId = old.targets[0].id,
    newId = 'morph-target:renamed-' + role;
  replacement.targets[0].id = newId;
  for (const track of replacement.tracks)
    if (track.targetId === oldId) track.targetId = newId;
  const input = {
    sourcePath: reference.sourcePath,
    modelPath: reference.modelPath,
    morphPath: reference.morphPath,
    skinId: reference.skinId,
    expectedSourceHash: read(reference.sourcePath).hash,
    expectedModelHash: read(reference.modelPath).hash,
    expectedMorphHash: read(reference.morphPath).hash,
    morph: replacement,
    targetMap: { [oldId]: newId },
  };
  const sample = () =>
    JSON.parse(read(scenePath).source).objects.map(
      (object: { components: { data: typeof mesh }[] }) => {
        const data = object.components[1].data;
        const resource = readAnimationMorphRetargetResource(
          root,
          data.animation,
          data.mesh,
          data.morph,
        );
        return [0, 15, 30, 60].map((tick) =>
          Object.values(
            sampleAnimationMorphRetargetResource(resource, tick).weights,
          ),
        );
      },
    );
  const beforeSample = sample();
  const duplicatePath = `animations/morphs/duplicate-${role}.morph.json`;
  const prefabPath = `prefabs/duplicate-${role}.json`;
  mkdirSync(join(root, 'prefabs'), { recursive: true });
  const duplicateBinding = structuredClone(mesh.morph);
  if (role === 'donor') duplicateBinding.retarget.morphPath = duplicatePath;
  else duplicateBinding.morphPath = duplicatePath;
  try {
    writeFileSync(join(root, duplicatePath), read(reference.morphPath).source);
    writeFileSync(
      join(root, prefabPath),
      JSON.stringify({ binding: duplicateBinding }),
    );
    assert.throws(
      () => previewAnimationMorphMigration(input, read, scan),
      /AMBIGUOUS_RESOURCE/,
    );
  } finally {
    unlinkSync(join(root, prefabPath));
    unlinkSync(join(root, duplicatePath));
  }
  const plan = previewAnimationMorphMigration(input, read, scan);
  assert(plan.files.some((f) => f.path === mesh.morph.retarget.profilePath));
  assert(
    plan.files.some(
      (f) =>
        f.path === 'animations/morph-retarget/alternate.morph-retarget.json',
    ),
  );
  assert.throws(
    () =>
      previewAnimationMorphMigration(
        { ...input, targetMap: { [oldId]: null } },
        read,
        scan,
      ),
    /PROFILE_EMPTY/,
  );
  const profilePath = mesh.morph.retarget.profilePath,
    originalProfile = read(profilePath).source;
  try {
    writeFileSync(join(root, profilePath), originalProfile + '\n');
    assert.throws(
      () =>
        previewAnimationMorphMigration(
          plan.operations[0].input,
          read,
          scan,
          true,
        ),
      /MIGRATION_STALE/,
    );
  } finally {
    writeFileSync(join(root, profilePath), originalProfile);
  }
  const originals = new Map(
    plan.files.map((f) => [f.path, read(f.path).source]),
  );
  const preview = callImportMcp<{ operations: typeof plan.operations }>(
    root,
    'animation.morph.migrate_preview',
    input,
  );
  assert.deepEqual(preview.operations, plan.operations);
  const proposal = callImportMcp<Proposal>(root, 'change.propose', {
    summary: `Migrate ${role} expression target`,
    operations: preview.operations,
  });
  for (const [path, source] of originals)
    assert.equal(read(path).source, source, 'Preview must not write');
  callImportMcp(root, 'change.apply', proposal);
  assert.deepEqual(sample(), beforeSample);
  const savedScene = JSON.parse(read(scenePath).source);
  for (const object of savedScene.objects) {
    const data = object.components[1].data;
    assert.equal(data.morph.retarget.profileHash, read(profilePath).hash);
    assert.equal(
      role === 'donor' ? data.morph.retarget.morphHash : data.morph.morphHash,
      read(reference.morphPath).hash,
    );
  }
  if (role === 'receiver')
    assert.equal(
      savedScene.objects[1].components[1].data.morph.weights[newId],
      -0.4,
    );
  const inverse = callImportMcp<Proposal>(root, 'change.propose_rollback', {
    id: proposal.id,
    expectedProposalHash: proposal.proposalHash,
    summary: `Restore ${role} target identities`,
  });
  callImportMcp(root, 'change.apply', inverse);
  for (const [path, source] of originals)
    assert.equal(
      read(path).source,
      source,
      'Inverse must be exact for every file',
    );
  assert.deepEqual(sample(), beforeSample);
  evidence.push({
    role,
    files: [...originals.keys()],
    samples: beforeSample,
    proposal: proposal.id,
    inverse: inverse.id,
  });
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      root,
      evidence,
      sourceAndReceiverMigration: true,
      emptyProfileRejected: true,
      staleInventoryRejected: true,
      exactInverse: true,
    },
    null,
    2,
  ),
);
console.log(output);
