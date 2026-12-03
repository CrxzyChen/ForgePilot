import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  existsSync,
  cpSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { parseAnimationBoneLodResource } from '../studio/animation/animation-bone-lod-authoring.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
type Proposal = { id: string; proposalHash: string };
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p52-bone-lod-authoring-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const root = manager.createProject({
  parentDirectory: evidence,
  name: 'Bone LOD Authoring Fixture',
}).root;
const path = 'animations/strip.animation.json',
  lodPath = 'animations/lod/strip.bone-lod.json';
for (const dir of ['animations', 'models'])
  cpSync(join(fixture.root, dir), join(root, dir), { recursive: true });
cpSync(
  join(fixture.root, 'assets/asset-manifest.json'),
  join(root, 'assets/asset-manifest.json'),
);
const original = readFileSync(join(root, path), 'utf8');
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const args = {
  resourcePath: lodPath,
  expectedResourceHash: null as string | null,
  id: 'bone-lod:strip',
  inspection: {
    path,
    expectedSourceHash: hash(original),
    skeletonId: 'skeleton:chain',
    keepBoneIds: [],
    maxPositionError: 1e-10,
    sampleStepTicks: 0.25,
  },
};
const catalog = callImportMcp<{ commands: string[]; tools: string[] }>(
  root,
  'capabilities.list',
  {},
);
assert(catalog.commands.includes('animation.bone_lod.write'));
assert(catalog.tools.includes('animation.bone_lod.preview'));
const preview = callImportMcp<{ operations: unknown[]; content: string }>(
  root,
  'animation.bone_lod.preview',
  args,
);
assert(!existsSync(join(root, lodPath)));
const stale = callImportMcp<Proposal>(root, 'change.propose', {
  summary: 'LOD source stale test',
  operations: preview.operations,
});
writeFileSync(join(root, path), original + '\n');
callImportMcp(root, 'change.apply', stale, { expectError: true });
assert(!existsSync(join(root, lodPath)));
writeFileSync(join(root, path), original);
const created = callImportMcp<Proposal>(root, 'change.propose', {
  summary: 'Create LOD policy',
  operations: preview.operations,
});
callImportMcp(root, 'change.apply', created);
const saved = readFileSync(join(root, lodPath), 'utf8');
assert.equal(saved, preview.content);
assert.deepEqual(
  parseAnimationBoneLodResource(saved).inspection,
  args.inspection,
);
manager.closeProject();
manager.openProject(root);
const reopened = callImportMcp<{
  resource: { inspection: unknown };
  report: {
    accepted: boolean;
    derivedSource: { skeletons: { bones: unknown[] }[] };
  };
}>(root, 'animation.bone_lod.read', {
  resourcePath: lodPath,
  expectedResourceHash: hash(saved),
});
assert.deepEqual(reopened.resource.inspection, args.inspection);
assert(reopened.report.accepted);
assert.equal(reopened.report.derivedSource.skeletons[0].bones.length, 1);
callImportMcp(
  root,
  'animation.bone_lod.read',
  { resourcePath: lodPath, expectedResourceHash: '0'.repeat(64) },
  { expectError: true },
);
const modelPath = 'models/strip.model.json';
const model = readFileSync(join(root, modelPath), 'utf8');
writeFileSync(join(root, modelPath), model + '\n');
callImportMcp(
  root,
  'animation.bone_lod.read',
  { resourcePath: lodPath, expectedResourceHash: hash(saved) },
  { expectError: true },
);
writeFileSync(join(root, modelPath), model);
const modified = { ...args.inspection, keepBoneIds: ['bone:arm'] };
const editArgs = {
  ...args,
  expectedResourceHash: hash(saved),
  inspection: modified,
};
const editPreview = callImportMcp<{ operations: unknown[] }>(
  root,
  'animation.bone_lod.preview',
  editArgs,
);
assert.equal(readFileSync(join(root, lodPath), 'utf8'), saved);
const stalePolicy = callImportMcp<Proposal>(root, 'change.propose', {
  summary: 'LOD policy stale test',
  operations: editPreview.operations,
});
writeFileSync(join(root, lodPath), saved + '\n');
callImportMcp(root, 'change.apply', stalePolicy, { expectError: true });
assert.equal(readFileSync(join(root, lodPath), 'utf8'), saved + '\n');
writeFileSync(join(root, lodPath), saved);
const edited = callImportMcp<Proposal>(root, 'change.propose', {
  summary: 'Edit LOD policy',
  operations: editPreview.operations,
});
callImportMcp(root, 'change.apply', edited);
assert.deepEqual(
  parseAnimationBoneLodResource(readFileSync(join(root, lodPath), 'utf8'))
    .inspection,
  modified,
);
const undoEdit = callImportMcp<Proposal>(root, 'change.propose_rollback', {
  id: edited.id,
  expectedProposalHash: edited.proposalHash,
  summary: 'Undo LOD edit',
});
callImportMcp(root, 'change.apply', undoEdit);
assert.equal(readFileSync(join(root, lodPath), 'utf8'), saved);
const undoCreate = callImportMcp<Proposal>(root, 'change.propose_rollback', {
  id: created.id,
  expectedProposalHash: created.proposalHash,
  summary: 'Undo LOD creation',
});
callImportMcp(root, 'change.apply', undoCreate);
assert(!existsSync(join(root, lodPath)));
assert.equal(readFileSync(join(root, path), 'utf8'), original);
for (const invalid of [
  { ...args, resourcePath: 'animations/lod/../escape.bone-lod.json' },
  {
    ...args,
    inspection: { ...args.inspection, keepBoneIds: ['bone:missing'] },
  },
  { ...args, inspection: { ...args.inspection, extra: true } },
])
  callImportMcp(root, 'animation.bone_lod.preview', invalid, {
    expectError: true,
  });
const audit = readFileSync(join(root, '.aigame/audit.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map((s) => JSON.parse(s));
for (const proposal of [created, edited, undoEdit, undoCreate]) {
  const entry = audit.find(
    (r) => r.action === 'changeset.apply' && r.changeId === proposal.id,
  );
  assert.equal(entry?.status, 'ok');
  assert.equal(entry.proposalHash, proposal.proposalHash);
  assert(entry.approvalHash);
  assert.equal(entry.approvalAuthority?.kind, 'codex');
}
manager.closeProject();
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      root,
      created,
      edited,
      undoEdit,
      undoCreate,
      sourceAndPolicyStaleRejected: true,
      reopenAndFreshMcp: true,
      exactInverse: true,
      nativeApprovalAudit: true,
    },
    null,
    2,
  ),
);
console.log(
  'PASS bone LOD recipe preview/create/edit/reopen/stale rejection/native audit/exact inverse: ' +
    evidence,
);
