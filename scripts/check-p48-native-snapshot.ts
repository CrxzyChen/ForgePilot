import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { queryAnimationImport } from '../studio/animation/animation-import-query.ts';
const input = process.argv[2];
assert(
  input,
  'Pass an isolated persisted snapshot root from check-p48-animation-glb.ts',
);
const original = resolve(input);
const folders = readdirSync(resolve(original, 'models/imports')).filter((n) =>
  /^animation-[a-f0-9]{32}$/.test(n),
);
assert.equal(folders.length, 1);
const descriptorPath = `models/imports/${folders[0]}/animation.import.json`;
queryAnimationImport(
  original,
  {
    descriptorPath,
    expectedDescriptorHash: createHash('sha256')
      .update(readFileSync(resolve(original, descriptorPath)))
      .digest('hex'),
  },
  resolve('target/debug/ai-game-player.exe'),
);
const root = mkdtempSync(resolve('artifacts/p48-native-snapshot-'));
cpSync(resolve(original, 'models'), resolve(root, 'models'), {
  recursive: true,
});
const run = spawnSync(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    'animation_snapshot::tests::verifies_persisted_snapshot',
    '--',
    '--ignored',
    '--nocapture',
  ],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: {
      ...process.env,
      AIGAME_SNAPSHOT_ROOT: root,
      AIGAME_SNAPSHOT_PATH: descriptorPath,
    },
  },
);
assert.equal(run.status, 0, run.stdout + run.stderr);
console.log(
  `PASS TS rebuilt/native verified snapshot, wrong identity and changed source rejection, restored integrity: ${root}`,
);
