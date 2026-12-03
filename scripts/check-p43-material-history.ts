import assert from 'node:assert/strict';
import { editMaterialDraft, replayMaterialDraft, materialHistoryAvailable } from '../studio/electron/renderer/material-draft-history.ts';
import { acknowledgeEditorSave, reconcileEditorExternalRead, type EditorBuffer } from '../studio/electron/renderer/features/documents/index.ts';
const original: EditorBuffer = {
  source: 'original',
  savedSource: 'original',
  baseHash: 'hash0',
};
const first = editMaterialDraft(original, 'first');
const second = editMaterialDraft(first, 'second');
const saved = acknowledgeEditorSave(second, second, {
  source: 'second',
  hash: 'hash1',
})!;
assert.equal(replayMaterialDraft(saved, 'undo').source, 'first');
assert.equal(
  replayMaterialDraft(replayMaterialDraft(saved, 'undo'), 'undo').source,
  'original',
);
assert.equal(
  replayMaterialDraft(replayMaterialDraft(saved, 'undo'), 'redo').source,
  'second',
);
assert.equal(replayMaterialDraft(saved, 'undo').savedSource, 'second');
assert.equal(
  materialHistoryAvailable(
    editMaterialDraft(replayMaterialDraft(saved, 'undo'), 'branch'),
  ).redo,
  false,
);
assert.equal(editMaterialDraft(second, second.source), second);
const disk = reconcileEditorExternalRead(saved, saved, {
  source: 'external',
  hash: 'hash2',
})!;
assert.deepEqual(materialHistoryAvailable(disk), { undo: false, redo: false });
const conflict = reconcileEditorExternalRead(first, first, {
  source: 'external',
  hash: 'hash2',
})!;
assert.equal(replayMaterialDraft(conflict, 'undo'), conflict);
assert.equal(editMaterialDraft(conflict, 'bad'), conflict);
const newer = editMaterialDraft(second, 'third');
const delayed = acknowledgeEditorSave(newer, second, {
  source: 'second',
  hash: 'hash1',
})!;
assert.equal(delayed.source, 'third');
assert.equal(replayMaterialDraft(delayed, 'undo').source, 'second');
let bounded = original;
for (let i = 0; i < 80; i++) bounded = editMaterialDraft(bounded, String(i));
assert.equal(bounded.materialHistory!.past.length, 64);
assert(bounded.materialHistory!.truncated);
bounded = editMaterialDraft(bounded, 'x'.repeat(9 * 1024 * 1024));
assert.equal(bounded.materialHistory!.past.length, 0);
assert.equal(
  replayMaterialDraft({ ...first, source: 'untracked' }, 'undo').source,
  'untracked',
);
console.log(
  'Material draft history passed: exact undo/redo, save preservation, branches, external/conflict isolation, late saves and bounded memory.',
);
