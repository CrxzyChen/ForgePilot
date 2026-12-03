import assert from 'node:assert/strict';
import { acknowledgeEditorSave, sameEditorRevision, reconcileEditorExternalRead } from '../studio/electron/renderer/features/documents/index.ts';
const before = {
  source: 'submitted',
  savedSource: 'original',
  baseHash: 'old',
};
const saved = { source: 'submitted', hash: 'new' };
assert(sameEditorRevision({ ...before }, before));
assert.equal(sameEditorRevision(undefined, before), false);
assert.equal(
  sameEditorRevision({ ...before, source: 'new edit' }, before),
  false,
);
assert.equal(
  sameEditorRevision({ ...before, baseHash: 'new baseline' }, before),
  false,
);
assert.deepEqual(acknowledgeEditorSave(before, before, saved), {
  source: 'submitted',
  savedSource: 'submitted',
  baseHash: 'new',
});
assert.deepEqual(
  acknowledgeEditorSave({ ...before, source: 'newer edit' }, before, saved),
  { source: 'newer edit', savedSource: 'submitted', baseHash: 'new' },
);
assert.equal(acknowledgeEditorSave(undefined, before, saved), undefined);
const reloaded = {
  source: 'external',
  savedSource: 'external',
  baseHash: 'external-hash',
};
assert.equal(acknowledgeEditorSave(reloaded, before, saved), reloaded);
const conflict = acknowledgeEditorSave(
  { ...before, source: 'newer edit' },
  before,
  { source: 'external after write', hash: 'external' },
);
assert.equal(conflict?.source, 'newer edit');
assert.equal(conflict?.externalConflict, true);
assert.equal(conflict?.savedSource, 'original');
const watcher = {
  source: 'newer edit',
  savedSource: 'submitted',
  baseHash: 'new',
};
assert.equal(acknowledgeEditorSave(watcher, before, saved), watcher);
assert.equal(
  reconcileEditorExternalRead(watcher, before, {
    source: 'older disk',
    hash: 'stale',
  }),
  watcher,
);
const dirtyRead = reconcileEditorExternalRead(
  { ...before, source: 'new edit' },
  before,
  { source: 'disk edit', hash: 'external' },
);
assert.equal(dirtyRead?.source, 'new edit');
assert.equal(dirtyRead?.externalConflict, true);
assert.equal(reconcileEditorExternalRead(undefined, before, saved), undefined);
const clean = { ...before, source: 'original' };
assert.deepEqual(reconcileEditorExternalRead(clean, clean, saved), {
  source: 'submitted',
  savedSource: 'submitted',
  baseHash: 'new',
});
console.log(
  'P36 save acknowledgement: newer edits, closed documents, reloaded baselines and read-after-write conflicts passed.',
);
