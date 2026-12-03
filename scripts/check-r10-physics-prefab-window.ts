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

const base = resolve('artifacts/r10-physics-prefab-window-v1');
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
  'scripts/check-r10-physics-prefab-window.ts',
  'scripts/r10/physics-character-window-fixture.ts',
  'scripts/fixtures/read-rgba-capture.ts',
  'sdk/game-sdk/game-sdk.d.ts',
  'docs/testing/R10-PHYSICS-PREFAB-WINDOW-v1.json',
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
    name: 'R10 physical prefab lifecycle',
    preset: 'empty-2d',
    initializeGit: false,
  });
  authorCharacterWindowFixture(root, false);
  const scenePath = join(root, 'scenes/main.game.json');
  const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
  const body = scene.objects.find(
    (o: { id: string }) => o.id === 'fixture:body',
  );
  scene.objects = scene.objects.filter(
    (o: { id: string }) => o.id !== 'fixture:body',
  );
  writeFileSync(scenePath, JSON.stringify(scene));
  mkdirSync(join(root, 'prefabs'), { recursive: true });
  writeFileSync(
    join(root, 'prefabs/body.prefab.json'),
    JSON.stringify({
      schemaVersion: '2.0.0-alpha.1',
      id: 'asset:body',
      name: 'Capsule',
      rootObjectIds: ['fixture:body'],
      objects: [body],
    }),
  );
  const manifestPath = join(root, 'scripts/runtime.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.prefabs = ['prefabs/body.prefab.json'];
  manifest.physics_prefabs = 'native-physics-prefabs/1';
  manifest.systems[0].writable = [];
  writeFileSync(manifestPath, JSON.stringify(manifest));
  writeFileSync(
    join(root, 'scripts/character.ts'),
    `import {defineSystem} from '@aigame/sdk';
export const run=defineSystem({onFixedUpdate(ctx){
 if(!ctx.instantiatePhysicsPrefab||!ctx.moveCharacter||!ctx.destroyPhysicsObject||!ctx.queryPhysicsSnapshot)throw Error('physics SDK missing');
 const hits=ctx.queryPhysicsSnapshot({kind:'overlap',dimension:'3d',position:[0,0,0],shape:{kind:'box',halfExtents:[30,30,30]},limit:3}).hits.map(h=>h.body).sort();
 const expected=ctx.tick>2&&ctx.tick<=6?['fixture:born','fixture:floor','fixture:wall']:['fixture:floor','fixture:wall'];
 if(JSON.stringify(hits)!==JSON.stringify(expected))throw Error('solver lifecycle');
 if(ctx.tick===2)ctx.instantiatePhysicsPrefab({prefab:'asset:body',instance:'fixture:born',translation:[0,0,0]});
 if(ctx.tick>=3&&ctx.tick<=5)ctx.moveCharacter({body:'fixture:born',translation:[.02,-.1,.01]});
 if(ctx.tick===6){const x=ctx.readField('fixture:born','instance:t','/position/x');if(typeof x!=='number'||Math.abs(x+.94)>.0001)throw Error('newborn character displacement '+x);ctx.destroyPhysicsObject('fixture:born');}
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
      'prefabs/body.prefab.json',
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
      ['fixture:born'].map((object) => ({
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
    [1, 2],
    [5, 3],
    [8, 2],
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
    if (tick === 5) assert(cyan > 50);
    else assert.equal(cyan, 0);
    assert(orange > 50);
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
          'Actual 3D physical prefab birth, namespace-authorized character movement and destruction GPU surfaces, host/Player final render parity; saves and performance remain unqualified.',
      },
      null,
      2,
    ),
  );
  console.log('PASS physical prefab lifecycle window', output);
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
