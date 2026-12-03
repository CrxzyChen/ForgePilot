import assert from 'node:assert/strict';
import {
  cpSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';

assert(
  process.argv[2],
  'Pass a project produced by check-r10-native-spatial-project.ts',
);
const base = resolve('artifacts/r10-native-spatial-player-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const root = join(output, 'project');
cpSync(resolve(process.argv[2]), root, { recursive: true });
assert.equal(
  JSON.parse(readFileSync(join(root, 'scripts/runtime.json'), 'utf8'))
    .version,
  'game-project/6',
);
const sceneFile = join(root, 'scenes/main.game.json');
const scene = JSON.parse(readFileSync(sceneFile, 'utf8'));
assert.equal(scene.objects.length, 3);
scene.objects.forEach(
  (
    o: { components: Array<{ type: string; data: Record<string, unknown> }> },
    i: number,
  ) => {
    o.components.find((c) => c.type === 'render:shape2d')!.data.color = [
      '#ff5555',
      '#55ff55',
      '#5555ff',
    ][i];
  },
);
scene.objects.push({
  id: 'spatial:camera',
  name: 'Camera',
  parentId: null,
  enabled: true,
  visible: true,
  locked: false,
  order: 3,
  components: [
    {
      id: 'instance:t',
      type: 'core:transform2d',
      enabled: true,
      data: { position: { x: 15, y: 0 }, rotation: 0, scale: { x: 1, y: 1 } },
    },
    {
      id: 'instance:c',
      type: 'render:camera2d',
      enabled: true,
      data: { zoom: 0.5, primary: true, clearColor: '#101820' },
    },
  ],
});
writeFileSync(sceneFile, JSON.stringify(scene));
const files = [
  'crates/player/src/native_player.rs',
  'crates/player/src/native_player_worker.rs',
  'crates/player/src/main.rs',
  'crates/engine-runtime/src/admission/mod.rs',
  'crates/engine-script-quickjs/src/world_bindings/spatial_binding.rs',
  'scripts/check-r10-native-spatial-player.ts',
  'docs/testing/R10-NATIVE-SPATIAL-PLAYER-v1.json',
  'target/debug/ai-game-player.exe',
  'target/debug/game-runtime.exe',
  sceneFile,
  join(root, 'scripts/spatial.ts'),
  join(root, 'scripts/runtime.json'),
];
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const hashes = Object.fromEntries(files.map((p) => [p, hash(p)]));
const built = await new StudioGameBuildService({
  projectRoot: root,
  runtimeExecutablePath: resolve('target/debug/ai-game-player.exe'),
  engineVersion: 'test',
}).build('development');
const isolated = mkdtempSync(join(tmpdir(), 'r10-spatial-player-'));
const binary = join(isolated, 'Player.exe');
const packageFile = join(isolated, 'player-package.json');
copyFileSync(join(built.outputDirectory, built.executable), binary);
copyFileSync(
  join(built.outputDirectory, 'game/player-package.json'),
  packageFile,
);
const capsule = JSON.parse(readFileSync(packageFile, 'utf8'));
assert.equal(capsule.runtime.native.program.spatial, 'shape2d-snapshot/2');
const request = join(isolated, 'request.json');
writeFileSync(request, JSON.stringify({ ticks: 4, inputs: [] }));
function player(args: string[], name: string, success = true) {
  const r = spawnSync(binary, ['--package', packageFile, ...args], {
    cwd: isolated,
    windowsHide: true,
    encoding: 'utf8',
    timeout: 45000,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, PATH: join(process.env.SystemRoot!, 'System32') },
  });
  writeFileSync(join(output, `${name}.txt`), r.stdout + r.stderr);
  assert.equal(r.error, undefined, String(r.error));
  if (success) assert.equal(r.status, 0, r.stdout + r.stderr);
  else assert.notEqual(r.status, 0);
  return r;
}
const runs: Array<{
  checkpoint: unknown;
  renderSnapshot: { payload: unknown; sessionId: string };
  tick: number;
  work: { moduleCompilations: number };
}> = [];
for (let i = 0; i < 3; i++) {
  const path = join(output, `observed-${i}.json`);
  player(['--observe-runtime', path, '--request', request], `run-${i}`);
  const observed = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(observed.tick, 4);
  assert.equal(observed.checkpoint.version, 5);
  assert.equal(observed.work.moduleCompilations, 1);
  if (runs.length) {
    assert.deepEqual(observed.checkpoint, runs[0].checkpoint);
    assert.deepEqual(
      observed.renderSnapshot.payload,
      runs[0].renderSnapshot.payload,
    );
    assert.notEqual(
      observed.renderSnapshot.sessionId,
      runs[0].renderSnapshot.sessionId,
    );
  }
  runs.push(observed);
}
const session = await NativeProjectSession.open(
  root,
  resolve('target/debug/game-runtime.exe'),
  { render: true },
);
try {
  const result = await session.advance([[], [], [], []]);
  assert.equal(result.failure, null);
  assert.deepEqual(await session.checkpoint(), runs[0].checkpoint);
  assert.deepEqual(
    session.renderSnapshot(1, 0)!.payload,
    runs[0].renderSnapshot.payload,
  );
} finally {
  await session.close();
}
const bad = structuredClone(capsule);
bad.runtime.native.program.spatial = 'unknown/1';
writeFileSync(packageFile, JSON.stringify(bad));
assert.match(
  player(['--verify'], 'bad-mode', false).stderr,
  /NATIVE_PLAYER_PROGRAM_INVALID/,
);
delete bad.runtime.native.program.spatial;
writeFileSync(packageFile, JSON.stringify(bad));
assert.match(
  player(
    [
      '--observe-runtime',
      join(output, 'missing-mode.json'),
      '--request',
      request,
    ],
    'missing-mode',
    false,
  ).stderr,
  /missing spatial SDK/,
);
writeFileSync(packageFile, JSON.stringify(capsule));
const capture = join(output, 'player.png');
const smoke = JSON.parse(
  player(
    ['--smoke', '3', '--smoke-tick', '4', '--smoke-capture', capture],
    'smoke',
  ).stdout,
);
assert.equal(smoke.ok, true);
assert.equal(smoke.renderer, 'wgpu-surface');
assert.equal(smoke.ticksExecuted, 4);
assert(smoke.framesPresented >= 3);
assert.equal(smoke.drawableCount, 3);
assert.equal(smoke.capturedGpuFrame, true);
assert(files.every((p) => hashes[p] === hash(p)));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      scope:
        'Development isolated executable, 3 process/Studio checkpoint and render parity, real GPU window smoke; not release/performance or clean machine',
      built,
      isolated,
      smoke,
      capture,
      hashes,
      hashesVerified: true,
    },
    null,
    2,
  ),
);
console.log('PASS spatial Player', output);
