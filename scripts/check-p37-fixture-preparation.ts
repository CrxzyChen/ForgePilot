import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { lanternFixtures } from './fixtures/p37-external-lantern.ts';

const destination = mkdtempSync(join(tmpdir(), 'forgepilot-fixture-copy-'));
const run = () =>
  spawnSync(
    process.execPath,
    [resolve('scripts/prepare-p37-fixtures.ts'), resolve('.'), destination],
    { encoding: 'utf8', windowsHide: true },
  );
const first = run();
assert.equal(first.status, 0, first.stderr);
const report = JSON.parse(first.stdout);
assert.equal(report.files.length, 28);
assert.equal(report.network, false);
assert.equal(report.productBuildsCopied, false);
assert.equal(run().status, 0, 'Identical existing fixture should be reusable');
const corrupted = join(
  destination,
  lanternFixtures.glb.directory,
  'Lantern.glb',
);
writeFileSync(corrupted, 'keep-corrupt-evidence');
const rejected = run();
assert.notEqual(rejected.status, 0);
assert.match(rejected.stderr, /Existing fixture differs/);
assert.equal(readFileSync(corrupted, 'utf8'), 'keep-corrupt-evidence');
console.log(
  JSON.stringify({
    ok: true,
    copiedFiles: report.files.length,
    repeatedCopy: true,
    corruptTargetRejectedWithoutOverwrite: true,
    destination,
  }),
);
