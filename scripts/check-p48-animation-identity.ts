import assert from 'node:assert/strict';
import { animationIdentityCandidate as candidate, reconcileAnimationIdentities as reconcile } from '../studio/animation/animation-import-identity.ts';
const a = candidate('node', ['nodes', 0], { name: 'hip', pose: [0, 0, 0] });
const b = candidate('node', ['nodes', 1], { name: 'arm', pose: [0, 1, 0] });
const input = {
  importId: 'import:test',
  sourceHash: 'a'.repeat(64),
  candidates: [a, b],
};
const initial = reconcile(input);
assert.ok(initial.mapping);
assert.deepEqual(reconcile(input), initial);
assert.deepEqual(
  reconcile({ ...input, previous: initial.mapping }).mapping,
  initial.mapping,
);
const moved = reconcile({
  ...input,
  sourceHash: 'b'.repeat(64),
  candidates: [
    { ...b, sourceKey: a.sourceKey },
    { ...a, sourceKey: b.sourceKey },
  ],
  previous: initial.mapping,
});
assert.ok(moved.mapping);
assert.equal(moved.mapping.entries[0].id, initial.mapping.entries[1].id);
assert.equal(moved.mapping.entries[1].id, initial.mapping.entries[0].id);
assert.deepEqual(moved.removedIds, []);
const changed = { ...a, fingerprint: 'c'.repeat(64) };
const conflict = reconcile({
  ...input,
  sourceHash: 'b'.repeat(64),
  candidates: [changed, b],
  previous: initial.mapping,
});
assert.equal(conflict.mapping, null);
assert.equal(conflict.conflicts.length, 1);
const resolved = reconcile({
  ...input,
  sourceHash: 'b'.repeat(64),
  candidates: [changed, b],
  previous: initial.mapping,
  resolutions: [
    { previousId: initial.mapping.entries[0].id, sourceKey: changed.sourceKey },
  ],
});
assert.equal(resolved.mapping!.entries[0].id, initial.mapping.entries[0].id);
assert.deepEqual(
  reconcile({ ...input, candidates: [b], previous: initial.mapping })
    .removedIds,
  [initial.mapping.entries[0].id],
);
assert.deepEqual(JSON.parse(JSON.stringify(moved.mapping)), moved.mapping);
const twins = reconcile({
  ...input,
  candidates: [a, { ...b, fingerprint: a.fingerprint }],
}).mapping!;
const ambiguous = reconcile({
  ...input,
  previous: twins,
  candidates: [
    { ...a, sourceKey: 'd'.repeat(64) },
    { ...a, sourceKey: 'e'.repeat(64) },
  ],
});
assert.equal(ambiguous.mapping, null);
assert.equal(ambiguous.conflicts.length, 2);
assert.throws(() => reconcile({ ...input, candidates: [a, a] }));
assert.throws(() =>
  reconcile({ ...input, importId: 'import:other', previous: initial.mapping! }),
);
assert.throws(() =>
  reconcile({
    ...input,
    previous: initial.mapping!,
    resolutions: [{ previousId: 'node:missing', sourceKey: a.sourceKey }],
  }),
);
console.log(
  'PASS animation identity mapping: repeat import, source reorder, changed-content conflict, explicit resolution, removals, serialization and invalid owner/reference rejection.',
);
