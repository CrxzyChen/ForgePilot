import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { scanAnimationReferences } from '../studio/animation/animation-reference-scan.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p51-skeleton-references-'));
const root = join(evidence, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const bytes = readFileSync(join(root, base.sourcePath));
const source = JSON.parse(bytes.toString('utf8'));
const id = source.skeletons[0].bones[0].id;
const args = {
  path: base.sourcePath,
  expectedSourceHash: createHash('sha256').update(bytes).digest('hex'),
  ids: [id],
};
writeFileSync(
  join(root, 'animations/reference-check.json'),
  JSON.stringify({ 'slot/a~b': id }),
);
writeFileSync(
  join(root, 'models/imports/ignored.json'),
  '{bad historical snapshot',
);
type Report = {
  complete: boolean;
  revision: string;
  references: { path: string; pointer: string; id: string }[];
  diagnostics: { path: string }[];
  documents: { path: string; sha256: string }[];
};
const query = () =>
  callImportMcp<Report>(root, 'animation.skeleton.references', args);
const first = query();
assert.equal(first.complete, true);
assert(
  first.references.some(
    (r) =>
      r.path === 'animations/reference-check.json' &&
      r.pointer === '/slot~1a~0b' &&
      r.id === id,
  ),
);
assert(first.references.some((r) => r.path === base.sourcePath));
assert(!first.documents.some((d) => d.path.startsWith('models/imports/')));
assert.deepEqual(
  query(),
  first,
  'Unchanged inputs must produce the same scan revision',
);
writeFileSync(join(root, 'animations/reference-check.json'), '{}');
const removed = query();
assert.notEqual(removed.revision, first.revision);
assert(
  !removed.references.some((r) => r.path === 'animations/reference-check.json'),
);
writeFileSync(join(root, 'animations/reference-check.json'), '{broken');
const incomplete = query();
assert.equal(incomplete.complete, false);
assert(
  incomplete.diagnostics.some(
    (d) => d.path === 'animations/reference-check.json',
  ),
);
assert.throws(() =>
  callImportMcp(root, 'animation.skeleton.references', {
    ...args,
    ids: ['bone:missing'],
  }),
);
assert.throws(() =>
  callImportMcp(root, 'animation.skeleton.references', {
    ...args,
    expectedSourceHash: '0'.repeat(64),
  }),
);
assert.deepEqual(
  readFileSync(join(root, base.sourcePath)),
  bytes,
  'Reference query must not modify source',
);
// A source-local unused skeleton can still be referenced by another document.
const extraId = 'bone:external-delete-check';
source.skeletons.push({
  id: 'skeleton:external-delete-check',
  bones: [
    {
      id: extraId,
      parentId: null,
      pose: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
});
const extended = JSON.stringify(source);
writeFileSync(join(root, base.sourcePath), extended);
const deleteArgs = {
  path: base.sourcePath,
  expectedSourceHash: createHash('sha256').update(extended).digest('hex'),
  edits: [
    { kind: 'skeleton.remove', skeletonId: 'skeleton:external-delete-check' },
  ],
};
const deletion = () =>
  callImportMcp<{
    removedIds: string[];
    removedReferences: Report;
    operations: unknown[];
  }>(root, 'animation.skeleton.edit_preview', deleteArgs);
assert.throws(deletion, /ANIMATION_REFERENCE_SCAN_INCOMPLETE/);
writeFileSync(
  join(root, 'animations/reference-check.json'),
  JSON.stringify({ target: extraId }),
);
assert.throws(deletion, /ANIMATION_REFERENCE_IN_USE/);
writeFileSync(join(root, 'animations/reference-check.json'), '{}');
const deletable = deletion();
assert(deletable.removedIds.includes(extraId));
assert.equal(deletable.removedReferences.complete, true);
assert.equal(deletable.operations.length, 1);
const proposeDeletion = () =>
  callImportMcp<{ id: string; proposalHash: string }>(root, 'change.propose', {
    summary: 'Delete unreferenced skeleton',
    operations: deletable.operations,
  });
// References added after preview must prevent materializing an unsafe proposal.
writeFileSync(
  join(root, 'animations/reference-check.json'),
  JSON.stringify({ target: extraId }),
);
assert.throws(proposeDeletion, /ANIMATION_REFERENCE_IN_USE/);
writeFileSync(join(root, 'animations/reference-check.json'), '{}');
const pendingDelete = proposeDeletion();
writeFileSync(
  join(root, 'animations/reference-check.json'),
  JSON.stringify({ target: extraId }),
);
assert.throws(
  () => callImportMcp(root, 'change.apply', pendingDelete),
  /CHANGESET_BASE_CHANGED/,
);
assert.equal(readFileSync(join(root, base.sourcePath), 'utf8'), extended);
// Atomic candidate scans use final replacements and include new documents.
const overlay = new Map<string, Buffer | null>([
  ['animations/reference-check.json', Buffer.from('{}')],
  [
    'animations/new-reference-check.json',
    Buffer.from(JSON.stringify({ newTarget: extraId })),
  ],
]);
const finalRefs = scanAnimationReferences(
  root,
  [extraId],
  [base.sourcePath],
  overlay,
);
assert.equal(finalRefs.complete, true);
assert.deepEqual(
  finalRefs.references.map((r) => r.path),
  ['animations/new-reference-check.json'],
);
overlay.set('animations/new-reference-check.json', null);
assert.equal(
  scanAnimationReferences(root, [extraId], [base.sourcePath], overlay)
    .references.length,
  0,
);
writeFileSync(join(root, 'animations/reference-check.json'), '{}');
const validDelete = proposeDeletion();
callImportMcp(root, 'change.apply', validDelete);
assert(
  !JSON.parse(readFileSync(join(root, base.sourcePath), 'utf8')).skeletons.some(
    (s: { id: string }) => s.id === 'skeleton:external-delete-check',
  ),
);
const undoDelete = callImportMcp<{ id: string; proposalHash: string }>(
  root,
  'change.propose_rollback',
  {
    id: validDelete.id,
    expectedProposalHash: validDelete.proposalHash,
    summary: 'Restore deleted skeleton',
  },
);
callImportMcp(root, 'change.apply', undoDelete);
assert.equal(readFileSync(join(root, base.sourcePath), 'utf8'), extended);
// Whole-skeleton replacement must receive the same removal checks.
const replacementArgs = {
  ...deleteArgs,
  edits: [
    {
      kind: 'skeleton.upsert',
      skeleton: {
        id: 'skeleton:external-delete-check',
        bones: [
          { ...source.skeletons.at(-1).bones[0], id: 'bone:replacement-check' },
        ],
      },
    },
  ],
};
writeFileSync(
  join(root, 'animations/reference-check.json'),
  JSON.stringify({ target: extraId }),
);
assert.throws(
  () => callImportMcp(root, 'animation.skeleton.edit_preview', replacementArgs),
  /ANIMATION_REFERENCE_IN_USE/,
);
assert.equal(
  readFileSync(join(root, base.sourcePath), 'utf8'),
  extended,
  'Every preview leaves source unchanged',
);
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      first,
      removed,
      incomplete,
      deletionPreview: deletable,
      externalRemovalRejected: true,
      replacementRemovalRejected: true,
      proposalReferenceRecheck: true,
      postProposalReferenceChangeRejected: true,
      candidateReferences: finalRefs,
      deleteAppliedAndRolledBack: true,
    },
    null,
    2,
  ),
);
console.log(
  'PASS project skeleton references, escaped pointers, revision changes, incomplete scans and stale ID/hash rejection: ' +
    evidence,
);
