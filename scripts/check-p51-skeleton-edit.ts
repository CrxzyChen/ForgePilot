import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { editAnimationSkeleton, type AnimationSkeletonEdit } from '../studio/animation/animation-skeleton-edit.ts';
import { animationSkinPalette } from '../studio/animation/animation-skinning.ts';
import { animationIdentity } from '../studio/engine-math/animation-math.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p51-skeleton-edit-'));
const root = join(evidence, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const path = base.sourcePath;
const prior = readFileSync(join(root, path), 'utf8');
const source = parseAnimationSource(prior);
const skeleton = source.skeletons[0],
  bone = structuredClone(skeleton.bones.at(-1)!);
bone.pose.translation[0] += 0.2;
const edits: AnimationSkeletonEdit[] = [
  { kind: 'bone.upsert', skeletonId: skeleton.id, bone },
  ...source.skins.map((s) => ({ kind: 'skin.rebind' as const, skinId: s.id })),
];
const edited = editAnimationSkeleton(source, edits);
assert.deepEqual(edited.clips, source.clips);
assert.deepEqual(
  edited.skins.map((s) => s.vertices),
  source.skins.map((s) => s.vertices),
);
assert.notDeepEqual(edited.skins[0].bindings, source.skins[0].bindings);
for (const skin of edited.skins)
  for (const matrix of animationSkinPalette(edited, skin.id).values())
    matrix.forEach((v, i) =>
      assert(Math.abs(v - animationIdentity()[i]) < 1e-6),
    );
assert.throws(() =>
  editAnimationSkeleton(source, [
    { kind: 'bone.remove', skeletonId: skeleton.id, boneId: bone.id },
  ]),
);
assert.throws(() =>
  editAnimationSkeleton(source, [
    {
      kind: 'bone.upsert',
      skeletonId: skeleton.id,
      bone: { ...bone, parentId: bone.id },
    },
  ]),
);
assert.throws(() =>
  editAnimationSkeleton(source, [
    {
      kind: 'bone.upsert',
      skeletonId: skeleton.id,
      bone: { ...bone, pose: { ...bone.pose, scale: [0, 1, 1] } },
    },
    { kind: 'skin.rebind', skinId: source.skins[0].id },
  ]),
);
const created = editAnimationSkeleton(source, [
  {
    kind: 'skeleton.upsert',
    skeleton: {
      id: 'skeleton:extra',
      bones: [
        {
          id: 'bone:extra',
          parentId: null,
          pose: {
            translation: [0, 0, 0],
            rotation: [0, 0, 0, 1],
            scale: [1, 1, 1],
          },
        },
      ],
    },
  },
]);
assert.equal(created.skeletons.length, source.skeletons.length + 1);
assert.deepEqual(
  editAnimationSkeleton(created, [
    { kind: 'skeleton.remove', skeletonId: 'skeleton:extra' },
  ]),
  source,
);
const expectedSourceHash = createHash('sha256').update(prior).digest('hex');
const preview = callImportMcp<{ operations: unknown[] }>(
  root,
  'animation.skeleton.edit_preview',
  { path, expectedSourceHash, edits },
);
assert.equal(readFileSync(join(root, path), 'utf8'), prior);
const proposal = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose',
  {
    summary: 'Skeleton edit and explicit rebind',
    operations: preview.operations,
  },
);
callImportMcp(root, 'change.apply', proposal);
assert.deepEqual(JSON.parse(readFileSync(join(root, path), 'utf8')), edited);
assert.throws(() =>
  callImportMcp(root, 'animation.skeleton.edit_preview', {
    path,
    expectedSourceHash,
    edits,
  }),
);
const undo = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose_rollback',
  {
    id: proposal.id,
    expectedProposalHash: proposal.proposalHash,
    summary: 'Undo skeleton edit',
  },
);
callImportMcp(root, 'change.apply', undo);
assert.equal(readFileSync(join(root, path), 'utf8'), prior);
const targetId = (id: string) => 'bone:target-' + id.slice('bone:'.length);
const targetSkeleton = structuredClone(skeleton);
targetSkeleton.id = 'skeleton:mapped-target';
targetSkeleton.bones = targetSkeleton.bones.map((b) => ({
  ...b,
  id: targetId(b.id),
  parentId: b.parentId ? targetId(b.parentId) : null,
  pose: {
    ...b.pose,
    translation: [
      b.pose.translation[0] * 1.2,
      b.pose.translation[1],
      b.pose.translation[2],
    ],
  },
}));
const boneMap = source.skins[0].bindings.map((b) => ({
  fromBoneId: b.boneId,
  toBoneId: targetId(b.boneId),
}));
const mappingEdit: AnimationSkeletonEdit = {
  kind: 'skin.bind_skeleton',
  skinId: source.skins[0].id,
  skeletonId: targetSkeleton.id,
  boneMap,
};
const mappedEdits: AnimationSkeletonEdit[] = [
  { kind: 'skeleton.upsert', skeleton: targetSkeleton },
  mappingEdit,
];
const mapped = editAnimationSkeleton(source, mappedEdits);
assert.equal(mapped.skins[0].skeletonId, targetSkeleton.id);
assert.deepEqual(
  mapped.clips,
  source.clips,
  'Binding must not silently retarget animation tracks',
);
assert.deepEqual(
  mapped.skins[0].vertices,
  source.skins[0].vertices.map((v) => ({
    ...v,
    influences: v.influences.map((i) => ({ ...i, boneId: targetId(i.boneId) })),
  })),
);
for (const matrix of animationSkinPalette(mapped, source.skins[0].id).values())
  matrix.forEach((v, i) => assert(Math.abs(v - animationIdentity()[i]) < 1e-6));
for (const badMap of [
  boneMap.slice(1),
  [...boneMap, boneMap[0]],
  boneMap.map((m) => ({ ...m, toBoneId: boneMap[0].toBoneId })),
  boneMap.map((m) => ({ ...m, toBoneId: 'bone:missing' })),
])
  assert.throws(() =>
    editAnimationSkeleton(source, [
      mappedEdits[0],
      { ...mappingEdit, boneMap: badMap },
    ]),
  );
assert.throws(() =>
  editAnimationSkeleton(source, [
    ...mappedEdits,
    { kind: 'skin.rebind', skinId: source.skins[0].id },
  ]),
);
const mappedPreview = callImportMcp<{ operations: unknown[] }>(
  root,
  'animation.skeleton.edit_preview',
  { path, expectedSourceHash, edits: mappedEdits },
);
assert.equal(readFileSync(join(root, path), 'utf8'), prior);
const mappedProposal = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose',
  {
    summary: 'Explicit cross-skeleton binding',
    operations: mappedPreview.operations,
  },
);
callImportMcp(root, 'change.apply', mappedProposal);
assert.deepEqual(JSON.parse(readFileSync(join(root, path), 'utf8')), mapped);
const mappedUndo = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose_rollback',
  {
    id: mappedProposal.id,
    expectedProposalHash: mappedProposal.proposalHash,
    summary: 'Undo mapped binding',
  },
);
callImportMcp(root, 'change.apply', mappedUndo);
assert.equal(readFileSync(join(root, path), 'utf8'), prior);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      root,
      proposal,
      restPaletteIdentity: true,
      crossSkeletonBinding: true,
      mappedProposal,
      weightsPreserved: true,
      exactRollback: true,
    },
    null,
    2,
  ),
);
console.log(
  'PASS skeleton edits, explicit rebind identity, dependency rejection and MCP apply/rollback: ' +
    evidence,
);
