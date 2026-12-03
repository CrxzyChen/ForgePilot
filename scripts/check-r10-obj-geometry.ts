import assert from 'node:assert/strict';
import { parseObj, OBJ_LIMITS } from '../studio/electron/renderer/obj-geometry.ts';
const points = 'v 0 0 0\nv 1 0 0\nv 0 1 0\n';
const positive = parseObj(points + 'f 1 2 3\n');
assert.deepEqual(parseObj(points + 'f -3 -2 -1\n'), positive);
assert.equal(positive.length, 18);
for (const face of ['f 0 2 3', 'f 1 2 4', 'f -4 -2 -1', 'f 1.5 2 3'])
  assert.throws(() => parseObj(points + face), /index/iu);
for (const value of ['NaN', 'Infinity', '1e100'])
  assert.throws(
    () => parseObj(`v ${value} 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3`),
    /vector/iu,
  );
assert.throws(
  () => parseObj(' '.repeat(OBJ_LIMITS.sourceBytes + 1)),
  /source budget/u,
);
assert.throws(
  () => parseObj('v 0 0 0\n'.repeat(OBJ_LIMITS.records + 1)),
  /position budget/u,
);
assert.throws(
  () => parseObj(points + 'f 1 2 3\n'.repeat(OBJ_LIMITS.vertices / 3 + 1)),
  /vertex budget/u,
);
assert.equal(
  parseObj(points + 'f 1 2 3\n'.repeat(OBJ_LIMITS.vertices / 3)).length,
  OBJ_LIMITS.vertices * 6,
);
console.log(
  'PASS OBJ geometry: negative indices, malformed numbers/indices, source/records/expanded budgets and exact boundary',
);
