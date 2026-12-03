import assert from 'node:assert/strict';
import { readImportCopyOrigin } from '../studio/model/model-import-origin.ts';
const origin = {
  kind: 'independent-copy',
  importId: 'import:original',
  modelId: 'model:original',
  resourceId: 'asset:original',
  descriptorHash: 'a'.repeat(64),
};
assert.equal(readImportCopyOrigin(undefined, 'import:copy'), undefined);
assert.deepEqual(readImportCopyOrigin(origin, 'import:copy'), origin);
assert.notEqual(readImportCopyOrigin(origin, 'import:copy'), origin);
for (const invalid of [
  null,
  [],
  {},
  { ...origin, kind: 'linked' },
  { ...origin, importId: 'import:copy' },
  { ...origin, modelId: '../secret' },
  { ...origin, descriptorHash: 'bad' },
  { ...origin, sourcePath: 'secret' },
]) {
  assert.throws(
    () => readImportCopyOrigin(invalid, 'import:copy'),
    /origin receipt/,
  );
}
console.log(
  'PASS bounded, detached import-copy origin receipt; invalid metadata and self-origin rejected.',
);
