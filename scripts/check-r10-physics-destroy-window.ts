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

const base = resolve('artifacts/r10-physics-destroy-window-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const binary = resolve('target/debug/ai-game-player.exe');
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const files = [
  ...nativeRuntimeEvidenceSources(),
  ...['crates/player/src', 'studio/project', 'studio/workspace'].flatMap(
    (dir) =>
      readdirSync(dir, { recursive: true })
        .filter((p) => /\.(rs|wgsl|ts)$/u.test(String(p)))
        .map((p) => join(dir, String(p))),
  ),
  binary,
  'target/debug/game-runtime.exe',
  'scripts/check-r10-physics-destroy-window.ts',
  'scripts/r10/physics-character-window-fixture.ts',
  'scripts/fixtures/read-rgba-capture.ts',
  'sdk/game-sdk/game-sdk.d.ts',
  'docs/testing/R10-PHYSICS-DESTROY-WINDOW-v1.json',
];
const fingerprint = () => Object.fromEntries(files.map((p) => [p, hash(p)]));
const hashes = fingerprint();
const captures: unknown[] = [];
function run(exe: string, args: string[], cwd: string, env = process.env) {
  const child = spawnSync(exe, args, {
    cwd,
    env,
    windowsHide: true,
    encoding: 'utf8',
    timeout: 45000,
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.equal(
    child.status,
    0,
    String(child.error ?? `${child.stdout}\n${child.stderr}`),
  );
  return child;
}
try {
  const manager = new ProjectManager({
    templateRoot: resolve('templates'),
    storageDirectory: join(output, 'studio'),
    engineVersion: 'test',
  });
  const { root } = manager.createProject({
    parentDirectory: output,
    directoryName: 'project',
    name: 'R10 physical destruction',
    preset: 'empty-2d',
    initializeGit: false,
  });
  authorCharacterWindowFixture(root, false);
  writeFileSync(
    join(root, 'scripts/character.ts'),
    `import {defineSystem} from '@aigame/sdk';
export const run=defineSystem({onFixedUpdate(ctx){
 if(!ctx.destroyPhysicsObject||!ctx.queryPhysicsSnapshot)throw Error('physics SDK missing');
 const hits=ctx.queryPhysicsSnapshot({kind:'overlap',dimension:'3d',position:[0,0,0],shape:{kind:'box',halfExtents:[30,30,30]},limit:3}).hits.map(h=>h.body).sort();
 const expected=ctx.tick<=4?['fixture:body','fixture:floor','fixture:wall']:ctx.tick<=6?['fixture:floor','fixture:wall']:['fixture:floor'];
 if(JSON.stringify(hits)!==JSON.stringify(expected))throw Error('solver lifecycle');
 if(ctx.tick===4)ctx.destroyPhysicsObject('fixture:body');
 if(ctx.tick===6)ctx.destroyPhysicsObject('fixture:wall');
}});`,
  );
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
  const authoredHashes = Object.fromEntries(
    [
      'scripts/runtime.json',
      'scripts/game-sdk.d.ts',
      'scripts/character.ts',
      'scenes/main.game.json',
      'assets/capsule.obj',
      'assets/native-resources.json',
      'input/actions.json',
    ].map((p) => [p, hash(join(root, p))]),
  );
  const build = await new StudioGameBuildService({
    projectRoot: root,
    runtimeExecutablePath: binary,
    engineVersion: 'test',
  }).build('development');
  const isolated = join(output, 'package');
  cpSync(build.outputDirectory, isolated, { recursive: true });
  const player = join(isolated, build.executable),
    packagePath = join(isolated, 'game/player-package.json');
  const env = {
    ...process.env,
    PATH: join(process.env.SystemRoot!, 'System32'),
    LOCALAPPDATA: join(output, 'host-data'),
  };
  const session = await NativeProjectSession.open(
    root,
    resolve('target/debug/game-runtime.exe'),
    { observe: true, render: true },
  );
  let snapshot;
  try {
    assert.equal(
      (await session.advance(Array.from({ length: 8 }, () => []))).failure,
      null,
    );
    snapshot = session.renderSnapshot(1, 0)!;
    assert(snapshot, JSON.stringify(session.renderDiagnostic));
    const observed = await session.observeNative(
      ['fixture:body', 'fixture:wall', 'fixture:wall-visual'].map((object) => ({
        object,
        component: 'instance:t',
      })),
    );
    assert(
      observed.components.every(
        (row) => row.component === null && !row.objectExists,
      ),
    );
    writeFileSync(
      join(output, 'host-observation.json'),
      JSON.stringify(observed),
    );
    writeFileSync(join(output, 'host-snapshot.json'), JSON.stringify(snapshot));
  } finally {
    await session.close();
  }
  const request = join(output, 'request.json'),
    observation = join(output, 'player-observation.json');
  writeFileSync(request, JSON.stringify({ ticks: 8, inputs: [] }));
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
  for (const [tick, drawables] of [
    [1, 3],
    [5, 2],
    [8, 1],
  ] as const) {
    const capture = join(output, `tick-${tick}.png`);
    const child = run(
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
    writeFileSync(join(output, `tick-${tick}.stdout.json`), child.stdout);
    writeFileSync(join(output, `tick-${tick}.stderr.txt`), child.stderr);
    const smoke = JSON.parse(child.stdout);
    assert.equal(smoke.renderer, 'wgpu-surface');
    assert.equal(smoke.ticksExecuted, tick);
    assert(smoke.framesPresented >= 3 && smoke.capturedGpuFrame);
    assert.equal(smoke.drawableCount, drawables);
    const { width, height, pixels } = readRgbaCapture(capture);
    let cyan = 0,
      orange = 0;
    for (let i = 0; i < width * height; i++) {
      const r = pixels[4 * i]!,
        g = pixels[4 * i + 1]!,
        b = pixels[4 * i + 2]!;
      if (g > 80 && b > 100 && r < g * 0.75) cyan++;
      if (r > 100 && g > 70 && b < g * 0.9 && r > g * 1.1) orange++;
    }
    if (tick === 1) assert(cyan > 50);
    else assert.equal(cyan, 0);
    if (tick < 8) assert(orange > 50);
    else assert.equal(orange, 0);
    captures.push({
      tick,
      capture,
      sha256: hash(capture),
      smoke,
      pixels: { width, height, cyan, orange },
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
        authoredHashes,
        packageSha256: hash(packagePath),
        binarySha256: hash(player),
        captures,
        visualReview: 'PENDING',
        scope:
          'Actual 3D destruction GPU surfaces and host/Player final render parity; physical birth, saves and performance remain unqualified.',
      },
      null,
      2,
    ),
  );
  console.log('PASS physical destruction window', output);
} catch (error) {
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'FAIL',
        qualification: 'NOT_RUN',
        hashes,
        captures,
        error: String(error),
      },
      null,
      2,
    ),
  );
  throw error;
}
