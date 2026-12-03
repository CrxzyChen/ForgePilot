import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
type Proposal = { id: string; proposalHash: string };
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p51-retarget-authoring-'));
const root = join(evidence, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const sourceBefore = read(base.args.sourcePath),
  targetBefore = read(base.args.targetPath);
const profile = JSON.parse(read(base.args.profilePath));
const args = {
  sourcePath: base.args.sourcePath,
  targetPath: base.args.targetPath,
  profilePath: 'animations/retarget/authored.retarget.json',
  expectedSourceHash: hash(sourceBefore),
  expectedTargetHash: hash(targetBefore),
  expectedProfileHash: null as string | null,
  profile,
};
const preview = callImportMcp<{ operations: unknown[]; content: string }>(
  root,
  'animation.retarget.preview',
  args,
);
assert(!existsSync(join(root, args.profilePath)));
const proposed = () =>
  callImportMcp<Proposal>(root, 'change.propose', {
    summary: 'Create retarget mapping',
    operations: preview.operations,
  });
const stale = proposed();
assert(!existsSync(join(root, args.profilePath)));
// An upstream revision change between preview/proposal and apply must be rejected.
writeFileSync(join(root, args.targetPath), targetBefore + '\n');
const rejected = callImportMcp(root, 'change.apply', stale, {
  expectError: true,
});
assert.match(JSON.stringify(rejected), /changed|STALE|CONFLICT|BASELINE/i);
assert(!existsSync(join(root, args.profilePath)));
writeFileSync(join(root, args.targetPath), targetBefore);
const created = proposed();
callImportMcp(root, 'change.apply', created);
const original = read(args.profilePath);
assert.equal(original, preview.content);
assert.deepEqual(JSON.parse(original), profile);
const editedProfile = structuredClone(profile);
editedProfile.mapping[0].translationScale = 3;
const editArgs = {
  ...args,
  expectedProfileHash: hash(original),
  profile: editedProfile,
};
const editPreview = callImportMcp<{ operations: unknown[]; content: string }>(
  root,
  'animation.retarget.preview',
  editArgs,
);
assert.equal(read(args.profilePath), original);
const edited = callImportMcp<Proposal>(root, 'change.propose', {
  summary: 'Adjust locomotion scale',
  operations: editPreview.operations,
});
callImportMcp(root, 'change.apply', edited);
assert.equal(read(args.profilePath), editPreview.content);
const sample = callImportMcp<{
  sample: { poses: { id: string; pose: { translation: number[] } }[] };
}>(root, 'animation.retarget.sample', {
  ...base.args,
  profilePath: args.profilePath,
  expectedProfileHash: hash(read(args.profilePath)),
  simulationTick: 60,
});
assert.equal(
  sample.sample.poses.find((p) => p.id === 'bone:hips')!.pose.translation[0],
  3,
);
const rollback = (proposal: Proposal) => {
  const inverse = callImportMcp<Proposal>(root, 'change.propose_rollback', {
    id: proposal.id,
    expectedProposalHash: proposal.proposalHash,
    summary: 'Undo retarget profile transaction',
  });
  callImportMcp(root, 'change.apply', inverse);
  return inverse;
};
const editRollback = rollback(edited);
assert.equal(read(args.profilePath), original);
const createRollback = rollback(created);
assert(!existsSync(join(root, args.profilePath)));
assert.equal(read(args.sourcePath), sourceBefore);
assert.equal(read(args.targetPath), targetBefore);
const audit = read('.aigame/audit.jsonl')
  .trim()
  .split('\n')
  .map(
    (line) =>
      JSON.parse(line) as {
        action: string;
        status: string;
        changeId: string;
        proposalHash: string;
        approvalHash: string | null;
        approvalAuthority: { kind: string; proposalHash?: string } | null;
      },
  );
for (const proposal of [created, edited, editRollback, createRollback]) {
  const entry = audit.find(
    (row) => row.action === 'changeset.apply' && row.changeId === proposal.id,
  );
  assert(entry);
  assert.equal(entry.status, 'ok');
  assert.equal(entry.proposalHash, proposal.proposalHash);
  assert(entry.approvalHash);
  assert.equal(entry.approvalAuthority?.kind, 'codex');
  assert.equal(entry.approvalAuthority.proposalHash, proposal.proposalHash);
}
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      status: 'passed',
      root,
      stale,
      rejected,
      created,
      edited,
      editRollback,
      createRollback,
      sample,
    },
    null,
    2,
  ) + '\n',
);
console.log(
  'PASS retarget MCP preview/create/edit, stale upstream rejection, changed motion and exact inverse rollback: ' +
    evidence,
);
