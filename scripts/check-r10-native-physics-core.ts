import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
const base = resolve('artifacts/r10-native-physics-core-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const hash = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');
const files = [
  'Cargo.toml',
  'Cargo.lock',
  'crates/servers/physics/Cargo.toml',
  'crates/servers/physics/src/lib.rs',
  'crates/servers/physics/src/tests.rs',
  'crates/servers/physics/src/checkpoint.rs',
  'crates/servers/physics/src/events.rs',
  'crates/servers/physics/src/queries.rs',
  'crates/servers/physics/src/query_tests.rs',
  'crates/servers/physics/src/character.rs',
  'crates/servers/physics/src/character_tests.rs',
  'docs/testing/R10-PHYSICS-CHARACTER-v1.json',
  'docs/testing/R10-PHYSICS-QUERIES-v1.json',
  'docs/testing/R10-PHYSICS-EVENTS-v1.json',
  'docs/testing/R10-PHYSICS-CHECKPOINT-v1.json',
  'crates/player/Cargo.toml',
  'docs/testing/R10-NATIVE-PHYSICS-CORE-v1.json',
  'scripts/check-r10-native-physics-core.ts',
  ...readdirSync('crates/player/src')
    .filter((f) => f.endsWith('.rs'))
    .map((f) => `crates/player/src/${f}`),
];
const sources = Object.fromEntries(files.map((f) => [f, hash(f)]));
const checks: Array<{ name: string; passed: number; ignored: number }> = [];
function run(args: string[], name: string, env: Record<string, string> = {}) {
  const result = spawnSync('cargo', args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 300000,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
  writeFileSync(
    join(output, `${name}.txt`),
    `${result.stdout ?? ''}\n${result.stderr ?? ''}`,
  );
  assert.equal(result.status, 0, `${name}: ${result.error ?? result.stderr}`);
  const count = result.stdout.match(
    /test result: ok\. (\d+) passed; 0 failed; (\d+) ignored/u,
  );
  assert(count && Number(count[1]) > 0, `${name}: no executed tests`);
  checks.push({ name, passed: Number(count[1]), ignored: Number(count[2]) });
}
try {
  run(['test', '--locked', '-p', 'ai-game-physics'], 'physics-core');
  assert.equal(checks[0].passed, 21);
  assert.equal(checks[0].ignored, 0);
  run(
    ['test', '--locked', '-p', 'ai-game-player', '--bin', 'ai-game-player'],
    'player-unit-regression',
  );
  run(
    [
      'test',
      '--locked',
      '-p',
      'ai-game-player',
      '--bin',
      'ai-game-player',
      'affine_camera3d::gpu_tests::affine_camera_gpu_preserves_projected_geometry',
      '--',
      '--exact',
      '--ignored',
      '--nocapture',
    ],
    'affine-gpu',
    { AIGAME_AFFINE_CAMERA_ARTIFACTS: join(output, 'gpu') },
  );
  assert.equal(checks[2].passed, 1);
  assert.equal(checks[2].ignored, 0);
  const gpu = JSON.parse(
    readFileSync(join(output, 'gpu/gpu-result.json'), 'utf8'),
  );
  assert.equal(gpu.status, 'PASS');
  assert.deepEqual(Object.fromEntries(files.map((f) => [f, hash(f)])), sources);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        version: 'r10-native-physics-core/1',
        status: 'PASS',
        sources,
        checks,
        gpu,
        scope:
          'Engine-owned 2D/3D adapter core plus Player unit/math/GPU regression for shared glam upgrade',
        notCovered: [
          'guest SDK integration',
          'physics save integration',
          'guest event/query consumption and character component integration',
          'full Player ignored fixture suite',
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
      { status: 'FAIL', sources, checks, error: String(error) },
      null,
      2,
    ),
  );
  throw error;
}
