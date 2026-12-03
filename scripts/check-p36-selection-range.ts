import assert from 'node:assert/strict';
import { modelSelectionRange } from '../studio/electron/renderer/model-selection-range.ts';
const visible = ['part:a', 'part:b', 'part:c', 'part:d'];
assert.deepEqual(modelSelectionRange(visible, 'part:b', 'part:d'), [
  'part:b',
  'part:c',
  'part:d',
]);
assert.deepEqual(modelSelectionRange(visible, 'part:d', 'part:b'), [
  'part:c',
  'part:d',
  'part:b',
]);
assert.deepEqual(modelSelectionRange(visible, 'part:missing', 'part:b'), [
  'part:b',
]);
assert.deepEqual(modelSelectionRange(visible, 'part:b', 'part:missing'), []);
assert.deepEqual(
  modelSelectionRange(visible, 'part:b', 'part:c', ['part:a', 'part:b']),
  ['part:a', 'part:b', 'part:c'],
);
assert.deepEqual(visible, ['part:a', 'part:b', 'part:c', 'part:d']);
console.log(
  'PASS selection range: bidirectional, active target, additive, missing anchor, immutable',
);
