import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const base = resolve('artifacts/r10-native-worker-recovery-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const hash = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');
const files = [
  'docs/testing/R10-NATIVE-WORKER-RECOVERY-v1.json',
  'scripts/check-r10-native-worker-recovery.ts',
  'crates/player/src/storage/files.rs',
  'crates/player/src/native_player_worker_recovery_test.rs',
  'crates/player/src/native_player.rs',
  'crates/player/src/native_player_save.rs',
  'crates/player/src/native_player_worker.rs',
  'crates/player/src/native_player_worker_save_test.rs',
  'crates/player/src/native_player_persistence_dispatch.rs',
];
const sources = Object.fromEntries(files.map((file) => [file, hash(file)]));
const tests: Array<{ filter: string; passed: number }> = [];
function run(binary: string, args: string[], name: string) {
  const result = spawnSync(binary, args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 180000,
    maxBuffer: 16 * 1024 * 1024,
  });
  writeFileSync(
    join(output, `${name}.txt`),
    `${result.stdout ?? ''}\n${result.stderr ?? ''}`,
  );
  assert.equal(result.status, 0, `${name}: ${result.error ?? result.stderr}`);
  return result.stdout;
}
try {
  const messages = run(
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
  const executable = messages.find(
    (m) =>
      m.reason === 'compiler-artifact' &&
      m.target.name === 'ai-game-player' &&
      m.profile.test &&
      m.executable,
  )?.executable;
  assert.equal(typeof executable, 'string');
  for (const [filter, expected, name] of [
    ['recovery_tests::worker_recovery', 2, 'recovery'],
    ['native_player::tests::native_worker_', 3, 'lifecycle'],
    ['native_player::persistence::', 3, 'native-save-regression'],
    [
      'native_player_worker::save_tests::native_player_worker',
      6,
      'worker-regression',
    ],
  ] as const) {
    const log = run(
      executable,
      [filter, '--test-threads=1', '--nocapture'],
      name,
    );
    assert(
      log.includes(`test result: ok. ${expected} passed; 0 failed; 0 ignored;`),
      log,
    );
    tests.push({ filter, passed: expected });
  }
  assert.deepEqual(
    Object.fromEntries(files.map((file) => [file, hash(file)])),
    sources,
  );
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        version: 'r10-native-worker-recovery/1',
        status: 'PASS',
        sources,
        binaryHash: hash(executable),
        tests,
        scope:
          'Production Worker retained after failed Tick; explicit host checkpoint load and deterministic continuation; cancellation and panic regressions',
        notCovered: [
          'window recovery UI',
          'automatic failed-Worker rebuild',
          'power loss',
          'real disk exhaustion',
          'OS crash',
          'performance qualification',
        ],
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ status: 'PASS', output }));
} catch (error) {
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      { status: 'FAIL', sources, tests, error: String(error) },
      null,
      2,
    ),
  );
  throw error;
}
