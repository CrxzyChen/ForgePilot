import assert from 'node:assert/strict';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { replaceFileAtomically } from '../studio/workspace/atomic-rename.ts';
const evidence = mkdtempSync(resolve('artifacts/atomic-rename-'));
const target = join(evidence, 'source.json'),
  temporary = join(evidence, 'candidate.tmp');
writeFileSync(target, 'before');
writeFileSync(temporary, 'after');
let attempts = 0;
const delays: number[] = [];
const sharing = Object.assign(new Error('sharing violation'), {
  code: 'EPERM',
});
replaceFileAtomically(temporary, target, {
  platform: 'win32',
  rename: (from, to) => {
    if (++attempts < 3) throw sharing;
    renameSync(from, to);
  },
  wait: (ms) => {
    delays.push(ms);
    assert.equal(readFileSync(target, 'utf8'), 'before');
    assert.equal(readFileSync(temporary, 'utf8'), 'after');
  },
});
assert.equal(readFileSync(target, 'utf8'), 'after');
assert(!existsSync(temporary));
assert.equal(attempts, 3);
assert.deepEqual(delays, [5, 10]);
for (const code of ['EPERM', 'EACCES', 'EBUSY', 'ENOENT', 'ENOSPC'])
  for (const platform of ['win32', 'linux']) {
    const failure = Object.assign(new Error(code), { code });
    attempts = 0;
    const waits: number[] = [];
    writeFileSync(temporary, 'uncommitted');
    assert.throws(
      () =>
        replaceFileAtomically(temporary, target, {
          platform,
          rename: () => {
            attempts++;
            throw failure;
          },
          wait: (ms) => waits.push(ms),
        }),
      (error) => error === failure,
    );
    const retries =
      platform === 'win32' && ['EPERM', 'EACCES', 'EBUSY'].includes(code);
    assert.equal(attempts, retries ? 5 : 1);
    assert.equal(
      waits.reduce((a, b) => a + b, 0),
      retries ? 75 : 0,
    );
    assert.equal(readFileSync(target, 'utf8'), 'after');
    assert.equal(readFileSync(temporary, 'utf8'), 'uncommitted');
  }
writeFileSync(
  join(evidence, 'result.json'),
  JSON.stringify({
    status: 'PASS',
    targetRemainsPresent: true,
    boundedBackoffMs: 75,
    permanentErrorPreserved: true,
  }),
);
console.log(
  'PASS atomic replacement, transient Windows retries, bounded failure and target preservation: ' +
    evidence,
);
