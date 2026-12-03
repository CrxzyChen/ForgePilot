import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const base = resolve('artifacts/r10-player-save-io-faults-v3');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const hash = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');
const files = [
  'docs/testing/R10-PLAYER-SAVE-IO-FAULTS-v3.json',
  'scripts/check-r10-player-save-io-faults.ts',
  'crates/player/src/storage/files.rs',
  'crates/player/src/player_save_tests.rs',
  'crates/player/src/native_player.rs',
  'crates/player/src/native_player_save.rs',
  'crates/player/src/native_player_physics_save_tests.rs',
  'docs/testing/R10-PHYSICS-PLAYER-SAVE-v1.json',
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
    ['storage::files::tests', 3, 'io-faults'],
    ['native_player::persistence::', 8, 'native-save-regression'],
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
  const faultCases = readFileSync(join(output, 'io-faults.txt'), 'utf8')
    .split(/\r?\n/u)
    .filter((line) => line.includes('"originalPreserved"'))
    .map((line) => JSON.parse(line.slice(line.indexOf('{'))));
  assert.equal(faultCases.length, 4);
  const sdkFaultCases = readFileSync(join(output, 'io-faults.txt'), 'utf8')
    .split(/\r?\n/u)
    .filter((line) => line.includes('"sdkFaultStages"'))
    .map((line) => JSON.parse(line.slice(line.indexOf('{'))));
  assert.equal(sdkFaultCases.length, 4);
  assert.deepEqual(
    Object.fromEntries(files.map((file) => [file, hash(file)])),
    sources,
  );
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        version: 'r10-player-save-io-faults/3',
        status: 'PASS',
        sources,
        binaryHash: hash(executable),
        tests,
        faultCases,
        sdkFaultCases,
        scope:
          'Actual Rust save files with test-only thread-local injected I/O errors; native and Worker save regression',
        notCovered: [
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
