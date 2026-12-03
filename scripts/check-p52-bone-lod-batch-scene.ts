import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { animationBoneLodResources } from '../studio/animation/animation-bone-lod-resources.ts';
type Proposal = { id: string; proposalHash: string };
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
fixture.lod = fixture.expectedSnapshot.payload.drawables.find(
  (d: { boneLod?: unknown }) => d.boneLod,
).boneLod;
const output = mkdtempSync(resolve('artifacts/p52-bone-lod-batch-scene-')),
  root = join(output, 'project');
cpSync(fixture.root, root, {
  recursive: true,
  filter: (p) => !['.git', '.aigame'].includes(basename(p)),
});
const scenePath = 'scenes/main.game.json';
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const scene = JSON.parse(read(scenePath));
const first = scene.objects.find((o: { components: { type: string }[] }) =>
  o.components.some((c) => c.type === 'render:mesh3d'),
);
const firstMesh = first.components.find(
  (c: { type: string }) => c.type === 'render:mesh3d',
);
firstMesh.data.boneLod = fixture.lod;
const second = structuredClone(first);
second.id = 'object:lod-second';
second.name = 'Second';
for (const component of second.components) component.id += '-second';
const secondMesh = second.components.find(
  (c: { type: string }) => c.type === 'render:mesh3d',
);
secondMesh.data.animation.state.instanceId = 'animation-instance:second';
scene.objects.push(second);
writeFileSync(join(root, scenePath), JSON.stringify(scene));
const sceneBefore = read(scenePath),
  policyBefore = read(fixture.lod.resourcePath);
const policy = JSON.parse(policyBefore);
policy.inspection.keepBoneIds = ['bone:arm'];
const preview = callImportMcp<{ content: string; operations: unknown[] }>(
  root,
  'animation.bone_lod.preview',
  {
    resourcePath: fixture.lod.resourcePath,
    expectedResourceHash: fixture.lod.resourceHash,
    id: policy.id,
    inspection: policy.inspection,
  },
);
const newBinding = {
  ...fixture.lod,
  resourceHash: createHash('sha256').update(preview.content).digest('hex'),
};
const changes = [
  { objectId: first.id, componentId: firstMesh.id, boneLod: newBinding },
  { objectId: second.id, componentId: secondMesh.id, boneLod: newBinding },
];
const operations = [
  ...preview.operations,
  {
    command: 'scene.mesh.bone_lod_batch',
    input: { scene: scenePath, changes },
  },
];
// A final-state batch succeeds where an intermediate one-instance update cannot.
callImportMcp(
  root,
  'change.propose',
  {
    summary: 'Incomplete LOD refresh',
    operations: [
      ...preview.operations,
      {
        command: 'scene.mesh.bone_lod',
        input: { scene: scenePath, ...changes[0] },
      },
    ],
  },
  { expectError: true },
);
assert.equal(read(scenePath), sceneBefore);
assert.equal(read(fixture.lod.resourcePath), policyBefore);
const proposal = callImportMcp<Proposal>(root, 'change.propose', {
  summary: 'Edit policy and refresh two LOD instances',
  operations,
});
assert.equal(read(scenePath), sceneBefore);
assert.equal(read(fixture.lod.resourcePath), policyBefore);
callImportMcp(root, 'change.apply', proposal);
const sceneAfter = read(scenePath);
assert.equal(read(fixture.lod.resourcePath), preview.content);
const captured = animationBoneLodResources(root, [JSON.parse(sceneAfter)]);
assert.equal(captured.stats.instances, 2);
assert.equal(
  captured.revisions[fixture.lod.resourcePath],
  newBinding.resourceHash,
);
assert.equal(captured.stats.preparedHosts, 1);
assert.deepEqual(
  JSON.parse(read(fixture.lod.resourcePath)).inspection.keepBoneIds,
  ['bone:arm'],
);
for (const bad of [
  [],
  [changes[0], changes[0]],
  [changes[0], { ...changes[1], componentId: 'component:missing' }],
]) {
  callImportMcp(
    root,
    'scene.mesh.bone_lod_batch',
    { scene: scenePath, changes: bad },
    { expectError: true },
  );
  assert.equal(read(scenePath), sceneAfter);
}
const detached = callImportMcp<Proposal>(root, 'scene.mesh.bone_lod_batch', {
  scene: scenePath,
  changes: changes.map((c) => ({ ...c, boneLod: null })),
});
callImportMcp(root, 'change.apply', detached);
assert(!read(scenePath).includes('boneLod'));
const undo = (p: Proposal) => {
  const inverse = callImportMcp<Proposal>(root, 'change.propose_rollback', {
    id: p.id,
    expectedProposalHash: p.proposalHash,
    summary: 'Undo batch LOD change',
  });
  callImportMcp(root, 'change.apply', inverse);
  return inverse;
};
const undoDetach = undo(detached);
assert.equal(read(scenePath), sceneAfter);
const inverse = undo(proposal);
assert.equal(read(scenePath), sceneBefore);
assert.equal(read(fixture.lod.resourcePath), policyBefore);
assert.equal(
  animationBoneLodResources(root, [JSON.parse(read(scenePath))]).revisions[
    fixture.lod.resourcePath
  ],
  fixture.lod.resourceHash,
);
assert.deepEqual(
  JSON.parse(read(fixture.lod.resourcePath)).inspection.keepBoneIds,
  [],
);
const audit = read('.aigame/audit.jsonl')
  .trim()
  .split('\n')
  .map((s) => JSON.parse(s));
for (const p of [proposal, detached, undoDetach, inverse]) {
  const entry = audit.find(
    (r) => r.action === 'changeset.apply' && r.changeId === p.id,
  );
  assert.equal(entry?.status, 'ok');
  assert.equal(entry.approvalAuthority?.kind, 'codex');
  assert(entry.approvalHash);
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      root,
      proposal,
      detached,
      inverse,
      atomicPolicyAndBindings: true,
      invalidNoWrites: true,
      exactInverse: true,
      nativeAudit: true,
    },
    null,
    2,
  ),
);
console.log(
  'PASS atomic LOD policy edit, two-instance refresh/detach, validation and exact inverse: ' +
    output,
);
