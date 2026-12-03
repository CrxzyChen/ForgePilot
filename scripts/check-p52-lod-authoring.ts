import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { parseAnimationLodPolicy } from '../studio/animation/animation-lod-authoring.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
type Proposal = { id: string; proposalHash: string };
const fixture = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p52-lod-authoring-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const root = manager.createProject({
  parentDirectory: evidence,
  name: 'LOD Authoring Fixture',
}).root;
const path = 'animations/source.animation.json',
  lodPath = 'animations/lod/distance.lod.json';
mkdirSync(join(root, 'animations'));
const original = JSON.stringify(fixture.source, null, 2) + '\n';
writeFileSync(join(root, path), original);
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const args = {
  path,
  expectedSourceHash: hash(original),
  lodPath,
  expectedLodHash: null as string | null,
  policy: fixture.policy,
};
const catalog = callImportMcp<{ commands: string[]; tools: string[] }>(
  root,
  'capabilities.list',
  {},
);
assert(catalog.commands.includes('animation.lod.write'));
assert(catalog.tools.includes('animation.lod.preview'));
const preview = callImportMcp<{ operations: unknown[]; content: string }>(
  root,
  'animation.lod.preview',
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
assert.deepEqual(parseAnimationLodPolicy(saved), fixture.policy);
manager.closeProject();
manager.openProject(root);
const reopened = callImportMcp<{ policy: typeof fixture.policy }>(
  root,
  'animation.lod.read',
  { lodPath, expectedLodHash: hash(saved) },
);
assert.deepEqual(reopened.policy, fixture.policy);
callImportMcp(
  root,
  'animation.lod.read',
  { lodPath, expectedLodHash: '0'.repeat(64) },
  { expectError: true },
);
for (const tick of [7, 31, 67]) {
  const result = callImportMcp<{ sampledSimulationTick: number }>(
    root,
    'animation.lod.sample',
    {
      path,
      expectedSourceHash: hash(original),
      state: fixture.cases[0].state,
      tick,
      distance: 30,
      policy: reopened.policy,
    },
  );
  assert.equal(result.sampledSimulationTick, Math.floor(tick / 8) * 8);
}
const modified = structuredClone(fixture.policy);
modified.levels[2].sampleEveryTicks = 12;
const editArgs = { ...args, expectedLodHash: hash(saved), policy: modified };
const editPreview = callImportMcp<{ operations: unknown[] }>(
  root,
  'animation.lod.preview',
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
  parseAnimationLodPolicy(readFileSync(join(root, lodPath), 'utf8')),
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
  { ...args, lodPath: 'animations/lod/../escape.lod.json' },
  {
    ...args,
    policy: {
      ...fixture.policy,
      levels: [fixture.policy.levels[0], fixture.policy.levels[0]],
    },
  },
  { ...args, policy: { ...fixture.policy, extra: true } },
])
  callImportMcp(root, 'animation.lod.preview', invalid, { expectError: true });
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
  'PASS LOD policy preview/create/edit/reopen/stale rejection/native audit/exact inverse: ' +
    evidence,
);
