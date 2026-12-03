import assert from 'node:assert/strict';
import { importIdentityCandidate as candidate, reconcileImportIdentities as reconcile } from '../studio/model/model-import-identity.ts';

const first = candidate(
  'part',
  ['node', 0],
  { vertices: [1, 2, 3] },
  'same name',
);
const second = candidate(
  'part',
  ['node', 1],
  { vertices: [4, 5, 6] },
  'same name',
);
const input = {
  importId: 'import:building',
  revisionHash: 'a'.repeat(64),
  candidates: [first, second],
};
const created = reconcile(input);
assert.equal(created.status, 'ready');
assert.equal(created.added.length, 2);
assert.deepEqual(reconcile(input), created);
const saved = JSON.parse(JSON.stringify(created.mapping!));
const reopened = reconcile({ ...input, previous: saved });
assert.deepEqual(reopened.mapping, saved);
assert.deepEqual(reopened.added, []);
const reversed = [
  candidate('part', ['node', 0], { vertices: [4, 5, 6] }, 'renamed'),
  candidate('part', ['node', 1], { vertices: [1, 2, 3] }, 'renamed'),
];
const reordered = reconcile({
  ...input,
  revisionHash: 'b'.repeat(64),
  candidates: reversed,
  previous: saved,
  editedIds: [saved.entries[0].id],
});
assert.equal(reordered.status, 'ready');
assert.deepEqual(
  reordered.mapping!.entries.map((item) => item.id),
  saved.entries.map((item: { id: string }) => item.id).reverse(),
);
assert.deepEqual(reordered.removed, []);
const removed = reconcile({
  ...input,
  revisionHash: 'c'.repeat(64),
  candidates: [second],
  previous: saved,
  editedIds: [saved.entries[0].id],
});
assert.equal(removed.status, 'conflict');
assert.equal(removed.mapping, null);
assert.equal(removed.conflicts[0].code, 'EDITED_IDENTITY_REMOVED');
const deletion = reconcile({
  ...input,
  revisionHash: 'c'.repeat(64),
  candidates: [second],
  previous: saved,
});
assert.deepEqual(deletion.removed, [saved.entries[0].id]);

const duplicate = candidate(
  'part',
  ['node', 2],
  { vertices: [1, 2, 3] },
  'same name',
);
const ambiguous = reconcile({
  ...input,
  revisionHash: 'b'.repeat(64),
  candidates: [first, duplicate, second],
  previous: saved,
});
assert.equal(ambiguous.status, 'conflict');
assert.equal(ambiguous.conflicts[0].code, 'AMBIGUOUS_IDENTITY');
const resolved = reconcile({
  ...input,
  revisionHash: 'b'.repeat(64),
  candidates: [first, duplicate, second],
  previous: saved,
  resolutions: [
    { previousId: saved.entries[0].id, sourceKey: duplicate.sourceKey },
  ],
});
assert.equal(resolved.status, 'ready');
assert.equal(resolved.mapping!.entries[1].id, saved.entries[0].id);
assert.equal(resolved.added.length, 1);
const deformed = candidate(
  'part',
  ['node', 0],
  { vertices: [10, 20, 30] },
  'same name',
);
const geometryChanged = reconcile({
  ...input,
  revisionHash: 'd'.repeat(64),
  candidates: [deformed, second],
  previous: saved,
  editedIds: [saved.entries[0].id],
});
assert.equal(
  geometryChanged.status,
  'conflict',
  'Name or source index must not retarget an edited part.',
);
assert.equal(
  reconcile({
    ...input,
    revisionHash: 'd'.repeat(64),
    candidates: [deformed, second],
    previous: saved,
    editedIds: [saved.entries[0].id],
    resolutions: [
      { previousId: saved.entries[0].id, sourceKey: deformed.sourceKey },
    ],
  }).status,
  'ready',
);
assert.throws(
  () => reconcile({ ...input, candidates: [first, first] }),
  /Duplicate/,
);
assert.throws(
  () =>
    reconcile({ ...input, previous: { ...saved, importId: 'import:other' } }),
  /another/,
);
assert.throws(
  () =>
    reconcile({ ...input, previous: saved, candidates: [deformed, second] }),
  /Unchanged/,
);
assert.throws(
  () => reconcile({ ...input, previous: saved, editedIds: ['part:unknown'] }),
  /absent/,
);
assert.throws(
  () =>
    reconcile({
      ...input,
      previous: saved,
      resolutions: [
        { previousId: saved.entries[0].id, sourceKey: first.sourceKey },
        { previousId: saved.entries[0].id, sourceKey: second.sourceKey },
      ],
    }),
  /one-to-one/,
);
const material = candidate(
  'material',
  ['material', 0],
  { color: [1, 0, 0, 1] },
  'red',
);
assert.throws(
  () =>
    reconcile({
      ...input,
      revisionHash: 'b'.repeat(64),
      previous: saved,
      candidates: [material],
      resolutions: [
        { previousId: saved.entries[0].id, sourceKey: material.sourceKey },
      ],
    }),
  /same-kind/,
);
assert.deepEqual(
  saved,
  created.mapping,
  'Planning must not mutate persisted mappings.',
);
console.log(
  'PASS persisted import IDs, reorder/rename, edited deletion, duplicate ambiguity, explicit one-to-one resolution and no name/index retargeting.',
);
