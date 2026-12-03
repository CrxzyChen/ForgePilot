import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  readdirSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import type { SceneDocument, SceneObjectDocument } from '../studio/contracts/scene-documents.ts';

const priorPath = resolve(process.argv[2] ?? '');
const prior = JSON.parse(readFileSync(priorPath, 'utf8'));
assert.equal(prior.status, 'PASS');
assert.equal(prior.independentPlayer, true);
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
for (const [path, expected] of Object.entries(prior.hashes))
  assert.equal(hash(path), expected, path);
const base = resolve('artifacts/r10-navigation-window-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const files = [
  ...new Set([
    ...Object.keys(prior.hashes),
    priorPath,
    'scripts/check-r10-navigation-window.ts',
    'scripts/fixtures/read-rgba-capture.ts',
    'docs/testing/R10-NAVIGATION-WINDOW-v1.json',
    ...['studio/project', 'studio/workspace'].flatMap((dir) =>
      readdirSync(dir, { recursive: true })
        .filter((p) => String(p).endsWith('.ts'))
        .map((p) => join(dir, String(p))),
    ),
  ]),
];
const fingerprint = () => Object.fromEntries(files.map((p) => [p, hash(p)]));
const hashes = fingerprint();
const records: unknown[] = [];
let failure: string | null = null;
const env = {
  ...process.env,
  PATH: join(process.env.SystemRoot!, 'System32'),
  LOCALAPPDATA: join(output, 'host-data'),
};
function run(exe: string, args: string[], cwd: string, log: string) {
  const child = spawnSync(exe, args, {
    cwd,
    env,
    windowsHide: true,
    encoding: 'utf8',
    timeout: 45000,
    maxBuffer: 16 * 1024 * 1024,
  });
  writeFileSync(log, `${child.stdout ?? ''}\n${child.stderr ?? ''}`);
  assert.equal(
    child.status,
    0,
    String(child.error ?? readFileSync(log, 'utf8')),
  );
  return child;
}
try {
  for (const original of prior.runs as Array<{
    root: string;
    mixed: boolean;
    revision: string;
    sourceHash: string;
  }>) {
    assert.equal(
      prepareNativeProjectDefinition(original.root).command.project_revision,
      original.revision,
    );
    assert.equal(
      hash(join(original.root, 'navigation/main.json')),
      original.sourceHash,
    );
    const root = join(output, original.mixed ? 'mixed' : '3d');
    cpSync(original.root, root, { recursive: true });
    const scenePath = join(root, 'scenes/main.game.json');
    const scene = JSON.parse(readFileSync(scenePath, 'utf8')) as SceneDocument;
    const object = (
      id: string,
      parentId: string | null,
      position: number[],
      scale: number[],
    ): SceneObjectDocument => ({
      id,
      name: id,
      parentId,
      enabled: true,
      visible: true,
      locked: false,
      order: 0,
      components: [
        {
          id: 'instance:t',
          type: 'core:transform3d',
          enabled: true,
          data: {
            position: { x: position[0], y: position[1], z: position[2] },
            rotation: { x: 0, y: 0, z: 0 },
            scale: { x: scale[0], y: scale[1], z: scale[2] },
          },
        },
      ],
    });
    for (const [name, scale, color] of [
      ['body', [0.5, 1.5, 0.5], '#44ddff'],
      ['floor', [8, 0.2, 8], '#56616b'],
      ['wall', [1, 2, 2], '#ee9944'],
    ] as const) {
      const visual = object(
        `fixture:${name}-visual`,
        `fixture:${name}`,
        [0, 0, 0],
        [...scale],
      );
      visual.components.push(
        {
          id: 'instance:mesh',
          type: 'render:mesh3d',
          enabled: true,
          data: { primitive: 'cube', mesh: '', material: '' },
        },
        {
          id: 'instance:material',
          type: 'render:material',
          enabled: true,
          data: { color, roughness: 0.7, texture: '' },
        },
      );
      scene.objects.push(visual);
    }
    const camera = object('fixture:camera', null, [0, 6, 10], [1, 1, 1]);
    camera.components[0]!.data.rotation = { x: -30, y: 0, z: 0 };
    camera.components.push({
      id: 'instance:camera',
      type: 'render:camera3d',
      enabled: true,
      data: {
        fieldOfView: 50,
        near: 0.1,
        far: 100,
        primary: true,
        clearColor: '#101820',
      },
    });
    scene.objects.push(camera);
    writeFileSync(scenePath, JSON.stringify(scene));
    const manifestPath = join(root, 'scripts/runtime.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    manifest.builtin_components.push(
      'render:mesh3d',
      'render:material',
      'render:camera3d',
    );
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const build = await new StudioGameBuildService({
      projectRoot: root,
      runtimeExecutablePath: resolve('target/debug/ai-game-player.exe'),
      engineVersion: 'test',
    }).build('development');
    const standalone = join(
      output,
      original.mixed ? 'package-mixed' : 'package-3d',
    );
    cpSync(build.outputDirectory, standalone, { recursive: true });
    const executable = join(standalone, build.executable),
      packagePath = join(standalone, 'game/player-package.json');
    const session = await NativeProjectSession.open(
      root,
      resolve('target/debug/game-runtime.exe'),
      { observe: true, render: true },
    );
    const captures = [];
    let previousTick = 0;
    try {
      for (const tick of [1, 80, 202, 501]) {
        for (let t = previousTick; t < tick; t += 8)
          assert.equal(
            (
              await session.advance(
                Array.from({ length: Math.min(8, tick - t) }, () => []),
              )
            ).failure,
            null,
          );
        previousTick = tick;
        const snapshot = session.renderSnapshot(1, 0)!;
        assert(snapshot, JSON.stringify(session.renderDiagnostic));
        const hostSnapshotPath = join(standalone, `host-${tick}.json`);
        writeFileSync(hostSnapshotPath, JSON.stringify(snapshot));
        const requestPath = join(standalone, `request-${tick}.json`),
          observationPath = join(standalone, `observation-${tick}.json`);
        writeFileSync(requestPath, JSON.stringify({ ticks: tick, inputs: [] }));
        run(
          executable,
          [
            '--package',
            packagePath,
            '--observe-runtime',
            observationPath,
            '--request',
            requestPath,
          ],
          standalone,
          join(standalone, `observe-${tick}.log`),
        );
        const observed = JSON.parse(readFileSync(observationPath, 'utf8'));
        assert.deepEqual(observed.renderSnapshot.payload, snapshot.payload);
        const capture = join(standalone, `tick-${tick}.png`);
        const child = run(
          executable,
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
          standalone,
          join(standalone, `surface-${tick}.log`),
        );
        const smoke = JSON.parse(child.stdout);
        assert.equal(smoke.renderer, 'wgpu-surface');
        assert.equal(smoke.ticksExecuted, tick);
        assert(smoke.framesPresented >= 3 && smoke.capturedGpuFrame);
        assert.equal(smoke.drawableCount, tick < 202 ? 3 : 2);
        const { width, height, pixels } = readRgbaCapture(capture);
        let cyan = 0,
          orange = 0,
          sx = 0,
          sy = 0;
        for (let i = 0; i < width * height; i++) {
          const r = pixels[i * 4]!,
            g = pixels[i * 4 + 1]!,
            b = pixels[i * 4 + 2]!;
          if (g > 80 && b > 100 && r < g * 0.75) {
            cyan++;
            sx += i % width;
            sy += Math.floor(i / width);
          }
          if (r > 100 && g > 70 && b < g * 0.9 && r > g * 1.1) orange++;
        }
        assert(cyan > 50, `cyan ${cyan}`);
        if (tick < 202) assert(orange > 50);
        else assert.equal(orange, 0);
        captures.push({
          tick,
          capture,
          sha256: hash(capture),
          smoke,
          pid: child.pid,
          hostSnapshotHash: hash(hostSnapshotPath),
          surfaceLogHash: hash(join(standalone, `surface-${tick}.log`)),
          pixels: { width, height, cyan, orange, cx: sx / cyan, cy: sy / cyan },
          observationHash: hash(observationPath),
        });
      }
    } finally {
      await session.close();
    }
    const a = captures[0]!.pixels,
      b = captures.at(-1)!.pixels;
    assert(Math.hypot(a.cx - b.cx, a.cy - b.cy) > 10);
    records.push({
      mixed: original.mixed,
      root,
      packageHash: hash(packagePath),
      executableHash: hash(executable),
      captures,
    });
  }
  assert.deepEqual(fingerprint(), hashes);
} catch (error) {
  failure = String(error);
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: failure ? 'FAIL' : 'PASS',
      qualification: 'NOT_RUN',
      hashes,
      records,
      failure,
      visualReview: 'PENDING',
      scope:
        'Actual Player surfaces and native host projection parity; not OS input, actual Studio renderer or performance qualification',
    },
    null,
    2,
  ),
);
console.log(`${failure ? 'FAIL' : 'PASS'} navigation window ${output}`);
if (failure) throw Error(failure);
