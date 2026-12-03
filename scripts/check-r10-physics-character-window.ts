import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { authorCharacterWindowFixture } from './r10/physics-character-window-fixture.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';

const base = resolve('artifacts/r10-physics-character-window-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const binary = resolve('target/debug/ai-game-player.exe');
const files = [
  ...nativeRuntimeEvidenceSources(),
  ...readdirSync('crates/player/src', { recursive: true })
    .filter((p) => /\.(rs|wgsl)$/u.test(String(p)))
    .map((p) => join('crates/player/src', String(p))),
  binary,
  'target/debug/game-runtime.exe',
  'scripts/check-r10-physics-character-window.ts',
  'scripts/r10/physics-character-window-fixture.ts',
  'scripts/r10/physics-character-window-controls.py',
  'scripts/fixtures/read-rgba-capture.ts',
  'docs/testing/R10-PHYSICS-CHARACTER-WINDOW-v1.json',
];
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const fingerprint = () => Object.fromEntries(files.map((p) => [p, hash(p)]));
const hashes = fingerprint();
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const evidence: unknown[] = [];
function run(
  executable: string,
  args: string[],
  cwd: string,
  env = process.env,
  timeout = 45000,
) {
  const result = spawnSync(executable, args, {
    cwd,
    env,
    windowsHide: true,
    encoding: 'utf8',
    timeout,
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.equal(
    result.status,
    0,
    String(result.error ?? `${result.stdout}\n${result.stderr}`),
  );
  return result;
}
function capsulePixels(path: string) {
  const { width, height, pixels } = readRgbaCapture(path);
  let count = 0,
    x = 0,
    y = 0;
  for (let i = 0; i < width * height; i++) {
    const r = pixels[4 * i]!,
      g = pixels[4 * i + 1]!,
      b = pixels[4 * i + 2]!;
    if (g > 80 && b > 100 && r < g * 0.75) {
      count++;
      x += i % width;
      y += Math.floor(i / width);
    }
  }
  assert(count > 50, `Capsule absent from capture: ${count} pixels`);
  return { width, height, count, x: x / count, y: y / count };
}
try {
  for (const mode of ['auto', 'manual'] as const) {
    manager.closeProject();
    const { root } = manager.createProject({
      parentDirectory: output,
      directoryName: mode,
      name: `R10 character ${mode}`,
      preset: 'empty-2d',
      initializeGit: false,
    });
    authorCharacterWindowFixture(root, mode === 'auto');
    run(
      process.execPath,
      [
        resolve('node_modules/typescript/bin/tsc'),
        '--noEmit',
        '--strict',
        '--skipLibCheck',
        '--target',
        'es2022',
        '--module',
        'commonjs',
        join(root, 'scripts/game-sdk.d.ts'),
        join(root, 'scripts/character.ts'),
      ],
      output,
    );
    const build = await new StudioGameBuildService({
      projectRoot: root,
      runtimeExecutablePath: binary,
      engineVersion: 'test',
    }).build('development');
    const isolated = join(output, `${mode}-package`);
    cpSync(build.outputDirectory, isolated, { recursive: true });
    const player = join(isolated, build.executable);
    const packagePath = join(isolated, 'game/player-package.json');
    const env = {
      ...process.env,
      PATH: join(process.env.SystemRoot!, 'System32'),
      LOCALAPPDATA: join(output, 'host-data'),
    };
    const authoredHashes = Object.fromEntries(
      [
        'scripts/runtime.json',
        'scripts/character.ts',
        'scenes/main.game.json',
        'assets/capsule.obj',
        'assets/native-resources.json',
        'input/actions.json',
      ].map((p) => [p, hash(join(root, p))]),
    );
    if (mode === 'manual') {
      const controls = join(output, 'controls');
      const result = run(
        'python',
        [
          '-X',
          'utf8',
          resolve('scripts/r10/physics-character-window-controls.py'),
          player,
          packagePath,
          controls,
        ],
        output,
        process.env,
        90000,
      );
      const report = JSON.parse(
        readFileSync(join(controls, 'result.json'), 'utf8'),
      );
      assert.equal(report.status, 'PASS');
      evidence.push({
        mode,
        authoredHashes,
        packageSha256: hash(packagePath),
        binarySha256: hash(player),
        controls: report,
        stdout: result.stdout,
      });
      continue;
    }
    const session = await NativeProjectSession.open(
      root,
      resolve('target/debug/game-runtime.exe'),
      { observe: true, render: true },
    );
    let snapshot;
    try {
      for (let tick = 0; tick < 120; tick += 8)
        assert.equal(
          (await session.advance(Array.from({ length: 8 }, () => []))).failure,
          null,
        );
      snapshot = session.renderSnapshot(1, 0)!;
      assert(snapshot, JSON.stringify(session.renderDiagnostic));
      const observed = await session.observeNative([
        { object: 'fixture:body', component: 'instance:t' },
      ]);
      const position = (
        observed.components[0]!.component!.value as {
          position: { x: number; y: number; z: number };
        }
      ).position;
      assert(
        position.x > 0.5 &&
          position.x <= 0.67 &&
          position.y > 0.7 &&
          position.y < 0.8 &&
          position.z > 1 &&
          position.z < 1.3,
        JSON.stringify(position),
      );
      writeFileSync(
        join(output, 'host-observation.json'),
        JSON.stringify(observed),
      );
      writeFileSync(
        join(output, 'host-snapshot.json'),
        JSON.stringify(snapshot),
      );
    } finally {
      await session.close();
    }
    const request = join(output, 'request.json');
    writeFileSync(request, JSON.stringify({ ticks: 120, inputs: [] }));
    const observation = join(output, 'player-observation.json');
    run(
      player,
      [
        '--package',
        packagePath,
        '--observe-runtime',
        observation,
        '--request',
        request,
      ],
      isolated,
      env,
    );
    const observed = JSON.parse(readFileSync(observation, 'utf8'));
    assert.deepEqual(observed.renderSnapshot.payload, snapshot.payload);
    const captures = [];
    for (const tick of [1, 120]) {
      const capture = join(output, `tick-${tick}.png`);
      const result = run(
        player,
        [
          '--package',
          packagePath,
          '--smoke',
          '3',
          '--smoke-tick',
          String(tick),
          '--smoke-capture',
          capture,
        ],
        isolated,
        env,
      );
      writeFileSync(join(output, `tick-${tick}.stdout.json`), result.stdout);
      writeFileSync(join(output, `tick-${tick}.stderr.txt`), result.stderr);
      const smoke = JSON.parse(result.stdout);
      assert.equal(smoke.renderer, 'wgpu-surface');
      assert.equal(smoke.ticksExecuted, tick);
      assert(smoke.framesPresented >= 3 && smoke.capturedGpuFrame);
      assert.equal(smoke.drawableCount, 3);
      captures.push({
        tick,
        capture,
        sha256: hash(capture),
        smoke,
        pixels: capsulePixels(capture),
      });
    }
    assert(
      Math.hypot(
        captures[0]!.pixels.x - captures[1]!.pixels.x,
        captures[0]!.pixels.y - captures[1]!.pixels.y,
      ) > 10,
    );
    evidence.push({
      mode,
      authoredHashes,
      packageSha256: hash(packagePath),
      binarySha256: hash(player),
      captures,
    });
  }
  assert.deepEqual(fingerprint(), hashes);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        hashes,
        evidence,
        visualReview: 'PENDING',
        scope:
          'Actual GPU surfaces and posted-message pause/step/resume/replay; no OS-input or performance qualification.',
      },
      null,
      2,
    ),
  );
  console.log('PASS character window and controls', output);
} catch (error) {
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'FAIL',
        qualification: 'NOT_RUN',
        hashes,
        evidence,
        error: String(error),
      },
      null,
      2,
    ),
  );
  throw error;
}
