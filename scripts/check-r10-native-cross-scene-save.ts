import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const base = resolve('artifacts/r10-native-cross-scene-save-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const files = [
  'docs/testing/R10-NATIVE-CROSS-SCENE-SAVE-v1.json',
  'scripts/check-r10-native-cross-scene-save.ts',
  'crates/player/src/native_player.rs',
  'crates/player/src/native_player_scenes.rs',
  'crates/player/src/native_player_save.rs',
  'crates/player/src/native_player_scene_save_test.rs',
  'crates/player/src/native_player_worker.rs',
  'crates/player/src/native_player_worker_save_test.rs',
  'crates/player/src/native_player_persistence_dispatch.rs',
  'crates/player/src/storage/files.rs',
];
const before = Object.fromEntries(files.map((f) => [f, hash(f)]));
function run(
  binary: string,
  args: string[],
  name: string,
  env: Record<string, string> = {},
) {
  const result = spawnSync(binary, args, {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 120000,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
  writeFileSync(
    join(output, `${name}.txt`),
    `${result.stdout ?? ''}\n${result.stderr ?? ''}`,
  );
  if (result.status !== 0)
    writeFileSync(
      join(output, 'result.json'),
      JSON.stringify(
        {
          status: 'FAIL',
          phase: name,
          exitCode: result.status,
          error: String(result.error ?? result.stderr),
        },
        null,
        2,
      ),
    );
  assert.equal(
    result.status,
    0,
    `${name}: ${result.error ?? result.stderr ?? result.stdout}`,
  );
  return result.stdout;
}
const compiled = run(
  'cargo',
  [
    'test',
    '-p',
    'ai-game-player',
    '--bin',
    'ai-game-player',
    '--no-run',
    '--message-format=json',
  ],
  'compile',
)
  .split(/\r?\n/u)
  .filter(Boolean)
  .map((line) => JSON.parse(line));
const executable = compiled.find(
  (r) =>
    r.reason === 'compiler-artifact' &&
    r.target.name === 'ai-game-player' &&
    r.profile.test &&
    r.executable,
)?.executable;
assert.equal(typeof executable, 'string');
run(executable, ['cross_scene_save', '--nocapture'], 'cross-scene', {
  R10_SCENE_SAVE_EVIDENCE_DIR: output,
});
run(executable, ['native_player::persistence::', '--nocapture'], 'legacy-save');
run(
  executable,
  ['native_player_worker::save_tests::native_player_worker', '--nocapture'],
  'worker-regression',
);
const result = JSON.parse(
  readFileSync(join(output, 'cross-process/result.json'), 'utf8'),
);
assert.equal(result.status, 'PASS');
assert.notEqual(result.writerPid, result.readerPid);
assert.equal(result.fullCheckpointEqual, true);
const after = Object.fromEntries(files.map((f) => [f, hash(f)]));
assert.deepEqual(after, before);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      version: 'r10-native-cross-scene-save/1',
      status: 'PASS',
      sourceHashes: after,
      binaryHash: hash(executable),
      packageHash: hash(join(output, 'cross-process/player-package.json')),
      crossProcess: result,
      scope:
        'Fixed compiled Player package, separate writer/reader worker processes, SDK requestLoad from entry to saved target, canonical full checkpoint and presentation comparison',
      notCovered: [
        'normal authoring/export journey for this fixture',
        'Studio save interoperability',
        'OS input',
        'power loss',
        'performance qualification',
      ],
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status: 'PASS', output }));
