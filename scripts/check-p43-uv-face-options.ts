import assert from 'node:assert/strict';
import { uvFaceOptions } from '../studio/electron/renderer/uv-face-options.ts';
const faces = Array.from({ length: 2201 }, (_, index) => ({
  id: `face:${index}`,
  original: index,
}));
const before = JSON.stringify(faces);
for (const selected of [
  'face:0',
  'face:99',
  'face:100',
  'face:2000',
  'face:2200',
]) {
  for (const search of ['', selected, 'no-match']) {
    const options = uvFaceOptions(faces, search, selected);
    assert(options.some((face) => face.id === selected));
    assert.equal(options.filter((face) => face.id === selected).length, 1);
    assert(options.length <= 101);
    assert.strictEqual(
      options.find((face) => face.id === selected),
      faces.find((face) => face.id === selected),
    );
  }
}
assert.equal(uvFaceOptions(faces, '', 'face:deleted').length, 100);
assert(
  !uvFaceOptions(faces, '', 'face:deleted').some(
    (face) => face.id === 'face:deleted',
  ),
);
assert.deepEqual(uvFaceOptions(faces, 'no-match', ''), []);
assert.deepEqual(uvFaceOptions([], '', 'face:0'), []);
assert.equal(JSON.stringify(faces), before);
console.log(
  'UV options: bounded search, retained late selection, no duplicate or stale target, source unchanged.',
);
