import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  readFileSync,
  symlinkSync,
  rmSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { prepareGameBuildOutput, GAME_BUILD_CLEANUP_OPTIONS, selectGameBuildOutput } from '../studio/workspace/game-build-output.ts';

const root = mkdtempSync(resolve('artifacts/build-output-'));
const bundle = join(root, 'out/windows-release/generated');
mkdirSync(bundle, { recursive: true });
writeFileSync(join(bundle, 'old.txt'), 'old derived artifact');
prepareGameBuildOutput(root, bundle);
assert(!existsSync(join(bundle, 'old.txt')));
assert(existsSync(join(bundle, 'game')));
for (const target of [
  root,
  join(root, 'out'),
  join(root, 'out/windows-release'),
  resolve(root, '..'),
  join(root, 'out/../source/pkg'),
]) {
  assert.throws(() => prepareGameBuildOutput(root, target), {
    code: 'BUILD_OUTPUT_UNSAFE',
  });
}
const outside = mkdtempSync(resolve('artifacts/build-output-untouched-'));
writeFileSync(join(outside, 'keep.txt'), 'keep');
symlinkSync(outside, join(root, 'out/link'), 'junction');
assert.throws(() => prepareGameBuildOutput(root, join(root, 'out/link/pkg')), {
  code: 'BUILD_OUTPUT_UNSAFE',
});
assert.equal(readFileSync(join(outside, 'keep.txt'), 'utf8'), 'keep');
for (const code of ['ENOTEMPTY', 'EBUSY', 'EPERM', 'EACCES']) {
  assert.throws(
    () =>
      prepareGameBuildOutput(root, bundle, (path, options) => {
        assert.equal(path, bundle);
        assert.deepEqual(options, GAME_BUILD_CLEANUP_OPTIONS);
        throw Object.assign(new Error('held output'), { code });
      }),
    { code: 'BUILD_OUTPUT_BUSY' },
  );
}
assert.throws(
  () =>
    prepareGameBuildOutput(root, bundle, () => {
      throw Object.assign(new Error('storage failure'), { code: 'EIO' });
    }),
  { code: 'EIO' },
);
prepareGameBuildOutput(root, bundle);
writeFileSync(join(bundle, 'held.txt'), 'previous package');
const relocated = selectGameBuildOutput(root, bundle, (path, options) => {
  if (path === bundle)
    throw Object.assign(new Error('held output'), { code: 'EPERM' });
  rmSync(path, options);
});
assert(relocated.relocated);
assert.notEqual(relocated.bundle, bundle);
assert(existsSync(join(relocated.bundle, 'game')));
assert.equal(
  readFileSync(join(bundle, 'held.txt'), 'utf8'),
  'previous package',
);
assert.throws(() => selectGameBuildOutput(root, join(root, 'out/link/pkg')), {
  code: 'BUILD_OUTPUT_UNSAFE',
});
console.log(
  JSON.stringify({
    result: 'passed',
    root,
    boundedRetryOptions: true,
    busyDiagnostic: true,
    outputScope: true,
    linkedOutputRejected: true,
    subsequentRecovery: true,
    injectedBusyErrors: true,
    busyOutputRelocatedWithoutPermissionChange: true,
  }),
);
