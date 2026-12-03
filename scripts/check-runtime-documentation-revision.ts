import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runtimeProjectRevision, saveRuntimeInputLog, readRuntimeInputLog } from '../studio/runtime-host/runtime-input-log.ts';
const root = mkdtempSync(resolve('artifacts/documentation-revision-'));
const put = (path: string, value: string) =>
  writeFileSync(join(root, path), value);
for (const folder of ['docs', 'scripts', 'scenes', 'assets', 'settings'])
  mkdirSync(join(root, folder));
put('scripts/main.ts', 'export const value = 1;');
const initial = runtimeProjectRevision(root);
const log = saveRuntimeInputLog(root, {
  projectRevision: initial,
  sessionId: 'session:test',
  generation: 1,
  tick: 1,
  stateHash: 'test',
  request: { ticks: 1 },
});
put('PRODUCTION-CHECKLIST.md', 'Updated checklist');
put('STUDIO-BLOCKERS.md', 'New evidence');
put('docs/notes.md', 'Documentation');
assert.equal(runtimeProjectRevision(root), initial);
assert.equal(
  readRuntimeInputLog(root, log.inputLogId).inputLogId,
  log.inputLogId,
);
put('docs/notes.md', 'Revised documentation');
assert.equal(runtimeProjectRevision(root), initial);
const guarded = [
  'scripts/main.ts',
  'scenes/main.game.json',
  'assets/image.png',
  'assets/notes.md',
  'settings/project.json',
  'docs/runtime-data.json',
];
for (const file of guarded) {
  const before = runtimeProjectRevision(root);
  put(file, 'changed runtime input ' + file);
  assert.notEqual(runtimeProjectRevision(root), before, file);
  assert.throws(() => readRuntimeInputLog(root, log.inputLogId), {
    code: 'RUNTIME_INPUT_LOG_REVISION_CONFLICT',
  });
}
console.log(
  JSON.stringify({
    passed: true,
    root,
    guarded,
    documentationDoesNotInvalidate: true,
  }),
);
